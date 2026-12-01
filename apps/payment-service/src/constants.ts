// Fixed values used across the payment service. Error codes live in
// constants/errors.ts.

import { ServiceName } from '@app/contracts';

// Service

/** Name on every log line. */
export const SERVICE_NAME = ServiceName.PAYMENT;

/** Port used when PORT is not set. */
export const DEFAULT_PORT = 3003;

/** Title and description of the Swagger page at /docs. */
export const API_DOCS = {
  title: 'Payment Service',
  description: 'Charges customers, refunds cancelled orders and creates invoice PDFs.',
};

// Database

/** Database used outside production when TYPEORM_DATABASE is not set. */
export const LOCAL_DATABASE = 'payment_db';

// Wallets

/** Every wallet holds Indian rupees. */
export const WALLET_CURRENCY = 'INR';

/** Largest single top-up, in rupees (₹1,00,000), to catch typos such as 1000000. */
export const MAX_TOP_UP_RUPEES = 100_000;

/** Highest balance a test wallet may reach: ₹10,00,000, in paise. */
export const MAX_WALLET_BALANCE_PAISE = 100_000_000;

/** Swagger description of the `:customerId` path parameter on wallet routes. */
export const CUSTOMER_ID_PARAM = {
  name: 'customerId',
  description: 'Customer ID',
  format: 'uuid',
} as const;

// Payments

/** Swagger description of the `:id` path parameter on payment routes. */
export const PAYMENT_ID_PARAM = { name: 'id', description: 'Payment ID', format: 'uuid' } as const;

/** Longest failure reason a payment stores, as PaymentFailed carries it (INSUFFICIENT_BALANCE). */
export const FAILURE_REASON_MAX_LENGTH = 64;

// Gateways

/** CARD declines any amount above this: ₹1,00,000, in paise. */
export const CARD_LIMIT_PAISE = 10_000_000;

/** UPI_FAILURE_RATE outside production when it is not set: 1 charge in 10 is declined. */
export const DEFAULT_UPI_FAILURE_RATE = '0.1';

// Messaging

/** Names under which this service records the events it has handled (processed_events). */
export const CONSUMER_NAMES = {
  /** Charges each OrderPaymentRequested. */
  CHARGE: 'payment-service.charge',
  /** Refunds the completed payment of each OrderCancelled. */
  REFUND: 'payment-service.refund',
} as const;

// Invoices (docs/plan.md, section 8.3)

/** Where invoice PDFs are written outside production when INVOICE_DIR is not set. */
export const LOCAL_INVOICE_DIR = 'var/invoices';

/** Invoice threads kept ready: drawing a PDF is short and payments come one at a time. */
export const INVOICE_WORKER_MIN_THREADS = 1;

/** Missing invoices drawn per round when the service starts. */
export const INVOICE_CATCH_UP_BATCH = 100;
