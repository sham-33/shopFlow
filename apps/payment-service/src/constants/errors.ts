import type { DomainErrorDefinition } from '@app/common';

/**
 * Every error code the payment service returns, besides COMMON_ERRORS from
 * @app/common. Codes are part of the API: never rename or reuse one.
 */
export const ERRORS = {
  PAYMENT_NOT_FOUND: {
    code: 'PAYMENT_NOT_FOUND',
    kind: 'not_found',
    message: 'Payment not found',
  },
  WALLET_NOT_FOUND: {
    code: 'WALLET_NOT_FOUND',
    kind: 'not_found',
    message: 'This customer has no wallet yet; top it up to create one',
  },
  WALLET_BALANCE_LIMIT_EXCEEDED: {
    code: 'WALLET_BALANCE_LIMIT_EXCEEDED',
    kind: 'unprocessable',
    message: 'The top-up would take the wallet balance above its limit',
  },
  INVOICE_NOT_FOUND: {
    code: 'INVOICE_NOT_FOUND',
    kind: 'not_found',
    message: 'This payment has no invoice to download',
  },
} as const satisfies Record<string, DomainErrorDefinition>;
