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

/** Why a payment's invoice cannot be downloaded. */
export enum InvoiceUnavailableReason {
  /** The payment was never charged (it FAILED): there is no invoice. */
  NOT_PAID = 'NOT_PAID',
  /** It is being drawn; try again in a moment. */
  NOT_GENERATED_YET = 'NOT_GENERATED_YET',
}

// Also sent in events, so the one definition lives in the contracts library.
export { PaymentMethod } from '@app/contracts';
