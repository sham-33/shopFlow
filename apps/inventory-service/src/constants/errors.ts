import type { DomainErrorDefinition } from '@app/common';

/**
 * Every error code the inventory service returns, besides COMMON_ERRORS from
 * @app/common. Codes are part of the API: never rename or reuse one.
 */
export const ERRORS = {
  PRODUCT_NOT_FOUND: {
    code: 'PRODUCT_NOT_FOUND',
    kind: 'not_found',
    message: 'Product not found',
  },
  DUPLICATE_SKU: {
    code: 'DUPLICATE_SKU',
    kind: 'conflict',
    message: 'A product with this SKU already exists',
  },
  IMPORT_JOB_NOT_FOUND: {
    code: 'IMPORT_JOB_NOT_FOUND',
    kind: 'not_found',
    message: 'Import job not found',
  },
  INVALID_IMPORT_FILE: {
    code: 'INVALID_IMPORT_FILE',
    kind: 'invalid_input',
    message: 'The CSV file cannot be imported',
  },
} as const satisfies Record<string, DomainErrorDefinition>;
