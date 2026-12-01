import type { Mocked } from 'vitest';
import { PaymentNotFoundException } from '../../src/exceptions/payment-not-found.exception.js';
import type { PaymentRepository } from '../../src/repository/payment.repository.js';
import { PaymentsService } from '../../src/services/payments.service.js';
import { ORDER_ID, PAYMENT_ID, aPayment } from '../builders/payment.builder.js';

describe('PaymentsService', () => {
  let payments: Mocked<PaymentRepository>;
  let service: PaymentsService;

  beforeEach(() => {
    payments = {
      findById: vi.fn<PaymentRepository['findById']>(),
      list: vi.fn<PaymentRepository['list']>(),
      findByOrderId: vi.fn<PaymentRepository['findByOrderId']>(),
      insert: vi.fn<PaymentRepository['insert']>(),
      markRefunded: vi.fn<PaymentRepository['markRefunded']>(),
      setInvoicePath: vi.fn<PaymentRepository['setInvoicePath']>(),
      findPaidWithoutInvoice: vi.fn<PaymentRepository['findPaidWithoutInvoice']>(),
    };
    service = new PaymentsService(payments);
  });

  describe('getById', () => {
    it('returns the payment', async () => {
      const payment = aPayment();
      payments.findById.mockResolvedValue(payment);

      await expect(service.getById(PAYMENT_ID)).resolves.toBe(payment);
    });

    it('throws PAYMENT_NOT_FOUND, naming the ID, when it does not exist', async () => {
      payments.findById.mockResolvedValue(null);

      const found = service.getById(PAYMENT_ID);

      await expect(found).rejects.toBeInstanceOf(PaymentNotFoundException);
      await expect(found).rejects.toMatchObject({
        code: 'PAYMENT_NOT_FOUND',
        kind: 'not_found',
        details: { paymentId: PAYMENT_ID },
      });
    });
  });

  describe('list', () => {
    it('passes the filter and page on and counts the pages', async () => {
      payments.list.mockResolvedValue({ items: [aPayment()], totalItems: 41 });

      const page = await service.list({ orderId: ORDER_ID }, { page: 2, limit: 20 });

      expect(payments.list).toHaveBeenCalledWith({ orderId: ORDER_ID }, { page: 2, limit: 20 });
      expect(page.meta).toEqual({ page: 2, limit: 20, totalItems: 41, totalPages: 3 });
    });

    it('returns an empty page for an order that has no payment yet', async () => {
      payments.list.mockResolvedValue({ items: [], totalItems: 0 });

      const page = await service.list({ orderId: ORDER_ID }, { page: 1, limit: 20 });

      expect(page).toEqual({
        items: [],
        meta: { page: 1, limit: 20, totalItems: 0, totalPages: 0 },
      });
    });
  });
});
