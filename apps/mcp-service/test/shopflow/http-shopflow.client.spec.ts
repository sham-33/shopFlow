import { runWithCorrelationId } from '@app/common';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { OrderStatus, PaymentMethod } from '../../src/domain/enums.js';
import { HttpShopFlowClient } from '../../src/shopflow/http-shopflow.client.js';
import type { ShopFlowClient } from '../../src/shopflow/shopflow-client.js';
import {
  ShopFlowRefusedError,
  ShopFlowUnavailableError,
} from '../../src/shopflow/shopflow-errors.js';
import {
  aPageOf,
  aPayment,
  aProduct,
  CUSTOMER_ID,
  ORDER_ID,
  PRODUCT_ID,
} from '../builders/shopflow.builder.js';

const NEW_ORDER = {
  customerId: CUSTOMER_ID,
  paymentMethod: PaymentMethod.UPI,
  items: [{ productId: PRODUCT_ID, quantity: 2 }],
};
const NEW_PRODUCT = { sku: 'KETTLE-BLUE', name: 'Blue kettle', price: 1499.5 };

interface ReceivedRequest {
  request: string;
  body: unknown;
  headers: IncomingHttpHeaders;
}

// A real HTTP server plays all three services: each has its own base path, so
// the tests see which service a call went to.
describe('HttpShopFlowClient', () => {
  let server: Server;
  let baseUrl: string;
  let client: HttpShopFlowClient;
  let received: ReceivedRequest[];
  /** What the server answers. Null: nothing at all. */
  let answer: { status: number; body: string } | null;

  const answerWith = (status: number, body: unknown): void => {
    answer = { status, body: JSON.stringify(body) };
  };

  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const text = Buffer.concat(chunks).toString();
        received.push({
          request: `${req.method} ${req.url}`,
          body: text ? (JSON.parse(text) as unknown) : undefined,
          headers: req.headers,
        });
        if (answer) {
          res.writeHead(answer.status).end(answer.body);
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
  });

  beforeEach(() => {
    received = [];
    answerWith(200, {});
    client = clientWithTimeout(5000);
  });

  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  const clientWithTimeout = (timeoutMs: number) =>
    new HttpShopFlowClient(
      { order: `${baseUrl}/order`, inventory: `${baseUrl}/inventory`, payment: `${baseUrl}/pay` },
      timeoutMs,
    );

  it.each<[string, (shopflow: ShopFlowClient) => Promise<unknown>, string, unknown]>([
    [
      'searchProducts',
      (shopflow) => shopflow.searchProducts({ search: 'blue & red', page: 2, limit: 5 }),
      'GET /inventory/api/v1/products?search=blue+%26+red&page=2&limit=5',
      undefined,
    ],
    [
      'getProduct',
      (shopflow) => shopflow.getProduct(PRODUCT_ID),
      `GET /inventory/api/v1/products/${PRODUCT_ID}`,
      undefined,
    ],
    [
      'createProduct',
      (shopflow) => shopflow.createProduct(NEW_PRODUCT),
      'POST /inventory/api/v1/products',
      NEW_PRODUCT,
    ],
    [
      'restockProduct',
      (shopflow) => shopflow.restockProduct(PRODUCT_ID, 5),
      `POST /inventory/api/v1/products/${PRODUCT_ID}/restock`,
      { quantity: 5 },
    ],
    [
      'placeOrder',
      (shopflow) => shopflow.placeOrder(NEW_ORDER, 'key-1'),
      'POST /order/api/v1/orders',
      NEW_ORDER,
    ],
    [
      'listOrders',
      (shopflow) => shopflow.listOrders({ customerId: CUSTOMER_ID, status: OrderStatus.CONFIRMED }),
      `GET /order/api/v1/orders?customerId=${CUSTOMER_ID}&status=CONFIRMED`,
      undefined,
    ],
    [
      'getOrder',
      (shopflow) => shopflow.getOrder(ORDER_ID),
      `GET /order/api/v1/orders/${ORDER_ID}`,
      undefined,
    ],
    [
      'cancelOrder',
      (shopflow) => shopflow.cancelOrder(ORDER_ID),
      `POST /order/api/v1/orders/${ORDER_ID}/cancel`,
      undefined,
    ],
    [
      'getWallet',
      (shopflow) => shopflow.getWallet(CUSTOMER_ID),
      `GET /pay/api/v1/wallets/${CUSTOMER_ID}`,
      undefined,
    ],
    [
      'topUpWallet',
      (shopflow) => shopflow.topUpWallet(CUSTOMER_ID, 499.5),
      `POST /pay/api/v1/wallets/${CUSTOMER_ID}/top-up`,
      { amount: 499.5 },
    ],
  ])('%s calls the right endpoint', async (_name, call, request, body) => {
    await call(client);

    expect(received).toMatchObject([{ request, body }]);
  });

  it('returns what ShopFlow answers', async () => {
    answerWith(200, aProduct());

    expect(await client.getProduct(PRODUCT_ID)).toEqual(aProduct());
  });

  it('finds the payment of an order, or null when there is none', async () => {
    answerWith(200, aPageOf(aPayment()));
    expect(await client.findPayment(ORDER_ID)).toEqual(aPayment());

    answerWith(200, aPageOf());
    expect(await client.findPayment(ORDER_ID)).toBeNull();

    expect(received[0]?.request).toBe(`GET /pay/api/v1/payments?orderId=${ORDER_ID}`);
  });

  it('sends the idempotency key with an order', async () => {
    await client.placeOrder(NEW_ORDER, 'key-1');

    expect(received[0]?.headers['idempotency-key']).toBe('key-1');
  });

  it('passes the correlation ID on, and sends none when there is none', async () => {
    await runWithCorrelationId('c-91ab', () => client.getOrder(ORDER_ID));
    await client.getOrder(ORDER_ID);

    expect(received.map(({ headers }) => headers['x-correlation-id'])).toEqual([
      'c-91ab',
      undefined,
    ]);
  });

  it('encodes an ID, so it cannot reach another path', async () => {
    await client.getOrder('../wallets/1?x=');

    expect(received[0]?.request).toBe('GET /order/api/v1/orders/..%2Fwallets%2F1%3Fx%3D');
  });

  it('passes on a refusal with its code, message and details', async () => {
    answerWith(404, {
      statusCode: 404,
      code: 'ORDER_NOT_FOUND',
      message: 'Order not found',
      details: { orderId: ORDER_ID },
    });

    const error: unknown = await client.getOrder(ORDER_ID).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ShopFlowRefusedError);
    expect(error).toMatchObject({
      status: 404,
      code: 'ORDER_NOT_FOUND',
      message: 'Order not found',
      details: { orderId: ORDER_ID },
    });
  });

  it.each(['<html>Not found</html>', 'null', ''])(
    'reports a refusal that is not ShopFlow’s own (%j) by its status',
    async (body) => {
      answer = { status: 403, body };

      await expect(client.getOrder(ORDER_ID)).rejects.toMatchObject({
        code: 'HTTP_403',
        message: 'ShopFlow answered with status 403',
      });
    },
  );

  it.each([500, 503])('calls ShopFlow unavailable when it answers %i', async (status) => {
    answerWith(status, { code: 'INTERNAL_ERROR' });

    await expect(client.getOrder(ORDER_ID)).rejects.toThrow(
      new ShopFlowUnavailableError(`GET /order/api/v1/orders/${ORDER_ID} answered ${status}`),
    );
  });

  it('calls ShopFlow unavailable when it takes too long', async () => {
    answer = null;

    const attempt = clientWithTimeout(50).getOrder(ORDER_ID);

    await expect(attempt).rejects.toThrow(ShopFlowUnavailableError);
    await expect(attempt).rejects.toThrow(/got no answer: .*timeout/i);
  });

  it('calls ShopFlow unavailable when nothing listens there, and says why', async () => {
    // A port that was free a moment ago: its server is closed again.
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, resolve));
    const nobody = `http://localhost:${(closed.address() as AddressInfo).port}`;
    await new Promise((resolve) => closed.close(resolve));
    const offline = new HttpShopFlowClient({ order: nobody, inventory: nobody, payment: nobody });

    const attempt = offline.getWallet(CUSTOMER_ID);

    await expect(attempt).rejects.toThrow(ShopFlowUnavailableError);
    await expect(attempt).rejects.toThrow('ECONNREFUSED');
  });
});
