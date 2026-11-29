import { join } from 'node:path';
import {
  startTestDatabase,
  type TestDatabase,
} from '../../../../libs/common/test/helpers/test-database.js';
import { orderDatabaseConfig } from '../../src/config/database.config.js';
import { OrderStatus } from '../../src/domain/enums.js';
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
