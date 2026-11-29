import type { EntityManager } from 'typeorm';
import type { DeclineReason, PaymentMethod } from '../domain/enums.js';
import type { Payment } from '../entities/payment.entity.js';

/** What a gateway is asked to charge. Money in paise. */
export interface ChargeRequest {
  readonly orderId: string;
  readonly customerId: string;
  readonly amountPaise: number;
}

/** Every gateway answers in this one shape, so any gateway can stand in for another. */
export type ChargeResult = { charged: true } | { charged: false; reason: DeclineReason };

/**
 * One payment method (Strategy pattern). There is no real payment provider:
 * each gateway is a fake with clear rules for success and failure
 * (docs/plan.md, section 3.3), so every path of the Saga can be tested on
 * purpose. PaymentGatewayFactory picks the gateway from the payment method,
 * so adding a method means adding one class.
 */
export interface PaymentGateway {
  readonly method: PaymentMethod;

  /**
   * Takes the money, or says why not. A decline is a normal answer, not an
   * error. Runs in the caller's transaction (`manager`), so a wallet charge
   * rolls back with the rest of the payment.
   */
  charge(request: ChargeRequest, manager: EntityManager): Promise<ChargeResult>;

  /** Gives a completed payment's money back. Always succeeds for a payment this gateway charged. */
  refund(payment: Payment, manager: EntityManager): Promise<void>;
}
