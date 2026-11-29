import { DomainException, paiseToRupees } from '@app/common';
import { ERRORS } from '../constants/errors.js';

/** The top-up would take the balance above the wallet limit. `maxBalance` is in rupees, like the API. */
export class WalletBalanceLimitExceededException extends DomainException {
  constructor(customerId: string, maxBalancePaise: number) {
    super(ERRORS.WALLET_BALANCE_LIMIT_EXCEEDED, {
      details: { customerId, maxBalance: paiseToRupees(maxBalancePaise) },
    });
  }
}
