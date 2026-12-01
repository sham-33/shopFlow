import { CancelReason, PaymentMethod } from '../../src/domain/enums.js';
import {
  toOrderCreatedPayload,
  toOrderPaymentRequestedPayload,
} from '../../src/mappers/order-event.mapper.js';
import {
  CUSTOMER_ID,
  MUG_ID,
  ORDER_ID,
  SHIRT_ID,
  anOrder,
  anOrderItem,
} from '../builders/order.builder.js';

describe('toOrderCreatedPayload', () => {
  it('describes the order with its money in rupees', () => {
    const order = anOrder({
      subtotalPaise: 119899,
      discountPaise: 11990,
      totalPaise: 107909,
      paymentMethod: PaymentMethod.UPI,
      items: [
        anOrderItem({
          productId: SHIRT_ID,
          quantity: 2,
          unitPricePaise: 49950,
        }),
        anOrderItem({ productId: MUG_ID, quantity: 1, unitPricePaise: 19999 }),
      ],
    });

    expect(toOrderCreatedPayload(order)).toEqual({
      orderId: ORDER_ID,
      customerId: CUSTOMER_ID,
      items: [
        { productId: SHIRT_ID, quantity: 2, unitPrice: 499.5 },
        { productId: MUG_ID, quantity: 1, unitPrice: 199.99 },
      ],
      totalAmount: 1079.09,
      currency: 'INR',
      paymentMethod: PaymentMethod.UPI,
    });
  });

  it('carries a free order (a 100% coupon) as 0 rupees', () => {
    const order = anOrder({ discountPaise: 99900, totalPaise: 0 });

    expect(toOrderCreatedPayload(order).totalAmount).toBe(0);
  });

  it('leaves out what other services do not need: SKU, names, coupon and history', () => {
    const order = anOrder({
      couponCode: 'DIWALI10',
      cancelReason: CancelReason.CUSTOMER_REQUEST,
    });

    const payload = toOrderCreatedPayload(order);

    expect(Object.keys(payload).sort()).toEqual([
      'currency',
      'customerId',
      'items',
      'orderId',
      'paymentMethod',
      'totalAmount',
    ]);
    expect(Object.keys(payload.items[0] ?? {}).sort()).toEqual([
      'productId',
      'quantity',
      'unitPrice',
    ]);
  });

  it('refuses an order loaded without its items, instead of announcing an empty order', () => {
    const order = anOrder({ items: undefined });

    expect(() => toOrderCreatedPayload(order)).toThrow(`Order ${ORDER_ID} has no items loaded`);
  });
});

describe('toOrderPaymentRequestedPayload', () => {
  it('asks for the total after the discount, in rupees, by the method the customer chose', () => {
    const order = anOrder({
      subtotalPaise: 119899,
      discountPaise: 11990,
      totalPaise: 107909,
      paymentMethod: PaymentMethod.CARD,
    });

    expect(toOrderPaymentRequestedPayload(order)).toMatchObject({
      orderId: ORDER_ID,
      customerId: CUSTOMER_ID,
      amount: 1079.09,
      currency: 'INR',
      paymentMethod: PaymentMethod.CARD,
    });
  });

  it('carries what the invoice shows: the lines with names, the subtotal, the discount and the coupon', () => {
    const order = anOrder({
      subtotalPaise: 119899,
      discountPaise: 11990,
      totalPaise: 107909,
      couponCode: 'SAVE10',
      items: [
        anOrderItem({
          productId: SHIRT_ID,
          sku: 'TSHIRT-RED-M',
          productName: 'Red T-shirt (M)',
          quantity: 2,
          unitPricePaise: 49950,
        }),
        anOrderItem({
          productId: MUG_ID,
          sku: 'MUG-BLUE',
          productName: 'Blue Mug',
          quantity: 1,
          unitPricePaise: 19999,
        }),
      ],
    });

    expect(toOrderPaymentRequestedPayload(order)).toMatchObject({
      lines: [
        {
          productId: SHIRT_ID,
          sku: 'TSHIRT-RED-M',
          name: 'Red T-shirt (M)',
          quantity: 2,
          unitPrice: 499.5,
        },
        { productId: MUG_ID, sku: 'MUG-BLUE', name: 'Blue Mug', quantity: 1, unitPrice: 199.99 },
      ],
      subtotal: 1198.99,
      discount: 119.9,
      couponCode: 'SAVE10',
    });
  });

  it('asks for 0 rupees for a free order', () => {
    const order = anOrder({ discountPaise: 99900, totalPaise: 0 });

    expect(toOrderPaymentRequestedPayload(order).amount).toBe(0);
  });

  it('refuses an order loaded without its items, instead of asking for an invoice without lines', () => {
    const order = anOrder({ items: undefined });

    expect(() => toOrderPaymentRequestedPayload(order)).toThrow(
      `Order ${ORDER_ID} has no items loaded`,
    );
  });
});
