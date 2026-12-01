import { PaymentMethod, PaymentStatus } from '../../src/domain/enums.js';
import { toPaymentResponse } from '../../src/mappers/payment.mapper.js';
import { CUSTOMER_ID, ORDER_ID, PAYMENT_ID, aPayment } from '../builders/payment.builder.js';

describe('toPaymentResponse', () => {
  it('gives the amount in rupees and the times as ISO strings', () => {
    expect(toPaymentResponse(aPayment())).toEqual({
      id: PAYMENT_ID,
      orderId: ORDER_ID,
      customerId: CUSTOMER_ID,
      amount: 1079.09,
      currency: 'INR',
      method: PaymentMethod.WALLET,
      status: PaymentStatus.COMPLETED,
      failureReason: null,
      hasInvoice: false,
      createdAt: '2026-11-29T10:00:00.000Z',
      updatedAt: '2026-11-29T10:00:00.000Z',
    });
  });

  it('shows why a failed payment failed', () => {
    const failed = aPayment({
      status: PaymentStatus.FAILED,
      failureReason: 'INSUFFICIENT_BALANCE',
    });

    expect(toPaymentResponse(failed)).toMatchObject({
      status: PaymentStatus.FAILED,
      failureReason: 'INSUFFICIENT_BALANCE',
    });
  });

  it('says the invoice can be downloaded, without saying where the file is stored', () => {
    const response = toPaymentResponse(aPayment({ invoicePath: 'c3a1.pdf' }));

    expect(response.hasInvoice).toBe(true);
    expect(response).not.toHaveProperty('invoicePath');
  });
});
