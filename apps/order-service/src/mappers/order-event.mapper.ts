import { paiseToRupees } from '@app/common';
import type { OrderCreatedPayload, OrderPaymentRequestedPayload } from '@app/contracts';
import type { Order } from '../entities/order.entity.js';

// Converts orders into event payloads: money in rupees, only what other
// services need.

/** What the inventory service reserves and the payment service later charges. */
export function toOrderCreatedPayload(order: Order): OrderCreatedPayload {
  if (!order.items) {
    throw new Error(`Order ${order.id} has no items loaded`);
  }
  return {
    orderId: order.id,
    customerId: order.customerId,
    items: order.items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      unitPrice: paiseToRupees(item.unitPricePaise),
    })),
    totalAmount: paiseToRupees(order.totalPaise),
    currency: order.currency,
    paymentMethod: order.paymentMethod,
  };
}

/**
 * What the payment service charges once the stock is reserved, and what its
 * invoice shows: the lines (with the names the customer saw), the subtotal,
 * the discount and the coupon.
 */
export function toOrderPaymentRequestedPayload(order: Order): OrderPaymentRequestedPayload {
  if (!order.items) {
    throw new Error(`Order ${order.id} has no items loaded`);
  }
  return {
    orderId: order.id,
    customerId: order.customerId,
    amount: paiseToRupees(order.totalPaise),
    currency: order.currency,
    paymentMethod: order.paymentMethod,
    lines: order.items.map((item) => ({
      productId: item.productId,
      sku: item.sku,
      name: item.productName,
      quantity: item.quantity,
      unitPrice: paiseToRupees(item.unitPricePaise),
    })),
    subtotal: paiseToRupees(order.subtotalPaise),
    discount: paiseToRupees(order.discountPaise),
    couponCode: order.couponCode,
  };
}
