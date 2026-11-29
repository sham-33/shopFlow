import { sqlIn } from '@app/common';
import { CancelReason } from '@app/contracts';
import { Check, Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * An order this service knows was cancelled (docs/plan.md, section 5.3).
 * Retry topics do not keep the order of events, so a request for an order
 * can arrive after its OrderCancelled; the service checks this table and
 * refuses such late work instead of reserving or charging for nothing.
 */
@Entity({ name: 'cancelled_orders' })
@Check('chk_cancelled_orders_reason', sqlIn('reason', Object.values(CancelReason)))
export class CancelledOrder {
  @PrimaryColumn({
    name: 'order_id',
    type: 'uuid',
    primaryKeyConstraintName: 'pk_cancelled_orders',
  })
  public orderId: string;

  @Column({ type: 'varchar', length: 30 })
  public reason: CancelReason;

  @CreateDateColumn({ name: 'cancelled_at', type: 'timestamptz' })
  public cancelledAt: Date;
}
