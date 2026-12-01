import { DomainException } from '@app/common';
import { ERRORS } from '../constants/errors.js';
import type { InvoiceUnavailableReason } from '../domain/enums.js';

/** No PDF to download; `details.reason` says whether one will come. */
export class InvoiceNotFoundException extends DomainException {
  constructor(paymentId: string, reason: InvoiceUnavailableReason) {
    super(ERRORS.INVOICE_NOT_FOUND, { details: { paymentId, reason } });
  }
}
