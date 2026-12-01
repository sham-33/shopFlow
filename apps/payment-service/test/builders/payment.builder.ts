import {
  CancelReason,
  createEvent,
  type EventEnvelope,
  EventType,
  type OrderPaymentRequestedPayload,
} from '@app/contracts';
import { PaymentMethod, PaymentStatus } from '../../src/domain/enums.js';
import { Payment } from '../../src/entities/payment.entity.js';
import { Wallet } from '../../src/entities/wallet.entity.js';

export const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
export const ORDER_ID = '0b5a1f9e-3c2d-4e8f-9a7b-6c5d4e3f2a1b';
export const PAYMENT_ID = 'c3a1b2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

const AT = new Date('2026-11-29T10:00:00.000Z');

/** A wallet with ₹1,500 by default. */
export function aWallet(overrides: Partial<Wallet> = {}): Wallet {
  return Object.assign(new Wallet(), {
    customerId: CUSTOMER_ID,
    balancePaise: 150000,
    version: 1,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  });
}

/** A completed ₹1,079.09 wallet payment by default. */
export function aPayment(overrides: Partial<Payment> = {}): Payment {
  return Object.assign(new Payment(), {
    id: PAYMENT_ID,
    orderId: ORDER_ID,
    customerId: CUSTOMER_ID,
    amountPaise: 107909,
    currency: 'INR',
    method: PaymentMethod.WALLET,
    status: PaymentStatus.COMPLETED,
    failureReason: null,
    invoiceDetails: null,
    invoicePath: null,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  });
}

/** An OrderPaymentRequested, as the order service writes it: ₹1,079.09 by WALLET by default. */
export function aPaymentRequest(
  overrides: Partial<OrderPaymentRequestedPayload> = {},
): EventEnvelope<EventType.ORDER_PAYMENT_REQUESTED> {
  return createEvent(
    EventType.ORDER_PAYMENT_REQUESTED,
    {
      orderId: ORDER_ID,
      customerId: CUSTOMER_ID,
      amount: 1079.09,
      currency: 'INR',
      paymentMethod: PaymentMethod.WALLET,
      ...overrides,
    },
    { correlationId: 'c-91ab', causationId: '9e0f1a2b-3c4d-4e5f-8a6b-7c8d9e0f1a2b' },
  );
}

/** ORDER_ID was cancelled, by the customer by default. */
export function anOrderCancelled(
  reason = CancelReason.CUSTOMER_REQUEST,
): EventEnvelope<EventType.ORDER_CANCELLED> {
  return createEvent(
    EventType.ORDER_CANCELLED,
    { orderId: ORDER_ID, reason },
    { correlationId: 'c-91ab', causationId: null },
  );
}
