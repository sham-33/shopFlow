import { join } from 'node:path';
import {
  startTestDatabase,
  type TestDatabase,
} from '../../../../libs/common/test/helpers/test-database.js';
import { paymentDatabaseConfig } from '../../src/config/database.config.js';
import { PaymentStatus } from '../../src/domain/enums.js';
import { Payment } from '../../src/entities/payment.entity.js';
import { TypeOrmPaymentRepository } from '../../src/repository/typeorm-payment.repository.js';
import { aPayment } from '../builders/payment.builder.js';

const ORDER_1 = '01000000-0000-4000-8000-000000000001';
const ORDER_2 = '02000000-0000-4000-8000-000000000002';

describe('TypeOrmPaymentRepository (Postgres)', () => {
  let database: TestDatabase;
  let payments: TypeOrmPaymentRepository;

  /** Saves a new payment for the database to give its ID and times to. */
  const save = (overrides: Partial<Payment>): Promise<Payment> =>
    database.dataSource.getRepository(Payment).save(
      aPayment({
        id: undefined,
        createdAt: undefined,
        updatedAt: undefined,
        ...overrides,
      }),
    );

  beforeAll(async () => {
    database = await startTestDatabase(
      paymentDatabaseConfig(),
      join(import.meta.dirname, '../../src/migrations'),
    );
    payments = new TypeOrmPaymentRepository(database.dataSource);
  });

  afterAll(async () => {
    await database.stop();
  });

  beforeEach(async () => {
    await database.dataSource.query('TRUNCATE payments');
  });

  it('finds a payment by ID, with its amount in paise', async () => {
    const saved = await save({ orderId: ORDER_1, amountPaise: 107909 });

    expect(await payments.findById(saved.id)).toMatchObject({
      orderId: ORDER_1,
      amountPaise: 107909,
      status: PaymentStatus.COMPLETED,
    });
  });

  it("finds an order's payment, and lists all payments newest first without a filter", async () => {
    const first = await save({ orderId: ORDER_1 });
    const second = await save({ orderId: ORDER_2 });

    const forOrder = await payments.list({ orderId: ORDER_1 }, { page: 1, limit: 20 });
    const all = await payments.list({}, { page: 1, limit: 20 });

    expect(forOrder.items.map(({ id }) => id)).toEqual([first.id]);
    expect(all).toMatchObject({ totalItems: 2 });
    expect(all.items.map(({ id }) => id)).toEqual([second.id, first.id]);
  });

  describe('database guards', () => {
    it('never stores a second payment for one order', async () => {
      await save({ orderId: ORDER_1 });

      await expect(save({ orderId: ORDER_1 })).rejects.toMatchObject({
        constraint: 'uq_payments_order_id',
      });
    });

    it.each([
      ['a failed payment without a reason', { status: PaymentStatus.FAILED, failureReason: null }],
      [
        'a completed payment with a failure reason',
        { status: PaymentStatus.COMPLETED, failureReason: 'DECLINED' },
      ],
    ])('refuses %s', async (_case, overrides) => {
      await expect(save({ orderId: ORDER_1, ...overrides })).rejects.toMatchObject({
        constraint: 'chk_payments_failure_reason',
      });
    });
  });
});
