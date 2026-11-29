// Values stored in varchar columns, each limited by a CHECK constraint built
// with sqlIn(). Never rename a value: rows and events already contain it.

/** What happened to an order's payment. */
export enum PaymentStatus {
  /** The customer was charged. */
  COMPLETED = 'COMPLETED',
  /** The gateway declined; failure_reason says why. */
  FAILED = 'FAILED',
  /** A completed payment was given back after the order was cancelled. */
  REFUNDED = 'REFUNDED',
  /**
   * The order was cancelled before it was charged. Kept as a marker, so a
   * payment request that arrives late (from a retry topic) is skipped.
   */
  CANCELLED = 'CANCELLED',
}

/**
 * Why a gateway declined a charge. Stored in payments.failure_reason and sent
 * as PaymentFailed's reason.
 */
export enum DeclineReason {
  /** WALLET: the balance is lower than the amount, or the customer has no wallet. */
  INSUFFICIENT_BALANCE = 'INSUFFICIENT_BALANCE',
  /** CARD: the amount is above the card limit. */
  LIMIT_EXCEEDED = 'LIMIT_EXCEEDED',
  /** UPI: the bank declined. */
  DECLINED = 'DECLINED',
}

// Also sent in events, so the one definition lives in the contracts library.
export { PaymentMethod } from '@app/contracts';
