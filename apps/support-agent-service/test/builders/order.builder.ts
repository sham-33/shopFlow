import { OrderStatus, PaymentMethod } from '../../src/domain/enums.js';
import type { OrderDetails, OrderLine } from '../../src/shopflow/shopflow-client.js';
import { CUSTOMER_ID } from './run.builder.js';

export const ORDER_ID = '0b5a1f9e-3c2d-4e8f-9a7b-6c5d4e3f2a1b';

export function anOrderLine(overrides: Partial<OrderLine> = {}): OrderLine {
  return {
    productId: '33444446-505d-4aaf-b42a-5cbc575a9783',
    sku: 'KETTLE-BLUE',
    name: 'Blue Kettle',
    quantity: 2,
    unitPrice: 1249.5,
    lineTotal: 2499,
    ...overrides,
  };
}

/** A paid order of CUSTOMER_ID: 2 blue kettles for ₹2,499. */
export function anOrder(overrides: Partial<OrderDetails> = {}): OrderDetails {
  return {
    id: ORDER_ID,
    customerId: CUSTOMER_ID,
    status: OrderStatus.CONFIRMED,
    subtotal: 2499,
    discount: 0,
    total: 2499,
    currency: 'INR',
    paymentMethod: PaymentMethod.WALLET,
    couponCode: null,
    cancelReason: null,
    createdAt: '2026-12-01T10:15:00.000Z',
    updatedAt: '2026-12-01T10:15:04.000Z',
    items: [anOrderLine()],
    ...overrides,
  };
}

/** A valid order ID for each number. */
export function orderId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}
