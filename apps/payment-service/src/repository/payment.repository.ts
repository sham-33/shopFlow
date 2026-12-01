import type { PageRequest } from '@app/common';
import type { EntityManager } from 'typeorm';
import type { PaymentMethod, PaymentStatus } from '../domain/enums.js';
import type { InvoiceDetails, Payment } from '../entities/payment.entity.js';

/** What to store for a new payment. Money in paise. */
export interface NewPayment {
  orderId: string;
  customerId: string;
  amountPaise: number;
  currency: string;
  method: PaymentMethod;
  status: PaymentStatus;
  /** Set exactly when the status is FAILED. */
  failureReason: string | null;
  invoiceDetails: InvoiceDetails | null;
}

export interface PaymentFilter {
  orderId?: string;
}

/**
 * Database access for payments. Every method takes an optional EntityManager
 * so a caller can put several calls (and an outbox event) in one transaction.
 */
export interface PaymentRepository {
  findById(id: string, manager?: EntityManager): Promise<Payment | null>;

  /** The order's payment, or null. An order has at most one (uq_payments_order_id). */
  findByOrderId(orderId: string, manager?: EntityManager): Promise<Payment | null>;

  /** Inserts the payment and returns it with its ID and times. */
  insert(payment: NewPayment, manager?: EntityManager): Promise<Payment>;

  /**
   * Marks a COMPLETED payment REFUNDED, in one conditional UPDATE. Returns
   * false, changing nothing, if it is no longer COMPLETED.
   */
  markRefunded(id: string, manager?: EntityManager): Promise<boolean>;

  /** Records the file name of the payment's invoice PDF. */
  setInvoicePath(id: string, fileName: string, manager?: EntityManager): Promise<void>;

  /**
   * Payments that were charged (COMPLETED, or REFUNDED later) but have no
   * invoice file yet, oldest first, at most `limit`.
   */
  findPaidWithoutInvoice(limit: number, manager?: EntityManager): Promise<Payment[]>;

  /** One page of payments, newest first. */
  list(filter: PaymentFilter, page: PageRequest): Promise<{ items: Payment[]; totalItems: number }>;
}

/** Injection token for PaymentRepository. */
export const PAYMENT_REPOSITORY = Symbol('PAYMENT_REPOSITORY');
