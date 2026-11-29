/**
 * Lists a service's dead letters and sends chosen ones back for another try
 * (docs/plan.md, section 4.7). Fix the cause first: a message that fails
 * again goes through its retries and back to the dead-letter topic.
 *
 *   npm run dlt:replay -- inventory-service                 # list only
 *   npm run dlt:replay -- inventory-service --event-id <id> # send one back
 *   npm run dlt:replay -- inventory-service --all           # send all back
 *
 * Reads with a throwaway consumer group that commits nothing, so listing
 * never changes anything.
 */
import { randomUUID } from 'node:crypto';
import { deadLetterTopic } from '@app/contracts';
import {
  KafkaEventPublisher,
  parseReplayArgs,
  readKafkaBrokers,
  type ReceivedMessage,
  summariseDeadLetter,
  toReceivedMessage,
  toReplayMessage,
} from '@app/messaging';
import { Kafka, logLevel } from 'kafkajs';

interface DeadLetter {
  message: ReceivedMessage;
  offset: string;
}

/** Every message in the topic now, read from the start. */
async function readAll(kafka: Kafka, topic: string): Promise<DeadLetter[]> {
  const admin = kafka.admin();
  await admin.connect();
  // The last offset of each partition that has messages: reading stops there.
  const ends = new Map(
    (await admin.fetchTopicOffsets(topic))
      .filter(({ low, high }) => Number(high) > Number(low))
      .map(({ partition, high }) => [partition, Number(high) - 1]),
  );
  if (ends.size === 0) {
    await admin.disconnect();
    return [];
  }
  const groupId = `dlt-replay-${randomUUID()}`;
  const consumer = kafka.consumer({ groupId });
  const letters: DeadLetter[] = [];
  await consumer.connect();
  await consumer.subscribe({ topic, fromBeginning: true });
  await new Promise<void>((resolve, reject) => {
    const waiting = new Set(ends.keys());
    consumer
      .run({
        autoCommit: false,
        eachMessage: ({ partition, message }) => {
          letters.push({
            message: toReceivedMessage(topic, partition, message),
            offset: message.offset,
          });
          if (Number(message.offset) >= (ends.get(partition) ?? 0)) {
            waiting.delete(partition);
            if (waiting.size === 0) {
              resolve();
            }
          }
          return Promise.resolve();
        },
      })
      .catch(reject);
  });
  await consumer.disconnect();
  await admin.deleteGroups([groupId]);
  await admin.disconnect();
  return letters;
}

async function main(): Promise<void> {
  const { service, select } = parseReplayArgs(process.argv.slice(2));
  const kafka = new Kafka({
    clientId: 'dlt-replay',
    brokers: readKafkaBrokers(),
    logLevel: logLevel.WARN,
  });
  const topic = deadLetterTopic(service);
  const letters = await readAll(kafka, topic);
  if (letters.length === 0) {
    console.log(`${topic} is empty.`);
    return;
  }
  console.log(`${letters.length} message(s) in ${topic}:`);
  console.table(letters.map(({ message, offset }) => summariseDeadLetter(message, offset)));

  const chosen =
    select.kind === 'all'
      ? letters
      : select.kind === 'event'
        ? letters.filter(({ message }) => message.headers['x-event-id'] === select.eventId)
        : [];
  if (select.kind === 'none') {
    console.log('Nothing sent. Add --event-id <id> or --all to send messages back.');
    return;
  }
  if (chosen.length === 0) {
    throw new Error(
      `No dead letter in ${topic} has event ID ${select.kind === 'event' ? select.eventId : ''}`,
    );
  }
  const publisher = new KafkaEventPublisher(
    kafka.producer({ idempotent: true, maxInFlightRequests: 1, allowAutoTopicCreation: false }),
  );
  await publisher.onModuleInit();
  try {
    const now = Date.now();
    await publisher.publish(chosen.map(({ message }) => toReplayMessage(service, message, now)));
  } finally {
    await publisher.onModuleDestroy();
  }
  console.log(`Sent ${chosen.length} message(s) to ${service}.retry; they are retried now.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
