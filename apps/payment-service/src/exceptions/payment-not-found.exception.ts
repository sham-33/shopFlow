import { DomainException } from '@app/common';
import { ERRORS } from '../constants/errors.js';

export class PaymentNotFoundException extends DomainException {
  constructor(paymentId: string) {
    super(ERRORS.PAYMENT_NOT_FOUND, { details: { paymentId } });
  }
}
