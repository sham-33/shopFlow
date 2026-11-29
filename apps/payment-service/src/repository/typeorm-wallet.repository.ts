import { paiseTransformer } from '@app/common';
import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { Wallet } from '../entities/wallet.entity.js';
import type { WalletRepository } from './wallet.repository.js';

@Injectable()
export class TypeOrmWalletRepository implements WalletRepository {
  constructor(private readonly dataSource: DataSource) {}

  public findByCustomerId(customerId: string, manager?: EntityManager): Promise<Wallet | null> {
    return (manager ?? this.dataSource.manager).getRepository(Wallet).findOneBy({ customerId });
  }

  public async topUp(
    customerId: string,
    amountPaise: number,
    maxBalancePaise: number,
    manager?: EntityManager,
  ): Promise<boolean> {
    // Create or add in one statement: two first top-ups racing each other
    // still end in one wallet holding both. The WHERE clauses keep the
    // balance under the limit; when they fail, no row is returned.
    const rows = await (manager ?? this.dataSource.manager).query<{ customer_id: string }[]>(
      `INSERT INTO wallets (customer_id, balance, version)
       SELECT $1::uuid, $2::numeric, 1
       WHERE $2::numeric <= $3::numeric
       ON CONFLICT (customer_id) DO UPDATE
         SET balance = wallets.balance + EXCLUDED.balance,
             version = wallets.version + 1,
             updated_at = now()
         WHERE wallets.balance + EXCLUDED.balance <= $3::numeric
       RETURNING customer_id`,
      [customerId, paiseTransformer.to(amountPaise), paiseTransformer.to(maxBalancePaise)],
    );
    return rows.length > 0;
  }

  public async debit(
    customerId: string,
    amountPaise: number,
    manager?: EntityManager,
  ): Promise<boolean> {
    // The check and the change are one statement, so two charges can never
    // both take the last rupees. TypeORM also bumps version and updated_at.
    const result = await (manager ?? this.dataSource.manager)
      .createQueryBuilder()
      .update(Wallet)
      .set({ balancePaise: () => 'balance - :amount' })
      .where('customer_id = :customerId AND balance >= :amount', {
        customerId,
        amount: paiseTransformer.to(amountPaise),
      })
      .execute();
    return (result.affected ?? 0) > 0;
  }

  public async credit(
    customerId: string,
    amountPaise: number,
    manager?: EntityManager,
  ): Promise<boolean> {
    const result = await (manager ?? this.dataSource.manager)
      .createQueryBuilder()
      .update(Wallet)
      .set({ balancePaise: () => 'balance + :amount' })
      .where('customer_id = :customerId', { customerId })
      .setParameter('amount', paiseTransformer.to(amountPaise))
      .execute();
    return (result.affected ?? 0) > 0;
  }
}
