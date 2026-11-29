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

  /**
   * Takes `amountPaise` from the balance, but only if that much is there, in
   * one conditional UPDATE (balance = balance - n WHERE balance >= n), so two
   * charges at once can never overspend. Returns false, changing nothing,
   * when the balance is too low or the customer has no wallet.
   */
  debit(customerId: string, amountPaise: number, manager?: EntityManager): Promise<boolean>;

  /**
   * Gives `amountPaise` back (a refund). No limit applies: it returns money
   * that was in the wallet. Returns false when the customer has no wallet.
   */
  credit(customerId: string, amountPaise: number, manager?: EntityManager): Promise<boolean>;
}

/** Injection token for WalletRepository. */
export const WALLET_REPOSITORY = Symbol('WALLET_REPOSITORY');
