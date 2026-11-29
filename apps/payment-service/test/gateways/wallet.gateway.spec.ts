import type { EntityManager } from 'typeorm';
import type { Mocked } from 'vitest';
import { DeclineReason, PaymentMethod } from '../../src/domain/enums.js';
import { WalletGateway } from '../../src/gateways/wallet.gateway.js';
import type { WalletRepository } from '../../src/repository/wallet.repository.js';
import { CUSTOMER_ID, ORDER_ID, aPayment } from '../builders/payment.builder.js';

describe('WalletGateway', () => {
  const manager = { name: 'payment transaction' } as unknown as EntityManager;
  const request = { orderId: ORDER_ID, customerId: CUSTOMER_ID, amountPaise: 107909 };
  let wallets: Mocked<Pick<WalletRepository, 'debit' | 'credit'>>;
  let gateway: WalletGateway;

  beforeEach(() => {
    wallets = {
      debit: vi.fn<WalletRepository['debit']>().mockResolvedValue(true),
      credit: vi.fn<WalletRepository['credit']>().mockResolvedValue(true),
    };
    gateway = new WalletGateway(wallets as unknown as WalletRepository);
  });

  it('is the WALLET method', () => {
    expect(gateway.method).toBe(PaymentMethod.WALLET);
  });

  describe('charge', () => {
    it('takes the amount from the wallet, in the payment transaction', async () => {
      expect(await gateway.charge(request, manager)).toEqual({ charged: true });

      expect(wallets.debit).toHaveBeenCalledExactlyOnceWith(CUSTOMER_ID, 107909, manager);
    });

    it('declines with INSUFFICIENT_BALANCE when the balance is too low or there is no wallet', async () => {
      wallets.debit.mockResolvedValue(false);

      expect(await gateway.charge(request, manager)).toEqual({
        charged: false,
        reason: DeclineReason.INSUFFICIENT_BALANCE,
      });
    });

    it('passes on a database error, which is not a decline', async () => {
      const failure = new Error('connection lost');
      wallets.debit.mockRejectedValue(failure);

      await expect(gateway.charge(request, manager)).rejects.toBe(failure);
    });
  });

  describe('refund', () => {
    it("puts the payment's amount back in the customer's wallet, in the transaction", async () => {
      await gateway.refund(aPayment({ amountPaise: 107909 }), manager);

      expect(wallets.credit).toHaveBeenCalledExactlyOnceWith(CUSTOMER_ID, 107909, manager);
    });

    it('fails loudly when the wallet it charged has gone', async () => {
      wallets.credit.mockResolvedValue(false);

      await expect(gateway.refund(aPayment(), manager)).rejects.toThrow(
        `Cannot refund payment c3a1b2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d: customer ${CUSTOMER_ID} has no wallet`,
      );
    });
  });
});
