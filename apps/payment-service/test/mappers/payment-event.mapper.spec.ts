import { PaymentStatus } from '../../src/domain/enums.js';
import {
  toPaymentCompletedPayload,
  toPaymentFailedPayload,
  toPaymentRefundedPayload,
} from '../../src/mappers/payment-event.mapper.js';
import { ORDER_ID, PAYMENT_ID, aPayment } from '../builders/payment.builder.js';

describe('payment event payloads', () => {
  it('PaymentCompleted names the payment and gives the amount in rupees', () => {
    expect(toPaymentCompletedPayload(aPayment({ amountPaise: 107909 }))).toEqual({
      orderId: ORDER_ID,
      paymentId: PAYMENT_ID,
      amount: 1079.09,
    });
  });

  it('PaymentFailed gives the reason', () => {
    const failed = aPayment({ status: PaymentStatus.FAILED, failureReason: 'LIMIT_EXCEEDED' });

    expect(toPaymentFailedPayload(failed)).toEqual({ orderId: ORDER_ID, reason: 'LIMIT_EXCEEDED' });
  });

  it('refuses to describe a payment without a failure reason as failed', () => {
    expect(() => toPaymentFailedPayload(aPayment())).toThrow(
      `Payment ${PAYMENT_ID} has no failure reason`,
    );
  });

  it('PaymentRefunded names the payment and gives the amount in rupees', () => {
    expect(toPaymentRefundedPayload(aPayment({ amountPaise: 50 }))).toEqual({
      orderId: ORDER_ID,
      paymentId: PAYMENT_ID,
      amount: 0.5,
    });
  });
});
