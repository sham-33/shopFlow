import { DomainException } from '@app/common';
import { ERRORS } from '../constants/errors.js';

export class WalletNotFoundException extends DomainException {
  constructor(customerId: string) {
    super(ERRORS.WALLET_NOT_FOUND, { details: { customerId } });
  }
}
