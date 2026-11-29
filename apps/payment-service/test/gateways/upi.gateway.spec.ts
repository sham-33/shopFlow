import type { EntityManager } from 'typeorm';
import { DeclineReason, PaymentMethod } from '../../src/domain/enums.js';
import type { PaymentGateway } from '../../src/gateways/payment-gateway.js';
import type { RandomSource } from '../../src/gateways/random-source.js';
import { UpiGateway } from '../../src/gateways/upi.gateway.js';
import { CUSTOMER_ID, ORDER_ID, aPayment } from '../builders/payment.builder.js';

/** A random source that always returns `value`. */
const always = (value: number): RandomSource => ({ next: () => value });

/** The gateway, used through the interface as the factory hands it out. */
const upi = (random: RandomSource, failureRate: number): PaymentGateway =>
  new UpiGateway(random, failureRate);

describe('UpiGateway', () => {
  const manager = {} as EntityManager;
  const request = { orderId: ORDER_ID, customerId: CUSTOMER_ID, amountPaise: 107909 };

  it('is the UPI method', () => {
    expect(upi(always(0.5), 0.1).method).toBe(PaymentMethod.UPI);
  });

  it.each([
    [0.05, 0.1],
    [0.0999, 0.1],
    [0, 0.1],
    [0.9999, 1],
  ])(
    'declines with DECLINED when the random number %s is below the failure rate %s',
    async (random, rate) => {
      expect(await upi(always(random), rate).charge(request, manager)).toEqual({
        charged: false,
        reason: DeclineReason.DECLINED,
      });
    },
  );

  it.each([
    [0.5, 0.1],
    [0.1, 0.1],
    [0, 0],
  ])('charges when the random number %s is not below the failure rate %s', async (random, rate) => {
    expect(await upi(always(random), rate).charge(request, manager)).toEqual({
      charged: true,
    });
  });

  it('draws one random number per charge', async () => {
    const random = { next: vi.fn<RandomSource['next']>().mockReturnValue(0.5) };
    const gateway = upi(random, 0.1);

    await gateway.charge(request, manager);
    await gateway.charge(request, manager);

    expect(random.next).toHaveBeenCalledTimes(2);
  });

  it('refunds without a hitch, and without drawing a random number', async () => {
    const random = { next: vi.fn<RandomSource['next']>() };

    await expect(upi(random, 1).refund(aPayment(), manager)).resolves.toBeUndefined();
    expect(random.next).not.toHaveBeenCalled();
  });
});
