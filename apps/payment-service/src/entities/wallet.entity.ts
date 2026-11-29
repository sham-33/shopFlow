import { paiseTransformer } from '@app/common';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';

/**
 * A customer's test wallet, which the WALLET gateway charges. The balance is
 * a counter: it only changes through one conditional UPDATE, never a
 * read-modify-write. The CHECK is the last line of defence against a
 * negative balance.
 */
@Entity({ name: 'wallets' })
@Check('chk_wallets_balance_not_negative', '"balance" >= 0')
export class Wallet {
  @PrimaryColumn({ name: 'customer_id', type: 'uuid', primaryKeyConstraintName: 'pk_wallets' })
  public customerId: string;

  /** Balance in paise. Stored as numeric(12,2) rupees. */
  @Column({
    name: 'balance',
    type: 'numeric',
    precision: 12,
    scale: 2,
    transformer: paiseTransformer,
  })
  public balancePaise: number;

  @VersionColumn({ type: 'integer' })
  public version: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  public createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  public updatedAt: Date;
}
