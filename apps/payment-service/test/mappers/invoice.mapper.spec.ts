import { PaymentMethod } from '../../src/domain/enums.js';
import { toInvoiceData, toInvoiceDetails } from '../../src/mappers/invoice.mapper.js';
import {
  CUSTOMER_ID,
  ORDER_ID,
  PAYMENT_ID,
  aPayment,
  aPaymentRequest,
} from '../builders/payment.builder.js';

const PRODUCT_ID = '33444446-505d-4aaf-b42a-5cbc575a9783';
const line = { productId: PRODUCT_ID, sku: 'TEE-1', name: 'Tee', quantity: 2, unitPrice: 499.5 };

describe('toInvoiceDetails', () => {
  it('keeps the lines, subtotal, discount and coupon of the request, in paise', () => {
    const { payload } = aPaymentRequest({
      lines: [line],
      subtotal: 999,
      discount: 99.9,
      couponCode: 'SAVE10',
    });

    expect(toInvoiceDetails(payload)).toEqual({
      lines: [
        { productId: PRODUCT_ID, sku: 'TEE-1', name: 'Tee', quantity: 2, unitPricePaise: 49950 },
      ],
      subtotalPaise: 99900,
      discountPaise: 9990,
      couponCode: 'SAVE10',
    });
  });

  it('has no coupon when the request has none', () => {
    const { payload } = aPaymentRequest({ lines: [line], subtotal: 999, discount: 0 });

    expect(toInvoiceDetails(payload)?.couponCode).toBeNull();
  });

  it('is null for a request without invoice details, from an older order service', () => {
    expect(toInvoiceDetails(aPaymentRequest().payload)).toBeNull();
  });

  it.each([
    ['no lines', { subtotal: 999, discount: 0 }],
    ['no subtotal', { lines: [line], discount: 0 }],
    ['no discount', { lines: [line], subtotal: 999 }],
  ])('is null for a request with %s, rather than a half invoice', (_case, details) => {
    expect(toInvoiceDetails(aPaymentRequest(details).payload)).toBeNull();
  });
});

describe('toInvoiceData', () => {
  it('describes the payment for the invoice worker, with its time as ISO text', () => {
    const payment = aPayment({
      method: PaymentMethod.UPI,
      amountPaise: 89910,
      invoiceDetails: {
        lines: [
          { productId: PRODUCT_ID, sku: 'TEE-1', name: 'Tee', quantity: 2, unitPricePaise: 49950 },
        ],
        subtotalPaise: 99900,
        discountPaise: 9990,
        couponCode: 'SAVE10',
      },
    });

    expect(toInvoiceData(payment)).toEqual({
      paymentId: PAYMENT_ID,
      orderId: ORDER_ID,
      customerId: CUSTOMER_ID,
      method: 'UPI',
      currency: 'INR',
      paidAt: '2026-11-29T10:00:00.000Z',
      lines: [{ sku: 'TEE-1', name: 'Tee', quantity: 2, unitPricePaise: 49950 }],
      subtotalPaise: 99900,
      discountPaise: 9990,
      couponCode: 'SAVE10',
      totalPaise: 89910,
    });
  });

  it('shows the total only for a payment without details', () => {
    expect(toInvoiceData(aPayment({ invoiceDetails: null }))).toMatchObject({
      lines: [],
      subtotalPaise: null,
      discountPaise: null,
      couponCode: null,
    });
  });
});
