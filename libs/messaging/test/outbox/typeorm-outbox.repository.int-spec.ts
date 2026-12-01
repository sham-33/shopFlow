import { join } from 'node:path';
import {
  startTestDatabase,
  type TestDatabase,
} from '../../../common/test/helpers/test-database.js';
import { inventoryDatabaseConfig } from '../../../../apps/inventory-service/src/config/database.config.js';
import { OutboxEvent } from '../../src/outbox/outbox-event.entity.js';
import { TypeOrmOutboxRepository } from '../../src/outbox/typeorm-outbox.repository.js';
import { anEvent } from '../builders/outbox.builder.js';

const ORDER_A = '0a000000-0000-4000-8000-000000000001';
const ORDER_B = '0b000000-0000-4000-8000-000000000002';

describe('TypeOrmOutboxRepository (Postgres)', () => {
  let database: TestDatabase;
  let outbox: TypeOrmOutboxRepository;

  const addFor = async (orderId: string): Promise<string> => {
    const event = anEvent(orderId);
    await outbox.add([
      {
        id: event.eventId,
        topic: 'orders.events',
        messageKey: orderId,
        eventType: event.eventType,
        payload: event,
      },
    ]);
    return event.eventId;
  };

  /** The IDs claimUnpublished returns, in its order. */
  const claimed = (): Promise<string[]> =>
    database.dataSource.transaction(async (manager) =>
      (await outbox.claimUnpublished(100, manager)).map(({ id }) => id),
    );

  beforeAll(async () => {
    // The library has no migrations of its own: each service creates these
    // tables in its own. The inventory service's are used here.
    database = await startTestDatabase(
      inventoryDatabaseConfig(),
      join(import.meta.dirname, '../../../../apps/inventory-service/src/migrations'),
    );
    outbox = new TypeOrmOutboxRepository(database.dataSource);
  });

  afterAll(async () => {
    await database.stop();
  });

  beforeEach(async () => {
    await database.dataSource.query('TRUNCATE outbox_events');
  });

  it('parks an event with its reason, and stops claiming it while the others still go', async () => {
    const first = await addFor(ORDER_A);
    const refused = await addFor(ORDER_A);
    const third = await addFor(ORDER_B);

    await database.dataSource.transaction((manager) =>
      outbox.park(refused, 'Kafka refused the messages: MESSAGE_TOO_LARGE', manager),
    );

    expect(await claimed()).toEqual([first, third]);
    const row = await database.dataSource
      .getRepository(OutboxEvent)
      .findOneByOrFail({ id: refused });
    expect(row).toMatchObject({
      publishedAt: null,
      parkReason: 'Kafka refused the messages: MESSAGE_TOO_LARGE',
    });
    expect(row.parkedAt).toBeInstanceOf(Date);
  });

  it('writes many events in one insert and claims them in the order given', async () => {
    const events = [ORDER_A, ORDER_B, ORDER_A].map((orderId) => anEvent(orderId));

    await outbox.add(
      events.map((event) => ({
        id: event.eventId,
        topic: 'orders.events',
        messageKey: event.aggregateId,
        eventType: event.eventType,
        payload: event,
      })),
    );

    expect(await claimed()).toEqual(events.map(({ eventId }) => eventId));
  });

  it('claims events in the order they were written, not the order their transactions began', async () => {
    let writtenLater = '';
    let otherCommitted = (): void => undefined;
    const otherDone = new Promise<void>((resolve) => (otherCommitted = resolve));

    // This transaction begins first but writes its event only after another
    // transaction has written and committed one. now() would put it first.
    const early = database.dataSource.transaction(async (manager) => {
      await manager.query('SELECT 1');
      await otherDone;
      const event = anEvent(ORDER_A);
      writtenLater = event.eventId;
      await outbox.add(
        [
          {
            id: event.eventId,
            topic: 'orders.events',
            messageKey: ORDER_A,
            eventType: event.eventType,
            payload: event,
          },
        ],
        manager,
      );
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const writtenFirst = await addFor(ORDER_A);
    otherCommitted();
    await early;

    expect(await claimed()).toEqual([writtenFirst, writtenLater]);
  });
});
