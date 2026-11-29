import type { DataSource, EntityManager } from 'typeorm';
import type { Mocked } from 'vitest';
import { WalletBalanceLimitExceededException } from '../../src/exceptions/wallet-balance-limit-exceeded.exception.js';
import { WalletNotFoundException } from '../../src/exceptions/wallet-not-found.exception.js';
import type { WalletRepository } from '../../src/repository/wallet.repository.js';
import { WalletsService } from '../../src/services/wallets.service.js';
import { CUSTOMER_ID, aWallet } from '../builders/payment.builder.js';

describe('WalletsService', () => {
  const manager = { name: 'transaction manager' } as unknown as EntityManager;
  let wallets: Mocked<WalletRepository>;
  let service: WalletsService;

  beforeEach(() => {
    wallets = {
      findByCustomerId: vi.fn<WalletRepository['findByCustomerId']>(),
      topUp: vi.fn<WalletRepository['topUp']>().mockResolvedValue(true),
      debit: vi.fn<WalletRepository['debit']>(),
      credit: vi.fn<WalletRepository['credit']>(),
    };
    service = new WalletsService(wallets, {
      transaction: (work: (m: EntityManager) => Promise<unknown>) => work(manager),
    } as unknown as DataSource);
  });

  describe('getByCustomerId', () => {
    it('returns the wallet', async () => {
      const wallet = aWallet();
      wallets.findByCustomerId.mockResolvedValue(wallet);

      await expect(service.getByCustomerId(CUSTOMER_ID)).resolves.toBe(wallet);
    });

    it('throws WALLET_NOT_FOUND, naming the customer, when there is no wallet', async () => {
      wallets.findByCustomerId.mockResolvedValue(null);

      const found = service.getByCustomerId(CUSTOMER_ID);

      await expect(found).rejects.toBeInstanceOf(WalletNotFoundException);
      await expect(found).rejects.toMatchObject({
        code: 'WALLET_NOT_FOUND',
        kind: 'not_found',
        details: { customerId: CUSTOMER_ID },
      });
    });
  });

  describe('topUp', () => {
    it('adds the amount under the ₹10,00,000 limit and returns the wallet as it is now', async () => {
      const after = aWallet({ balancePaise: 200000 });
      wallets.findByCustomerId.mockResolvedValue(after);

      await expect(service.topUp(CUSTOMER_ID, 50000)).resolves.toBe(after);

      expect(wallets.topUp).toHaveBeenCalledWith(CUSTOMER_ID, 50000, 100_000_000, manager);
    });

    it('reads the balance in the same transaction, so it shows this top-up and no later one', async () => {
      wallets.findByCustomerId.mockResolvedValue(aWallet());

      await service.topUp(CUSTOMER_ID, 50000);

      expect(wallets.findByCustomerId).toHaveBeenCalledWith(CUSTOMER_ID, manager);
    });

    it('refuses a top-up past the limit with WALLET_BALANCE_LIMIT_EXCEEDED, giving the limit in rupees', async () => {
      wallets.topUp.mockResolvedValue(false);

      const topUp = service.topUp(CUSTOMER_ID, 50000);

      await expect(topUp).rejects.toBeInstanceOf(WalletBalanceLimitExceededException);
      await expect(topUp).rejects.toMatchObject({
        code: 'WALLET_BALANCE_LIMIT_EXCEEDED',
        kind: 'unprocessable',
        details: { customerId: CUSTOMER_ID, maxBalance: 1_000_000 },
      });
      expect(wallets.findByCustomerId).not.toHaveBeenCalled();
    });

    it('fails loudly if the wallet is missing right after its top-up', async () => {
      wallets.findByCustomerId.mockResolvedValue(null);

      await expect(service.topUp(CUSTOMER_ID, 50000)).rejects.toThrow(
        `Wallet of ${CUSTOMER_ID} is missing right after its top-up`,
      );
    });
  });
});
