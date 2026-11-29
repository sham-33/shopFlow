import type { EntityManager } from 'typeorm';
import { DeclineReason, PaymentMethod } from '../../src/domain/enums.js';
import { CardGateway } from '../../src/gateways/card.gateway.js';
import type { PaymentGateway } from '../../src/gateways/payment-gateway.js';
import { CUSTOMER_ID, ORDER_ID, aPayment } from '../builders/payment.builder.js';

describe('CardGateway', () => {
  const manager = {} as EntityManager;
  // Used through the interface, as the factory hands it out.
  const gateway: PaymentGateway = new CardGateway();
  const charge = (amountPaise: number) =>
    gateway.charge({ orderId: ORDER_ID, customerId: CUSTOMER_ID, amountPaise }, manager);

  it('is the CARD method', () => {
    expect(gateway.method).toBe(PaymentMethod.CARD);
  });

  it.each([
    ['₹0.01', 1],
    ['₹1,079.09', 107909],
    ['exactly the ₹1,00,000 limit', 10_000_000],
  ])('charges %s', async (_case, amountPaise) => {
    expect(await charge(amountPaise)).toEqual({ charged: true });
  });

  it.each([
    ['one paisa over the limit', 10_000_001],
    ['₹5,00,000', 50_000_000],
  ])('declines %s with LIMIT_EXCEEDED', async (_case, amountPaise) => {
    expect(await charge(amountPaise)).toEqual({
      charged: false,
      reason: DeclineReason.LIMIT_EXCEEDED,
    });
  });

  it('refunds without a hitch: the card network returns the money', async () => {
    await expect(gateway.refund(aPayment(), manager)).resolves.toBeUndefined();
  });
});
