import { paiseTransformer, sqlIn } from '@app/common';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { FAILURE_REASON_MAX_LENGTH } from '../constants.js';
import { PaymentMethod, PaymentStatus } from '../domain/enums.js';

/** One order line as the invoice shows it. Money in paise. */
export interface InvoiceLineDetails {
  productId: string;
  sku: string;
  name: string;
  quantity: number;
  unitPricePaise: number;
}

/** What the invoice shows besides the total, as the order service sent it. Money in paise. */
export interface InvoiceDetails {
  lines: InvoiceLineDetails[];
  subtotalPaise: number;
  discountPaise: number;
  couponCode: string | null;
}

/**
 * The payment for one order. The unique order_id is a business guard: even a
 * bug can never charge the same order twice.
 */
@Entity({ name: 'payments' })
@Unique('uq_payments_order_id', ['orderId'])
@Check('chk_payments_amount_not_negative', '"amount" >= 0')
@Check('chk_payments_method', sqlIn('method', Object.values(PaymentMethod)))
@Check('chk_payments_status', sqlIn('status', Object.values(PaymentStatus)))
// A failed payment says why; no other payment has a failure reason.
@Check('chk_payments_failure_reason', `("status" = 'FAILED') = ("failure_reason" IS NOT NULL)`)
export class Payment {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'pk_payments' })
  public id: string;

  /** The order in the order service. Not a foreign key: that table is in another database. */
  @Column({ name: 'order_id', type: 'uuid' })
  public orderId: string;

  @Column({ name: 'customer_id', type: 'uuid' })
  public customerId: string;

  /** What the order asked for, in paise. Stored as numeric(12,2) rupees. */
  @Column({
    name: 'amount',
    type: 'numeric',
    precision: 12,
    scale: 2,
    transformer: paiseTransformer,
  })
  public amountPaise: number;

  @Column({ type: 'char', length: 3 })
  public currency: string;

  @Column({ type: 'varchar', length: 10 })
  public method: PaymentMethod;

  @Column({ type: 'varchar', length: 20 })
  public status: PaymentStatus;

  /** Why the gateway declined, as PaymentFailed carries it, for example INSUFFICIENT_BALANCE. */
  @Column({
    name: 'failure_reason',
    type: 'varchar',
    length: FAILURE_REASON_MAX_LENGTH,
    nullable: true,
  })
  public failureReason: string | null;

  /**
   * The order's lines, subtotal, discount and coupon, kept so the invoice can
   * be drawn again at any time. Null when the order service did not send them.
   */
  @Column({ name: 'invoice_details', type: 'jsonb', nullable: true })
  public invoiceDetails: InvoiceDetails | null;

  /** The invoice PDF's file name in INVOICE_DIR, once it is written; null until then. */
  @Column({ name: 'invoice_path', type: 'varchar', length: 255, nullable: true })
  public invoicePath: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  public createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  public updatedAt: Date;
}
