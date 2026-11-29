import { paiseToRupees } from '@app/common';
import type {
  PaymentCompletedPayload,
  PaymentFailedPayload,
  PaymentRefundedPayload,
} from '@app/contracts';
import type { Payment } from '../entities/payment.entity.js';

// Converts payments into event payloads: money in rupees, only what other
// services need.

/** The order service confirms the order. */
export function toPaymentCompletedPayload(payment: Payment): PaymentCompletedPayload {
  return {
    orderId: payment.orderId,
    paymentId: payment.id,
    amount: paiseToRupees(payment.amountPaise),
  };
}

/** The order service cancels the order. */
export function toPaymentFailedPayload(payment: Payment): PaymentFailedPayload {
  if (payment.failureReason === null) {
    throw new Error(`Payment ${payment.id} has no failure reason`);
  }
  return { orderId: payment.orderId, reason: payment.failureReason };
}

/** The order service marks the cancelled order REFUNDED. */
export function toPaymentRefundedPayload(payment: Payment): PaymentRefundedPayload {
  return {
    orderId: payment.orderId,
    paymentId: payment.id,
    amount: paiseToRupees(payment.amountPaise),
  };
}
