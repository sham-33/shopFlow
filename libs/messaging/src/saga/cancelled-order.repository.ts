import type { CancelReason } from '@app/contracts';
import type { EntityManager } from 'typeorm';

/**
 * The orders this service knows were cancelled. Pass the manager of the
 * handler's transaction, so the record commits with the rest of the work.
 */
export interface CancelledOrderRepository {
  /** Remembers that the order was cancelled. Recording it again changes nothing. */
  record(orderId: string, reason: CancelReason, manager: EntityManager): Promise<void>;

  isCancelled(orderId: string, manager: EntityManager): Promise<boolean>;
}

/** Injection token for CancelledOrderRepository. */
export const CANCELLED_ORDER_REPOSITORY = Symbol('CANCELLED_ORDER_REPOSITORY');
