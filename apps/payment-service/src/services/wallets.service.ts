import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MAX_WALLET_BALANCE_PAISE } from '../constants.js';
import type { Wallet } from '../entities/wallet.entity.js';
import { WalletBalanceLimitExceededException } from '../exceptions/wallet-balance-limit-exceeded.exception.js';
import { WalletNotFoundException } from '../exceptions/wallet-not-found.exception.js';
import { WALLET_REPOSITORY, type WalletRepository } from '../repository/wallet.repository.js';

/**
 * Test wallets, which the WALLET gateway charges. Knows nothing about HTTP;
 * works with money in paise.
 */
@Injectable()
export class WalletsService {
  constructor(
    @Inject(WALLET_REPOSITORY) private readonly wallets: WalletRepository,
    private readonly dataSource: DataSource,
  ) {}

  public async getByCustomerId(customerId: string): Promise<Wallet> {
    const wallet = await this.wallets.findByCustomerId(customerId);
    if (!wallet) {
      throw new WalletNotFoundException(customerId);
    }
    return wallet;
  }

  /**
   * Adds money to the customer's wallet, creating it on the first top-up.
   * The balance is read back in the same transaction: the top-up keeps the
   * row locked until commit, so the result shows this top-up and no later one.
   */
  public topUp(customerId: string, amountPaise: number): Promise<Wallet> {
    return this.dataSource.transaction(async (manager) => {
      if (!(await this.wallets.topUp(customerId, amountPaise, MAX_WALLET_BALANCE_PAISE, manager))) {
        throw new WalletBalanceLimitExceededException(customerId, MAX_WALLET_BALANCE_PAISE);
      }
      const wallet = await this.wallets.findByCustomerId(customerId, manager);
      if (!wallet) {
        throw new Error(`Wallet of ${customerId} is missing right after its top-up`);
      }
      return wallet;
    });
  }
}
