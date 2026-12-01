import { type AnyEvent, Topic } from '@app/contracts';
import { join } from 'node:path';
import type { Producer } from 'kafkajs';
import {
  startTestDatabase,
  type TestDatabase,
} from '../../../common/test/helpers/test-database.js';
import { inventoryDatabaseConfig } from '../../../../apps/inventory-service/src/config/database.config.js';
import { MESSAGE_HEADERS } from '../../src/constants.js';
import { KafkaEventPublisher } from '../../src/kafka/kafka-event-publisher.js';
import { OutboxEvent } from '../../src/outbox/outbox-event.entity.js';
import { OutboxRelay } from '../../src/outbox/outbox-relay.js';
import { OutboxService } from '../../src/outbox/outbox.service.js';
import { TypeOrmOutboxRepository } from '../../src/outbox/typeorm-outbox.repository.js';
import { anEvent } from '../builders/outbox.builder.js';
import {
  eventOf,
  startTestKafka,
  type TestKafka,
  type TopicRecorder,
} from '../helpers/test-kafka.js';

const ORDER_A = '0a000000-0000-4000-8000-000000000001';
const ORDER_B = '0b000000-0000-4000-8000-000000000002';
/** Above the broker's default message.max.bytes (about 1 MB). */
const TOO_LARGE_BYTES = 2 * 1024 * 1024;

// The relay against a real Postgres and a real Kafka: what reaches the topic,
// and what the broker's own refusal does.
describe('OutboxRelay (Postgres and Kafka)', () => {
  let database: TestDatabase;
  let kafka: TestKafka;
  let producer: Producer;
  let relay: OutboxRelay;
  let outbox: OutboxService;
  let recorder: TopicRecorder;

  beforeAll(async () => {
    [database, kafka] = await Promise.all([
      // The library has no migrations of its own; the inventory service's create its tables.
      startTestDatabase(
        inventoryDatabaseConfig(),
        join(import.meta.dirname, '../../../../apps/inventory-service/src/migrations'),
      ),
      startTestKafka(),
    ]);
    // Configured as MessagingModule configures it.
    producer = kafka.kafka.producer({
      idempotent: true,
      maxInFlightRequests: 1,
      allowAutoTopicCreation: false,
    });
    const publisher = new KafkaEventPublisher(producer);
    await publisher.onModuleInit();
    const repository = new TypeOrmOutboxRepository(database.dataSource);
    relay = new OutboxRelay(repository, publisher, database.dataSource);
    outbox = new OutboxService(repository);
    recorder = await kafka.record([Topic.ORDERS]);
  });

  afterAll(async () => {
    await producer.disconnect();
    await kafka.stop();
    await database.stop();
  });

  const write = (events: readonly AnyEvent[]): Promise<void> =>
    database.dataSource.transaction((manager) => outbox.addMany(manager, events));

  const sentFor = (orderId: string): AnyEvent[] =>
    recorder.of(Topic.ORDERS, ({ key }) => key?.toString() === orderId).map(eventOf);

  it('sends the waiting events in one run, keyed by order, with their envelope and headers', async () => {
    const events = [anEvent(ORDER_A, 'c-relay-1'), anEvent(ORDER_A, 'c-relay-2')];
    await write(events);

    expect(await relay.relayBatch()).toBe(2);

    const received = await recorder.waitFor(
      Topic.ORDERS,
      ({ key }) => key?.toString() === ORDER_A,
      { count: 2 },
    );
    expect(received.map(eventOf)).toEqual(events);
    expect(received[0]?.headers).toEqual({
      [MESSAGE_HEADERS.EVENT_ID]: events[0]?.eventId,
      [MESSAGE_HEADERS.EVENT_TYPE]: 'OrderConfirmed',
      [MESSAGE_HEADERS.CORRELATION_ID]: 'c-relay-1',
    });
    const rows = await database.dataSource
      .getRepository(OutboxEvent)
      .findBy(events.map(({ eventId }) => ({ id: eventId })));
    expect(rows.every(({ publishedAt }) => publishedAt instanceof Date)).toBe(true);
    // Marked published in the same transaction: the next run finds nothing.
    expect(await relay.relayBatch()).toBe(0);
  });

  it('parks an event the broker refuses as too large, and still sends the ones around it in order', async () => {
    const before = anEvent(ORDER_B);
    // Readers ignore fields they do not know, so only its size is wrong.
    const huge = Object.assign(anEvent(ORDER_B), {
      padding: 'x'.repeat(TOO_LARGE_BYTES),
    });
    const after = anEvent(ORDER_B);
    await write([before, huge, after]);

    expect(await relay.relayBatch()).toBe(2);

    await recorder.waitFor(Topic.ORDERS, ({ key }) => key?.toString() === ORDER_B, { count: 2 });
    expect(sentFor(ORDER_B).map(({ eventId }) => eventId)).toEqual([before.eventId, after.eventId]);
    const parked = await database.dataSource
      .getRepository(OutboxEvent)
      .findOneByOrFail({ id: huge.eventId });
    expect(parked.publishedAt).toBeNull();
    expect(parked.parkedAt).toBeInstanceOf(Date);
    expect(parked.parkReason).toMatch(/larger than the max message size/);
    // A parked event is never tried again.
    expect(await relay.relayBatch()).toBe(0);
  });
});
