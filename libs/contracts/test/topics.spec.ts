import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ServiceName } from '../src/enums.js';
import { deadLetterTopic, retryTopic, Topic } from '../src/topics.js';

const CREATE_TOPICS_SCRIPT = readFileSync(
  join(import.meta.dirname, '../../../docker/kafka/create-topics.sh'),
  'utf8',
).split('\n');
const KAFKA_TOPIC_RESOURCES = readFileSync(
  join(import.meta.dirname, '../../../deploy/infra/kafka/topics.yaml'),
  'utf8',
);

/** Every ShopFlow topic: the business topics, and a retry and dead-letter topic per service. */
const ALL_TOPICS: string[] = [
  ...Object.values(Topic),
  ...Object.values(ServiceName).flatMap((service) => [
    retryTopic(service),
    deadLetterTopic(service),
  ]),
];

describe('topics', () => {
  it('names the business topics as docs/plan.md, section 4.1 does', () => {
    expect(Object.values(Topic).sort()).toEqual([
      'inventory.events',
      'orders.events',
      'payments.events',
      'products.events',
    ]);
  });

  it.each([
    [ServiceName.ORDER, 'order-service.retry', 'order-service.dlt'],
    [ServiceName.INVENTORY, 'inventory-service.retry', 'inventory-service.dlt'],
    [ServiceName.PAYMENT, 'payment-service.retry', 'payment-service.dlt'],
  ])('names the retry and dead-letter topics of %s', (service, retry, deadLetter) => {
    expect(retryTopic(service)).toBe(retry);
    expect(deadLetterTopic(service)).toBe(deadLetter);
  });

  // Auto-creation is off in the broker, so a topic missing from the script
  // fails only at runtime. These tests catch it first.
  describe('docker/kafka/create-topics.sh', () => {
    const creates = (topic: string): string | undefined =>
      CREATE_TOPICS_SCRIPT.find((line) => line.startsWith(`create_topic ${topic} `));

    it.each(Object.values(Topic))('creates %s', (topic) => {
      expect(creates(topic)).toBeDefined();
    });

    it('creates products.events with log compaction', () => {
      expect(creates(Topic.PRODUCTS)).toContain('cleanup.policy=compact');
    });

    it('creates a retry and a dead-letter topic for every service', () => {
      const loop = CREATE_TOPICS_SCRIPT.find((line) => line.startsWith('for service in '));
      const services = loop?.replace('for service in ', '').replace('; do', '').split(' ');

      expect(services?.sort()).toEqual(Object.values(ServiceName).sort());
      expect(CREATE_TOPICS_SCRIPT).toContainEqual(
        expect.stringContaining('create_topic "${service}.retry"'),
      );
      expect(CREATE_TOPICS_SCRIPT).toContainEqual(
        expect.stringContaining('create_topic "${service}.dlt"'),
      );
    });
  });

  // The same topics in Kubernetes, as the Strimzi KafkaTopic resources Argo CD applies.
  describe('deploy/infra/kafka/topics.yaml', () => {
    const resources = KAFKA_TOPIC_RESOURCES.split(/^---$/m)
      .filter((document) => document.includes('kind: KafkaTopic'))
      .map((document) => ({
        name: /^ {2}name: (\S+)$/m.exec(document)?.[1] ?? '',
        partitions: Number(/^ {2}partitions: (\d+)$/m.exec(document)?.[1]),
        cleanupPolicy: /^ {4}cleanup\.policy: (\S+)$/m.exec(document)?.[1],
      }));

    it('has a KafkaTopic for every topic, and no others', () => {
      expect(resources.map(({ name }) => name).sort()).toEqual([...ALL_TOPICS].sort());
    });

    it('gives a dead-letter topic one partition and every other topic three, as create-topics.sh does', () => {
      for (const { name, partitions } of resources) {
        expect([name, partitions]).toEqual([name, name.endsWith('.dlt') ? 1 : 3]);
      }
    });

    it('compacts products.events, and only it', () => {
      const compacted = resources.filter(({ cleanupPolicy }) => cleanupPolicy === 'compact');

      expect(compacted.map(({ name }) => name)).toEqual([Topic.PRODUCTS]);
    });
  });
});
