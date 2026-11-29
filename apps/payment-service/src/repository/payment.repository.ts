import type { PageRequest } from '@app/common';
import type { EntityManager } from 'typeorm';
import type { Payment } from '../entities/payment.entity.js';

export interface PaymentFilter {
  orderId?: string;
}

/**
 * Database access for payments. Every method takes an optional EntityManager
 * so a caller can put several calls (and an outbox event) in one transaction.
 */
export interface PaymentRepository {
  findById(id: string, manager?: EntityManager): Promise<Payment | null>;

  /** One page of payments, newest first. */
  list(filter: PaymentFilter, page: PageRequest): Promise<{ items: Payment[]; totalItems: number }>;
}

/** Injection token for PaymentRepository. */
export const PAYMENT_REPOSITORY = Symbol('PAYMENT_REPOSITORY');
