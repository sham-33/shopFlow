import { randomUUID } from 'node:crypto';

export interface ServiceUrls {
  order: string;
  inventory: string;
  payment: string;
}

export interface Order {
  id: string;
  status: string;
  cancelReason: string | null;
  history: { to: string }[];
}

export interface StockLevel {
  available: number;
  reserved: number;
}

export interface Payment {
  id: string;
  status: string;
  amount: number;
}

export interface NewOrder {
  customerId: string;
  productId: string;
  quantity: number;
  paymentMethod: 'WALLET' | 'CARD' | 'UPI';
  /** Sent as X-Correlation-Id, so the whole journey can be found in the logs. */
  correlationId: string;
}

interface Response<T> {
  status: number;
  body: T;
}

/** Longest to wait for a new product to reach the order service's catalog. */
const CATALOG_SYNC_TIMEOUT_MS = 30_000;

/** The three services' public HTTP APIs, and nothing else. */
export class ShopFlowApi {
  constructor(private readonly urls: ServiceUrls) {}

  /** A new product with a SKU no other run uses. Returns its ID. */
  public async createProduct(name: string, price: number, initialQuantity: number) {
    const sku = `E2E-${name}-${randomUUID().slice(0, 8)}`.toUpperCase();
    const { body } = await this.send<{ id: string }>(
      201,
      'POST',
      `${this.urls.inventory}/api/v1/products`,
      { sku, name, price, initialQuantity },
    );
    return body.id;
  }

  public async topUp(customerId: string, amount: number): Promise<void> {
    await this.send(200, 'POST', `${this.urls.payment}/api/v1/wallets/${customerId}/top-up`, {
      amount,
    });
  }

  /**
   * Places the order. A product created a moment ago reaches the order
   * service through ProductUpdated, so until then the order is refused with
   * UNKNOWN_PRODUCTS and is sent again.
   */
  public async placeOrder(order: NewOrder): Promise<Order> {
    const headers = {
      'Idempotency-Key': randomUUID(),
      'X-Correlation-Id': order.correlationId,
    };
    const body = {
      customerId: order.customerId,
      paymentMethod: order.paymentMethod,
      items: [{ productId: order.productId, quantity: order.quantity }],
    };
    const response = await vi.waitFor(
      async () => {
        const answer = await this.request<Order & { code?: string }>(
          'POST',
          `${this.urls.order}/api/v1/orders`,
          body,
          headers,
        );
        if (answer.body.code === 'UNKNOWN_PRODUCTS') {
          throw new Error('The product has not reached the order service yet');
        }
        return answer;
      },
      { timeout: CATALOG_SYNC_TIMEOUT_MS, interval: 250 },
    );
    return expectStatus(201, 'POST /api/v1/orders', response).body;
  }

  public async order(id: string): Promise<Order> {
    return (await this.send<Order>(200, 'GET', `${this.urls.order}/api/v1/orders/${id}`)).body;
  }

  public async cancelOrder(id: string, correlationId: string): Promise<number> {
    const url = `${this.urls.order}/api/v1/orders/${id}/cancel`;
    const { status } = await this.request('POST', url, undefined, {
      'X-Correlation-Id': correlationId,
    });
    return status;
  }

  public async stock(productId: string): Promise<StockLevel> {
    const url = `${this.urls.inventory}/api/v1/products/${productId}`;
    return (await this.send<{ stock: StockLevel }>(200, 'GET', url)).body.stock;
  }

  /** The wallet balance in rupees, or undefined if the customer has no wallet. */
  public async balance(customerId: string): Promise<number | undefined> {
    const url = `${this.urls.payment}/api/v1/wallets/${customerId}`;
    return (await this.request<{ balance?: number }>('GET', url)).body.balance;
  }

  public async payments(orderId: string): Promise<Payment[]> {
    const url = `${this.urls.payment}/api/v1/payments?orderId=${orderId}`;
    return (await this.send<{ items: Payment[] }>(200, 'GET', url)).body.items;
  }

  /** The invoice download: its status, content type and bytes. */
  public async invoice(paymentId: string) {
    const response = await fetch(`${this.urls.payment}/api/v1/payments/${paymentId}/invoice`);
    return {
      status: response.status,
      contentType: response.headers.get('content-type'),
      content: Buffer.from(await response.arrayBuffer()),
    };
  }

  private async send<T>(
    expected: number,
    method: string,
    url: string,
    body?: unknown,
  ): Promise<Response<T>> {
    return expectStatus(expected, `${method} ${url}`, await this.request<T>(method, url, body));
  }

  private async request<T>(
    method: string,
    url: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Response<T>> {
    const response = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: (text ? JSON.parse(text) : null) as T,
    };
  }
}

function expectStatus<T>(expected: number, call: string, response: Response<T>): Response<T> {
  if (response.status !== expected) {
    throw new Error(
      `${call} answered ${response.status}, not ${expected}: ${JSON.stringify(response.body)}`,
    );
  }
  return response;
}
