import type { EntityManager } from 'typeorm';
import type { Wallet } from '../entities/wallet.entity.js';

/** Database access for wallets. The service depends on this interface, not on TypeORM. */
export interface WalletRepository {
  findByCustomerId(customerId: string, manager?: EntityManager): Promise<Wallet | null>;

  /**
   * Adds `amountPaise` to the customer's balance, creating the wallet with that
   * balance if there is none, in one atomic statement:
   *
   *   INSERT … ON CONFLICT (customer_id) DO UPDATE
   *   SET balance = balance + n WHERE balance + n <= max
   *
   * Concurrent top-ups never overwrite each other. Returns false, changing
   * nothing, when the balance would go above `maxBalancePaise`.
   */
  topUp(
    customerId: string,
    amountPaise: number,
    maxBalancePaise: number,
    manager?: EntityManager,
  ): Promise<boolean>;
}

/** Injection token for WalletRepository. */
export const WALLET_REPOSITORY = Symbol('WALLET_REPOSITORY');
