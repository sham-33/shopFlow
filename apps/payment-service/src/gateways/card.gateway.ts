import { Injectable } from '@nestjs/common';
import { CARD_LIMIT_PAISE } from '../constants.js';
import { DeclineReason, PaymentMethod } from '../domain/enums.js';
import type { ChargeRequest, ChargeResult, PaymentGateway } from './payment-gateway.js';

/** A fake card: declines any amount above the card limit (₹1,00,000). */
@Injectable()
export class CardGateway implements PaymentGateway {
  public readonly method = PaymentMethod.CARD;

  public charge(request: ChargeRequest): Promise<ChargeResult> {
    return Promise.resolve(
      request.amountPaise <= CARD_LIMIT_PAISE
        ? { charged: true }
        : { charged: false, reason: DeclineReason.LIMIT_EXCEEDED },
    );
  }

  /** The card network returns the money; nothing is stored here. */
  public refund(): Promise<void> {
    return Promise.resolve();
  }
}
