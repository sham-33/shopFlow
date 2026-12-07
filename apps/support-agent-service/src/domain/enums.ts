/** How a run ended. */
export enum RunStatus {
  /** The agent gave its final answer. */
  COMPLETED = 'COMPLETED',
  /** An error that could not be recovered from, for example the Claude API was down. */
  FAILED = 'FAILED',
  /** A limit was reached (harness/stop-conditions.ts). */
  STOPPED_BUDGET = 'STOPPED_BUDGET',
}

/** Something about a run that a person should look at. */
export enum RunFlag {
  /** The model declined the request. */
  REFUSAL = 'REFUSAL',
  /** The model stopped for a reason this agent should never see. */
  UNEXPECTED_STOP = 'UNEXPECTED_STOP',
}

/** The statuses the order service gives an order. */
export enum OrderStatus {
  PENDING = 'PENDING',
  AWAITING_PAYMENT = 'AWAITING_PAYMENT',
  CONFIRMED = 'CONFIRMED',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
  REFUNDED = 'REFUNDED',
}

// Also sent in events, so the one definition lives in the contracts library.
export { CancelReason, PaymentMethod } from '@app/contracts';
