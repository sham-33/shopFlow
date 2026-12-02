import { createEvent, type EventEnvelope, EventType, PaymentMethod } from '@app/contracts';
import { IdempotentConsumer, OutboxService } from '@app/messaging';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { EntityManager } from 'typeorm';
import {
  startTestDatabase,
  type TestDatabase,
} from '../../../../libs/common/test/helpers/test-database.js';
import { TypeOrmProcessedEventRepository } from '../../../../libs/messaging/src/inbox/typeorm-processed-event.repository.js';
import { TypeOrmOutboxRepository } from '../../../../libs/messaging/src/outbox/typeorm-outbox.repository.js';
import { TypeOrmCancelledOrderRepository } from '../../../../libs/messaging/src/saga/typeorm-cancelled-order.repository.js';
import { inventoryDatabaseConfig } from '../../src/config/database.config.js';
import { TypeOrmProductRepository } from '../../src/repository/typeorm-product.repository.js';
import { TypeOrmStockReservationRepository } from '../../src/repository/typeorm-stock-reservation.repository.js';
import { TypeOrmStockRepository } from '../../src/repository/typeorm-stock.repository.js';
import { StockReservationsService } from '../../src/services/stock-reservations.service.js';

/** Orders placed at the same moment. */
const ORDERS_AT_ONCE = 20;
const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';

type OrderCreated = EventEnvelope<EventType.ORDER_CREATED>;

/**
 * Holds every caller until `parties` have arrived, then lets them all go at
 * once. Without it the transactions might happen to run one after another,
 * and a check-then-write bug could pass.
 */
function startingGate(parties: number): () => Promise<void> {
  let arrived = 0;
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return () => {
    arrived += 1;
    if (arrived === parties) {
      open();
    }
    return opened;
  };
}

// No overselling (docs/plan.md, section 7.3): many orders for the last units
// at the same moment, against a real Postgres.
describe('StockReservationsService under concurrent orders (Postgres)', () => {
  let database: TestDatabase;
  let products: TypeOrmProductRepository;
  let service: StockReservationsService;
  let arrive: () => Promise<void>;

  beforeAll(async () => {
    database = await startTestDatabase(
      inventoryDatabaseConfig(),
      join(import.meta.dirname, '../../src/migrations'),
      // Each order holds a connection while it waits at the gate.
      { poolSize: ORDERS_AT_ONCE + 5 },
    );
    const { dataSource } = database;
    products = new TypeOrmProductRepository(dataSource);
    const stock = new TypeOrmStockRepository(dataSource);
    // Each order's first stock UPDATE waits at the gate, inside its open transaction.
    const reserve = stock.reserve.bind(stock);
    const atGate = new WeakSet<EntityManager>();
    vi.spyOn(stock, 'reserve').mockImplementation(async (productId, quantity, manager) => {
      if (manager && !atGate.has(manager)) {
        atGate.add(manager);
        await arrive();
      }
      return reserve(productId, quantity, manager);
    });
    service = new StockReservationsService(
      stock,
      new TypeOrmStockReservationRepository(dataSource),
      new OutboxService(new TypeOrmOutboxRepository(dataSource)),
      new IdempotentConsumer(new TypeOrmProcessedEventRepository()),
      dataSource,
      new TypeOrmCancelledOrderRepository(),
    );
  });

  afterAll(async () => {
    await database.stop();
  });

  beforeEach(async () => {
    await database.dataSource.query(
      'TRUNCATE products, stock_reservations, outbox_events, processed_events CASCADE',
    );
  });

  const addProduct = async (sku: string, initialQuantity: number): Promise<string> =>
    (
      await products.insert({
        sku,
        name: sku,
        pricePaise: 49950,
        initialQuantity,
      })
    ).id;

  const anOrderCreated = (items: { productId: string; quantity: number }[]): OrderCreated =>
    createEvent(
      EventType.ORDER_CREATED,
      {
        orderId: randomUUID(),
        customerId: CUSTOMER_ID,
        items: items.map((item) => ({ ...item, unitPrice: 499.5 })),
        totalAmount: 499.5 * items.reduce((units, { quantity }) => units + quantity, 0),
        currency: 'INR',
        paymentMethod: PaymentMethod.WALLET,
      },
      { correlationId: 'c-oversell', causationId: null },
    );

  /** Every order's OrderCreated handled at the same moment. */
  const reserveAtOnce = async (orders: readonly OrderCreated[]): Promise<void> => {
    arrive = startingGate(orders.length);
    const handled = await Promise.all(orders.map((order) => service.reserveForOrder(order)));
    expect(handled).toEqual(orders.map(() => true));
  };

  const levels = async (productId: string) => {
    const [row] = await database.dataSource.query<
      { available_qty: number; reserved_qty: number }[]
    >('SELECT available_qty, reserved_qty FROM stock WHERE product_id = $1', [productId]);
    return { available: row?.available_qty, reserved: row?.reserved_qty };
  };

  /** The order IDs given each answer, from the outbox. */
  const answers = async () => {
    const rows = await database.dataSource.query<{ message_key: string; event_type: EventType }[]>(
      'SELECT message_key, event_type FROM outbox_events',
    );
    const of = (type: EventType) =>
      rows.filter(({ event_type }) => event_type === type).map(({ message_key }) => message_key);
    return {
      reserved: of(EventType.STOCK_RESERVED).sort(),
      failed: of(EventType.STOCK_RESERVATION_FAILED).sort(),
    };
  };

  /** The orders holding stock, one entry per reservation row. */
  const holders = async (): Promise<string[]> =>
    (
      await database.dataSource.query<{ order_id: string }[]>(
        'SELECT order_id FROM stock_reservations',
      )
    )
      .map(({ order_id }) => order_id)
      .sort();

  it.each([
    { units: 10, perOrder: 1, sold: 10, left: 0 },
    { units: 10, perOrder: 3, sold: 3, left: 1 },
  ])(
    'with $units units, sells $perOrder to each of exactly $sold of 20 orders arriving at once',
    async ({ units, perOrder, sold, left }) => {
      const shirt = await addProduct('SHIRT', units);
      const orders = Array.from({ length: ORDERS_AT_ONCE }, () =>
        anOrderCreated([{ productId: shirt, quantity: perOrder }]),
      );

      await reserveAtOnce(orders);

      expect(await levels(shirt)).toEqual({
        available: left,
        reserved: sold * perOrder,
      });
      const { reserved, failed } = await answers();
      expect(reserved).toHaveLength(sold);
      expect(failed).toHaveLength(ORDERS_AT_ONCE - sold);
      // The orders told they have the stock are exactly the ones holding it.
      expect(await holders()).toEqual(reserved);
    },
  );

  it('never sells part of an order: with 10 shirts and 5 mugs, exactly 5 of 20 orders for both get them', async () => {
    const shirt = await addProduct('SHIRT', 10);
    const mug = await addProduct('MUG', 5);
    // Half list the shirt first and half the mug, so without a fixed lock
    // order two of them would deadlock.
    const orders = Array.from({ length: ORDERS_AT_ONCE }, (_, i) => {
      const lines = [
        { productId: shirt, quantity: 1 },
        { productId: mug, quantity: 1 },
      ];
      return anOrderCreated(i % 2 === 0 ? lines : lines.reverse());
    });

    await reserveAtOnce(orders);

    // The 15 orders that failed hold nothing, not even the shirt they could have had.
    expect(await levels(shirt)).toEqual({ available: 5, reserved: 5 });
    expect(await levels(mug)).toEqual({ available: 0, reserved: 5 });
    const { reserved, failed } = await answers();
    expect(reserved).toHaveLength(5);
    expect(failed).toHaveLength(ORDERS_AT_ONCE - 5);
    expect(await holders()).toEqual([...reserved, ...reserved].sort());
  });
});
