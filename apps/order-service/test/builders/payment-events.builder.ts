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
