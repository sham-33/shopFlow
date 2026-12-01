import { join } from 'node:path';
import {
  startTestDatabase,
  type TestDatabase,
} from '../../../../libs/common/test/helpers/test-database.js';
import { orderDatabaseConfig } from '../../src/config/database.config.js';
import { STATUS_CHANGE_REASONS } from '../../src/constants.js';
import { CancelReason, OrderStatus } from '../../src/domain/enums.js';
import type { Order } from '../../src/entities/order.entity.js';
import { TypeOrmOrderRepository } from '../../src/repository/typeorm-order.repository.js';
import { anOrder, anOrderItem, aStatusChange } from '../builders/order.builder.js';

const ALICE = 'a1111111-1111-4111-8111-111111111111';
const BOB = 'b2222222-2222-4222-8222-222222222222';

/** A new order for the database to give IDs and timestamps to. */
function newOrder(customerId: string, idempotencyKey: string, status = OrderStatus.PENDING): Order {
  return anOrder({
    id: undefined,
    customerId,
    idempotencyKey,
    status,
    version: undefined,
    createdAt: undefined,
    updatedAt: undefined,
    items: [anOrderItem({ id: undefined, orderId: undefined })],
    statusHistory: [
      aStatusChange({
        id: undefined,
        orderId: undefined,
        changedAt: undefined,
      }),
    ],
  });
}

describe('TypeOrmOrderRepository (Postgres)', () => {
  let database: TestDatabase;
  let orders: TypeOrmOrderRepository;

  beforeAll(async () => {
    database = await startTestDatabase(
      orderDatabaseConfig(),
      join(import.meta.dirname, '../../src/migrations'),
    );
    orders = new TypeOrmOrderRepository(database.dataSource);
  });

  afterAll(async () => {
    await database.stop();
  });

  beforeEach(async () => {
    await database.dataSource.query('TRUNCATE orders CASCADE');
  });

  describe('list', () => {
    beforeEach(async () => {
      await orders.insert(newOrder(ALICE, 'key-1'));
      await orders.insert(newOrder(BOB, 'key-2', OrderStatus.FAILED));
      await orders.insert(newOrder(ALICE, 'key-3', OrderStatus.FAILED));
    });

    it('lists every order, newest first, when no filters are given', async () => {
      const { items, totalItems } = await orders.list({}, { page: 1, limit: 20 });

      expect(totalItems).toBe(3);
      expect(items.map(({ idempotencyKey }) => idempotencyKey)).toEqual([
        'key-3',
        'key-2',
        'key-1',
      ]);
    });

    it('filters by status alone', async () => {
      const { items } = await orders.list({ status: OrderStatus.FAILED }, { page: 1, limit: 20 });

      expect(items.map(({ idempotencyKey }) => idempotencyKey)).toEqual(['key-3', 'key-2']);
    });

    it('filters by customer alone', async () => {
      const { items } = await orders.list({ customerId: ALICE }, { page: 1, limit: 20 });

      expect(items.map(({ idempotencyKey }) => idempotencyKey)).toEqual(['key-3', 'key-1']);
    });

    it('filters by customer and status together', async () => {
      const { items } = await orders.list(
        { customerId: ALICE, status: OrderStatus.PENDING },
        { page: 1, limit: 20 },
      );

      expect(items.map(({ idempotencyKey }) => idempotencyKey)).toEqual(['key-1']);
    });

    it('returns one page at a time, with the total across every page', async () => {
      const keysOf = ({ items }: { items: Order[] }) =>
        items.map(({ idempotencyKey }) => idempotencyKey);

      const first = await orders.list({}, { page: 1, limit: 2 });
      const second = await orders.list({}, { page: 2, limit: 2 });
      const past = await orders.list({}, { page: 3, limit: 2 });

      expect(keysOf(first)).toEqual(['key-3', 'key-2']);
      expect(keysOf(second)).toEqual(['key-1']);
      expect(keysOf(past)).toEqual([]);
      expect([first.totalItems, second.totalItems, past.totalItems]).toEqual([3, 3, 3]);
    });
  });

  // The version column guards each status change (docs/engineering-conventions.md,
  // Services and data access): UPDATE ... WHERE id = :id AND version = :expected.
  describe('changeStatus', () => {
    const reserve = {
      to: OrderStatus.AWAITING_PAYMENT,
      reason: STATUS_CHANGE_REASONS.STOCK_RESERVED,
    };
    const cancel = {
      to: OrderStatus.CANCELLED,
      reason: STATUS_CHANGE_REASONS.CANCELLED_BY_CUSTOMER,
      cancelReason: CancelReason.CUSTOMER_REQUEST,
    };
    const movesOf = (order: Order | null) =>
      order?.statusHistory?.map(({ fromStatus, toStatus }) => [fromStatus, toStatus]);

    const placed = async (): Promise<Order> => {
      const order = await orders.insert(newOrder(ALICE, 'key-1'));
      if (!order) {
        throw new Error('The order was not inserted');
      }
      return order;
    };

    it('moves the order, moves its version on and records the move, when the version matches', async () => {
      const order = await placed();

      expect(await orders.changeStatus(order.id, order.version, OrderStatus.PENDING, reserve)).toBe(
        true,
      );

      const stored = await orders.findById(order.id);
      expect(stored).toMatchObject({
        status: OrderStatus.AWAITING_PAYMENT,
        version: order.version + 1,
      });
      expect(movesOf(stored)).toEqual([
        [null, OrderStatus.PENDING],
        [OrderStatus.PENDING, OrderStatus.AWAITING_PAYMENT],
      ]);
    });

    it('changes nothing and returns false for a version someone else has moved on', async () => {
      const order = await placed();
      await orders.changeStatus(order.id, order.version, OrderStatus.PENDING, cancel);

      expect(await orders.changeStatus(order.id, order.version, OrderStatus.PENDING, reserve)).toBe(
        false,
      );

      const stored = await orders.findById(order.id);
      expect(stored).toMatchObject({
        status: OrderStatus.CANCELLED,
        cancelReason: CancelReason.CUSTOMER_REQUEST,
        version: order.version + 1,
      });
      expect(movesOf(stored)).toEqual([
        [null, OrderStatus.PENDING],
        [OrderStatus.PENDING, OrderStatus.CANCELLED],
      ]);
    });

    it('lets exactly one of two changes made at once from the same version win', async () => {
      const order = await placed();

      const results = await Promise.all([
        orders.changeStatus(order.id, order.version, OrderStatus.PENDING, reserve),
        orders.changeStatus(order.id, order.version, OrderStatus.PENDING, cancel),
      ]);

      expect([...results].sort()).toEqual([false, true]);
      const stored = await orders.findById(order.id);
      expect(stored?.version).toBe(order.version + 1);
      expect(stored?.statusHistory).toHaveLength(2);
    });

    it('returns false for an order that does not exist, recording nothing', async () => {
      const missing = 'c3333333-3333-4333-8333-333333333333';

      expect(await orders.changeStatus(missing, 1, OrderStatus.PENDING, reserve)).toBe(false);
      expect(await database.dataSource.query('SELECT 1 FROM order_status_history')).toEqual([]);
    });
  });

  describe('Idempotency-Key', () => {
    it('lets two customers use the same key, each for their own order', async () => {
      const alices = await orders.insert(newOrder(ALICE, 'checkout-1'));
      const bobs = await orders.insert(newOrder(BOB, 'checkout-1'));

      expect(alices).not.toBeNull();
      expect(bobs).not.toBeNull();
      expect(bobs?.id).not.toBe(alices?.id);
    });

    it('refuses a second order with the same key from the same customer, inserting nothing', async () => {
      await orders.insert(newOrder(ALICE, 'checkout-1'));

      expect(await orders.insert(newOrder(ALICE, 'checkout-1'))).toBeNull();
      expect((await orders.list({ customerId: ALICE }, { page: 1, limit: 20 })).totalItems).toBe(1);
    });

    it("finds an order by the customer and key, never another customer's", async () => {
      const alices = await orders.insert(newOrder(ALICE, 'checkout-1'));

      expect((await orders.findByIdempotencyKey(ALICE, 'checkout-1'))?.id).toBe(alices?.id);
      expect(await orders.findByIdempotencyKey(BOB, 'checkout-1')).toBeNull();
    });
  });
});
