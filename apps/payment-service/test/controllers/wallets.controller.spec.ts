import { CommonModule, type ErrorResponseBody, setupApp } from '@app/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { Mocked } from 'vitest';
import { API_DOCS } from '../../src/constants.js';
import { WalletsController } from '../../src/controllers/wallets.controller.js';
import { WalletBalanceLimitExceededException } from '../../src/exceptions/wallet-balance-limit-exceeded.exception.js';
import { WalletNotFoundException } from '../../src/exceptions/wallet-not-found.exception.js';
import { WalletsService } from '../../src/services/wallets.service.js';
import { CUSTOMER_ID, aWallet } from '../builders/payment.builder.js';

type WalletsServiceMock = Mocked<Pick<WalletsService, 'getByCustomerId' | 'topUp'>>;

const BASE = '/api/v1/wallets';

/** What the API returns for aWallet(). */
const WALLET_RESPONSE = {
  customerId: CUSTOMER_ID,
  balance: 1500,
  currency: 'INR',
  createdAt: '2026-11-29T10:00:00.000Z',
  updatedAt: '2026-11-29T10:00:00.000Z',
};

// The controller runs behind the real HTTP stack; only the service is mocked.
describe('WalletsController', () => {
  let app: INestApplication<App>;
  const service: WalletsServiceMock = {
    getByCustomerId: vi.fn<WalletsService['getByCustomerId']>(),
    topUp: vi.fn<WalletsService['topUp']>(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CommonModule.forRoot({ serviceName: 'payment-service' })],
      controllers: [WalletsController],
      providers: [{ provide: WalletsService, useValue: service }],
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
  const topUp = (body: unknown, customerId = CUSTOMER_ID) =>
    http()
      .post(`${BASE}/${customerId}/top-up`)
      .send(body as object);

  describe('POST /api/v1/wallets/:customerId/top-up', () => {
    it('adds the amount, converting rupees to paise, and returns 200 with the wallet', async () => {
      service.topUp.mockResolvedValue(aWallet());

      await topUp({ amount: 500.25 }).expect(200, WALLET_RESPONSE);

      expect(service.topUp).toHaveBeenCalledWith(CUSTOMER_ID, 50025);
    });

    it.each([0.01, 100_000])(
      'accepts a top-up of %s rupees, the smallest and largest',
      async (amount) => {
        service.topUp.mockResolvedValue(aWallet());

        await topUp({ amount }).expect(200);
      },
    );

    it.each([
      ['0', { amount: 0 }],
      ['a negative amount', { amount: -10 }],
      ['3 decimals', { amount: 10.005 }],
      ['more than ₹1,00,000', { amount: 100_000.01 }],
      ['a string', { amount: '500' }],
      ['no amount', {}],
      ['an unknown field', { amount: 500, currency: 'INR' }],
    ])('returns 400 VALIDATION_FAILED for %s', async (_case, body) => {
      const res = await topUp(body).expect(400);

      expect((res.body as ErrorResponseBody).code).toBe('VALIDATION_FAILED');
      expect(service.topUp).not.toHaveBeenCalled();
    });

    it('returns 400 INVALID_ID for a customer ID that is not a UUID', async () => {
      const res = await topUp({ amount: 500 }, 'cus_42').expect(400);

      expect((res.body as ErrorResponseBody).code).toBe('INVALID_ID');
    });

    it('returns 422 WALLET_BALANCE_LIMIT_EXCEEDED with the limit when the balance would go too high', async () => {
      service.topUp.mockRejectedValue(
        new WalletBalanceLimitExceededException(CUSTOMER_ID, 100_000_000),
      );

      const res = await topUp({ amount: 500 }).expect(422);

      expect(res.body).toMatchObject({
        code: 'WALLET_BALANCE_LIMIT_EXCEEDED',
        details: { customerId: CUSTOMER_ID, maxBalance: 1_000_000 },
      });
    });
  });

  describe('GET /api/v1/wallets/:customerId', () => {
    it('returns the wallet', async () => {
      service.getByCustomerId.mockResolvedValue(aWallet());

      await http().get(`${BASE}/${CUSTOMER_ID}`).expect(200, WALLET_RESPONSE);

      expect(service.getByCustomerId).toHaveBeenCalledWith(CUSTOMER_ID);
    });

    it('returns 400 INVALID_ID for a customer ID that is not a UUID', async () => {
      const res = await http().get(`${BASE}/cus_42`).expect(400);

      expect((res.body as ErrorResponseBody).code).toBe('INVALID_ID');
    });

    it('returns 404 WALLET_NOT_FOUND when the customer has no wallet', async () => {
      service.getByCustomerId.mockRejectedValue(new WalletNotFoundException(CUSTOMER_ID));

      const res = await http().get(`${BASE}/${CUSTOMER_ID}`).expect(404);

      expect(res.body).toMatchObject({
        code: 'WALLET_NOT_FOUND',
        details: { customerId: CUSTOMER_ID },
      });
    });
  });
});
