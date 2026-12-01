import {
  type AnyEvent,
  deadLetterTopic,
  EVENT_DEFINITIONS,
  parseEvent,
  retryTopic,
  ServiceName,
  Topic,
} from '@app/contracts';
import { type Consumer, type ITopicConfig, Kafka, logLevel, type Producer } from 'kafkajs';
import { randomUUID } from 'node:crypto';
import { GenericContainer, type StartedTestContainer, Wait } from 'testcontainers';
import { MESSAGE_HEADERS } from '../../src/constants.js';
import type { ReceivedMessage } from '../../src/consumer/message-processor.js';
import { toReceivedMessage } from '../../src/consumer/received-message.js';

/** The Kafka that docker-compose.yml runs, so tests see the same broker. */
const KAFKA_IMAGE = 'apache/kafka:4.4.0';
/** The listener the tests and the services connect to. */
const CLIENT_PORT = 9092;
/** Where the start-up script waits for its advertised address (see startTestKafka). */
const ADVERTISED_FILE = '/tmp/advertised-listeners';
const WAITING_LOG = 'Waiting for the advertised listeners';
/** Partitions per topic, as in docker/kafka/create-topics.sh. */
const TOPIC_PARTITIONS = 3;
const DEAD_LETTER_PARTITIONS = 1;
/** Longest a test waits for a message to arrive. */
const DEFAULT_WAIT_MS = 30_000;

/** Every ShopFlow topic, as docker/kafka/create-topics.sh creates it. */
const SHOPFLOW_TOPICS: ITopicConfig[] = [
  ...Object.values(Topic).map((topic) => ({
    topic,
    numPartitions: TOPIC_PARTITIONS,
    configEntries:
      topic === Topic.PRODUCTS ? [{ name: 'cleanup.policy', value: 'compact' }] : undefined,
  })),
  ...Object.values(ServiceName).flatMap((service) => [
    { topic: retryTopic(service), numPartitions: TOPIC_PARTITIONS },
    { topic: deadLetterTopic(service), numPartitions: DEAD_LETTER_PARTITIONS },
  ]),
];

/** A message for TestKafka.send: what another service would write. */
export interface TestMessage {
  key: string;
  value: string;
  headers?: Record<string, string>;
}

export interface TestKafka {
  /** The KAFKA_BROKERS variable that points a whole service at this broker. */
  readonly env: Readonly<Record<string, string>>;
  /** A client for the test's own admin calls. */
  readonly kafka: Kafka;
  /** Writes messages to a topic, as a producer in another service would. */
  send(topic: string, messages: readonly TestMessage[]): Promise<void>;
  /** Writes events to their topics, keyed and with headers as the outbox relay sends them. */
  sendEvents(events: readonly AnyEvent[]): Promise<void>;
  /** Starts recording every message of these topics, from their beginning. */
  record(topics: readonly string[]): Promise<TopicRecorder>;
  /** Disconnects the test's clients and removes the container. */
  stop(): Promise<void>;
}

/**
 * A throwaway single-node Kafka (KRaft) in Docker with every ShopFlow topic,
 * for integration tests (*.int-spec.ts). Start one per test file in beforeAll
 * and stop it in afterAll.
 *
 * Kafka tells clients which address to use, and Docker picks the host port
 * only once the container starts. So the container's command first waits for
 * that address to be copied in, then starts Kafka with it.
 */
export async function startTestKafka(): Promise<TestKafka> {
  const container = await new GenericContainer(KAFKA_IMAGE)
    .withExposedPorts(CLIENT_PORT)
    .withEnvironment({
      // Single node that is both broker and KRaft controller, as in docker-compose.yml.
      KAFKA_NODE_ID: '1',
      KAFKA_PROCESS_ROLES: 'broker,controller',
      KAFKA_CONTROLLER_QUORUM_VOTERS: '1@localhost:9093',
      KAFKA_CONTROLLER_LISTENER_NAMES: 'CONTROLLER',
      KAFKA_LISTENERS: `CLIENT://:${CLIENT_PORT},BROKER://:19092,CONTROLLER://:9093`,
      KAFKA_LISTENER_SECURITY_PROTOCOL_MAP:
        'CLIENT:PLAINTEXT,BROKER:PLAINTEXT,CONTROLLER:PLAINTEXT',
      KAFKA_INTER_BROKER_LISTENER_NAME: 'BROKER',
      KAFKA_AUTO_CREATE_TOPICS_ENABLE: 'false',
      KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR: '1',
      KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR: '1',
      KAFKA_TRANSACTION_STATE_LOG_MIN_ISR: '1',
      KAFKA_SHARE_COORDINATOR_STATE_TOPIC_REPLICATION_FACTOR: '1',
      KAFKA_SHARE_COORDINATOR_STATE_TOPIC_MIN_ISR: '1',
      KAFKA_GROUP_INITIAL_REBALANCE_DELAY_MS: '0',
      KAFKA_HEAP_OPTS: '-Xms256m -Xmx512m',
    })
    .withCommand([
      'bash',
      '-c',
      `echo '${WAITING_LOG}'; ` +
        `while [ ! -s ${ADVERTISED_FILE} ]; do sleep 0.1; done; ` +
        `export KAFKA_ADVERTISED_LISTENERS="$(cat ${ADVERTISED_FILE})"; ` +
        'exec /etc/kafka/docker/run',
    ])
    .withWaitStrategy(Wait.forLogMessage(WAITING_LOG))
    .start();

  const broker = `${container.getHost()}:${container.getMappedPort(CLIENT_PORT)}`;
  await container.copyContentToContainer([
    {
      content: `CLIENT://${broker},BROKER://localhost:19092`,
      target: ADVERTISED_FILE,
    },
  ]);

  const kafka = new Kafka({
    clientId: 'integration-test',
    brokers: [broker],
    // Kafka is still starting: the first connections are refused.
    retry: { initialRetryTime: 200, retries: 15 },
    logLevel: logLevel.NOTHING,
  });
  const admin = kafka.admin();
  await admin.connect();
  await admin.createTopics({ topics: SHOPFLOW_TOPICS, waitForLeaders: true });
  await admin.disconnect();

  return new StartedTestKafka(container, kafka, broker);
}

class StartedTestKafka implements TestKafka {
  public readonly env: Readonly<Record<string, string>>;
  private producer: Producer | undefined;
  private readonly recorders: TopicRecorder[] = [];

  constructor(
    private readonly container: StartedTestContainer,
    public readonly kafka: Kafka,
    broker: string,
  ) {
    this.env = { KAFKA_BROKERS: broker };
  }

  public async send(topic: string, messages: readonly TestMessage[]): Promise<void> {
    if (!this.producer) {
      this.producer = this.kafka.producer({ allowAutoTopicCreation: false });
      await this.producer.connect();
    }
    await this.producer.send({ topic, messages: [...messages] });
  }

  public async sendEvents(events: readonly AnyEvent[]): Promise<void> {
    for (const event of events) {
      const definition = EVENT_DEFINITIONS[event.eventType];
      await this.send(definition.topic, [
        {
          key: event.aggregateId,
          value: JSON.stringify(event),
          headers: {
            [MESSAGE_HEADERS.EVENT_ID]: event.eventId,
            [MESSAGE_HEADERS.EVENT_TYPE]: event.eventType,
            [MESSAGE_HEADERS.CORRELATION_ID]: event.correlationId,
          },
        },
      ]);
    }
  }

  public async record(topics: readonly string[]): Promise<TopicRecorder> {
    // A group of its own, so it reads everything and takes nothing from the services.
    const consumer = this.kafka.consumer({
      groupId: `test-recorder-${randomUUID()}`,
    });
    const recorder = new TopicRecorder(consumer);
    await consumer.connect();
    await consumer.subscribe({ topics: [...topics], fromBeginning: true });
    await consumer.run({
      eachMessage: ({ topic, partition, message }) => {
        recorder.messages.push(toReceivedMessage(topic, partition, message));
        return Promise.resolve();
      },
    });
    this.recorders.push(recorder);
    return recorder;
  }

  public async stop(): Promise<void> {
    await Promise.all(this.recorders.map((recorder) => recorder.stop()));
    await this.producer?.disconnect();
    await this.container.stop();
  }
}

/** Every message of some topics, as they arrive. */
export class TopicRecorder {
  public readonly messages: ReceivedMessage[] = [];

  constructor(private readonly consumer: Consumer) {}

  /** The messages of `topic` recorded so far that match. */
  public of(topic: string, matches: (message: ReceivedMessage) => boolean = () => true) {
    return this.messages.filter((message) => message.topic === topic && matches(message));
  }

  /** Waits until `count` messages of `topic` match, and returns them. */
  public async waitFor(
    topic: string,
    matches: (message: ReceivedMessage) => boolean = () => true,
    { count = 1, timeoutMs = DEFAULT_WAIT_MS }: { count?: number; timeoutMs?: number } = {},
  ): Promise<ReceivedMessage[]> {
    return vi.waitFor(
      () => {
        const found = this.of(topic, matches);
        if (found.length < count) {
          throw new Error(`${found.length} of ${count} messages on ${topic} so far`);
        }
        return found;
      },
      { timeout: timeoutMs, interval: 50 },
    );
  }

  public async stop(): Promise<void> {
    await this.consumer.disconnect();
  }
}

/** The event a recorded message carries. Throws if it breaks the contract. */
export function eventOf(message: ReceivedMessage): AnyEvent {
  return parseEvent(message.value);
}
