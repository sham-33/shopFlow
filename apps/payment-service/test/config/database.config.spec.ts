import { CancelledOrder, OutboxEvent, ProcessedEvent } from '@app/messaging';
import { paymentDatabaseConfig } from '../../src/config/database.config.js';
import { Payment } from '../../src/entities/payment.entity.js';
import { Wallet } from '../../src/entities/wallet.entity.js';

describe('paymentDatabaseConfig', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses payment_db locally and lists the payment entities and the messaging tables', () => {
    vi.stubEnv('TYPEORM_DATABASE', '');

    expect(paymentDatabaseConfig()).toMatchObject({
      database: 'payment_db',
      entities: [Payment, Wallet, OutboxEvent, ProcessedEvent, CancelledOrder],
    });
  });
});
