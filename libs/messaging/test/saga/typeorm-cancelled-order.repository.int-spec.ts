import { join } from 'node:path';
import { CancelReason } from '@app/contracts';
import {
  startTestDatabase,
  type TestDatabase,
} from '../../../common/test/helpers/test-database.js';
import { inventoryDatabaseConfig } from '../../../../apps/inventory-service/src/config/database.config.js';
import { CancelledOrder } from '../../src/saga/cancelled-order.entity.js';
import { TypeOrmCancelledOrderRepository } from '../../src/saga/typeorm-cancelled-order.repository.js';

const ORDER_ID = '0b5a1f9e-3c2d-4e8f-9a7b-6c5d4e3f2a1b';

describe('TypeOrmCancelledOrderRepository (Postgres)', () => {
  let database: TestDatabase;
  const cancelled = new TypeOrmCancelledOrderRepository();

  beforeAll(async () => {
    // The library has no migrations of its own; the inventory service's create the table.
    database = await startTestDatabase(
      inventoryDatabaseConfig(),
      join(import.meta.dirname, '../../../../apps/inventory-service/src/migrations'),
    );
  });

  afterAll(async () => {
    await database.stop();
  });

  beforeEach(async () => {
    await database.dataSource.query('TRUNCATE cancelled_orders');
  });

  it('remembers a cancelled order', async () => {
    const { manager } = database.dataSource;

    expect(await cancelled.isCancelled(ORDER_ID, manager)).toBe(false);
    await cancelled.record(ORDER_ID, CancelReason.CUSTOMER_REQUEST, manager);

    expect(await cancelled.isCancelled(ORDER_ID, manager)).toBe(true);
  });

  it('keeps the first reason when the cancellation is recorded again', async () => {
    const { manager } = database.dataSource;

    await cancelled.record(ORDER_ID, CancelReason.PAYMENT_FAILED, manager);
    await cancelled.record(ORDER_ID, CancelReason.CUSTOMER_REQUEST, manager);

    expect(await manager.getRepository(CancelledOrder).find()).toEqual([
      expect.objectContaining({ orderId: ORDER_ID, reason: CancelReason.PAYMENT_FAILED }),
    ]);
  });
});
