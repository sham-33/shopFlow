// Fixed values used across the inventory service. Error codes live in
// constants/errors.ts.

import { ServiceName } from '@app/contracts';

// Service

/** Name on every log line. */
export const SERVICE_NAME = ServiceName.INVENTORY;

/** Port used when PORT is not set. */
export const DEFAULT_PORT = 3002;

/** Title and description of the Swagger page at /docs. */
export const API_DOCS = {
  title: 'Inventory Service',
  description:
    'Owns the product catalogue and stock levels. Reserves stock for new orders, releases it on cancellation and commits it on payment.',
};

// Database

/** Database used outside production when TYPEORM_DATABASE is not set. */
export const LOCAL_DATABASE = 'inventory_db';

// Products

/** SKU format: upper-case letters, digits and hyphens, not starting with a hyphen. */
export const SKU_PATTERN = /^[A-Z0-9][A-Z0-9-]*$/;
export const SKU_PATTERN_MESSAGE =
  'sku may contain only A-Z, 0-9 and hyphens, and must not start with a hyphen';

/** The largest price a numeric(12,2) column can hold, in rupees. */
export const MAX_PRICE_RUPEES = 9_999_999_999.99;

/** Upper limit for one stock change, to catch typos such as 10000000. */
export const MAX_STOCK_CHANGE = 1_000_000;

/** Swagger description of the `:id` path parameter on product routes. */
export const PRODUCT_ID_PARAM = { name: 'id', description: 'Product ID', format: 'uuid' } as const;

// Messaging

/** Names under which this service records the events it has handled (processed_events). */
export const CONSUMER_NAMES = {
  /** Reserves stock for each OrderCreated. */
  STOCK_RESERVATION: 'inventory-service.stock-reservation',
  /** Sells the reserved stock of each OrderConfirmed. */
  STOCK_COMMIT: 'inventory-service.stock-commit',
  /** Gives back the stock of each OrderCancelled. */
  STOCK_RELEASE: 'inventory-service.stock-release',
} as const;

// Bulk import (docs/plan.md, section 8.2)

/** The first line of a product CSV, in this order. */
export const PRODUCT_CSV_HEADER = 'sku,name,price,quantity';

/** Largest CSV upload: about 100,000 rows. */
export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

/** Most data rows one import may have, so a file never holds too much in memory. */
export const MAX_IMPORT_ROWS = 100_000;

/** Rows a worker parses and validates in one task. */
export const IMPORT_CHUNK_ROWS = 2000;

/** Valid rows inserted per transaction, with their ProductUpdated events. */
export const IMPORT_INSERT_BATCH_ROWS = 500;

/** Bad rows an import job lists in detail; failed_rows still counts them all. */
export const MAX_IMPORT_ERRORS_KEPT = 1000;

/** Worker threads the CSV pool keeps, at the least. */
export const CSV_WORKER_MIN_THREADS = 2;

/** Swagger description of the `:jobId` path parameter. */
export const IMPORT_JOB_ID_PARAM = {
  name: 'jobId',
  description: 'Import job ID',
  format: 'uuid',
} as const;
