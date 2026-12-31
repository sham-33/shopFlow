/** What a token allows. Its value is written into the token: never rename one. */
export enum Scope {
  /** Use the shop as the token's customer. Every token has it. */
  SHOP = 'shop',
  /** Also run the shop: create and restock products. */
  ADMIN = 'admin',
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

/** The statuses the payment service gives a payment. */
export enum PaymentStatus {
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  REFUNDED = 'REFUNDED',
}

// Also sent in events, so the one definition lives in the contracts library.
export { CancelReason, PaymentMethod } from '@app/contracts';
