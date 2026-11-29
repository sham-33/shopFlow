import { CommonModule, type ErrorResponseBody, setupApp, toPage } from '@app/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { Mocked } from 'vitest';
import { API_DOCS } from '../../src/constants.js';
import { PaymentsController } from '../../src/controllers/payments.controller.js';
import { PaymentStatus } from '../../src/domain/enums.js';
import { PaymentNotFoundException } from '../../src/exceptions/payment-not-found.exception.js';
import { PaymentsService } from '../../src/services/payments.service.js';
import { CUSTOMER_ID, ORDER_ID, PAYMENT_ID, aPayment } from '../builders/payment.builder.js';

type PaymentsServiceMock = Mocked<Pick<PaymentsService, 'getById' | 'list'>>;

const BASE = '/api/v1/payments';

/** What the API returns for aPayment(). */
const PAYMENT_RESPONSE = {
  id: PAYMENT_ID,
  orderId: ORDER_ID,
  customerId: CUSTOMER_ID,
  amount: 1079.09,
  currency: 'INR',
  method: 'WALLET',
  status: 'COMPLETED',
  failureReason: null,
  createdAt: '2026-11-29T10:00:00.000Z',
  updatedAt: '2026-11-29T10:00:00.000Z',
};

// The controller runs behind the real HTTP stack; only the service is mocked.
describe('PaymentsController', () => {
  let app: INestApplication<App>;
  const service: PaymentsServiceMock = {
    getById: vi.fn<PaymentsService['getById']>(),
    list: vi.fn<PaymentsService['list']>(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CommonModule.forRoot({ serviceName: 'payment-service' })],
      controllers: [PaymentsController],
      providers: [{ provide: PaymentsService, useValue: service }],
    }).compile();

    app = moduleRef.createNestApplication({ bufferLogs: true });
    setupApp(app, API_DOCS);
    await app.init();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  describe('GET /api/v1/payments/:id', () => {
    it('returns the payment', async () => {
      service.getById.mockResolvedValue(aPayment());

      await http().get(`${BASE}/${PAYMENT_ID}`).expect(200, PAYMENT_RESPONSE);

      expect(service.getById).toHaveBeenCalledWith(PAYMENT_ID);
    });

    it('returns 400 INVALID_ID for an ID that is not a UUID', async () => {
      const res = await http().get(`${BASE}/pay_1`).expect(400);

      expect((res.body as ErrorResponseBody).code).toBe('INVALID_ID');
    });

    it('returns 404 PAYMENT_NOT_FOUND when it does not exist', async () => {
      service.getById.mockRejectedValue(new PaymentNotFoundException(PAYMENT_ID));

      const res = await http().get(`${BASE}/${PAYMENT_ID}`).expect(404);

      expect(res.body).toMatchObject({
        code: 'PAYMENT_NOT_FOUND',
        details: { paymentId: PAYMENT_ID },
      });
    });
  });

  describe('GET /api/v1/payments', () => {
    it("finds an order's payment, passing the filter and page on", async () => {
      const failed = aPayment({ status: PaymentStatus.FAILED, failureReason: 'LIMIT_EXCEEDED' });
      service.list.mockResolvedValue(toPage([failed], 1, { page: 1, limit: 20 }));

      const res = await http().get(BASE).query({ orderId: ORDER_ID }).expect(200);

      expect(service.list).toHaveBeenCalledWith({ orderId: ORDER_ID }, { page: 1, limit: 20 });
      expect(res.body).toEqual({
        items: [{ ...PAYMENT_RESPONSE, status: 'FAILED', failureReason: 'LIMIT_EXCEEDED' }],
        meta: { page: 1, limit: 20, totalItems: 1, totalPages: 1 },
      });
    });

    it('lists every payment, 20 per page, when no order is given', async () => {
      service.list.mockResolvedValue(toPage([], 0, { page: 1, limit: 20 }));

      await http().get(BASE).expect(200);

      expect(service.list).toHaveBeenCalledWith({ orderId: undefined }, { page: 1, limit: 20 });
    });

    it.each([
      ['an orderId that is not a UUID', { orderId: 'ord_1' }],
      ['more than 100 per page', { limit: 101 }],
      ['an unknown filter', { status: 'COMPLETED' }],
    ])('returns 400 VALIDATION_FAILED for %s', async (_case, query) => {
      const res = await http().get(BASE).query(query).expect(400);

      expect((res.body as ErrorResponseBody).code).toBe('VALIDATION_FAILED');
      expect(service.list).not.toHaveBeenCalled();
    });
  });
});
