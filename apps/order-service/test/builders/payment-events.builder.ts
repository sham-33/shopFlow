import { createEvent, type EventEnvelope, EventType } from '@app/contracts';
import { ORDER_ID } from './order.builder.js';

/** The payment service charged ORDER_ID ₹999 (aPayment's order total). */
export function aPaymentCompleted(orderId = ORDER_ID): EventEnvelope<EventType.PAYMENT_COMPLETED> {
  return createEvent(
    EventType.PAYMENT_COMPLETED,
    { orderId, paymentId: 'c3a1b2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d', amount: 999 },
    { correlationId: 'c-91ab', causationId: '7a6b5c4d-3e2f-4a1b-8c9d-0e1f2a3b4c5d' },
  );
}

/** The payment service declined ORDER_ID. */
export function aPaymentFailed(
  reason = 'INSUFFICIENT_BALANCE',
  orderId = ORDER_ID,
): EventEnvelope<EventType.PAYMENT_FAILED> {
  return createEvent(
    EventType.PAYMENT_FAILED,
    { orderId, reason },
    { correlationId: 'c-91ab', causationId: '7a6b5c4d-3e2f-4a1b-8c9d-0e1f2a3b4c5d' },
  );
}

/** The payment service gave ORDER_ID's ₹999 back. */
export function aPaymentRefunded(orderId = ORDER_ID): EventEnvelope<EventType.PAYMENT_REFUNDED> {
  return createEvent(
    EventType.PAYMENT_REFUNDED,
    { orderId, paymentId: 'c3a1b2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d', amount: 999 },
    { correlationId: 'c-91ab', causationId: '6b5c4d3e-2f1a-4b8c-9d0e-1f2a3b4c5d6e' },
  );
}
