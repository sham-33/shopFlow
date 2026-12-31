import { CORRELATION_ID_HEADER, type ErrorResponseBody, getCorrelationId } from '@app/common';
import type { ShopFlowUrls } from '../config/mcp.config.js';
import { IDEMPOTENCY_KEY_HEADER, SHOPFLOW_TIMEOUT_MS } from '../constants.js';
import type {
  NewOrder,
  NewProduct,
  Order,
  OrderFilter,
  OrderSummary,
  Page,
  Payment,
  Product,
  ProductFilter,
  ShopFlowClient,
  Wallet,
} from './shopflow-client.js';
import { ShopFlowRefusedError, ShopFlowUnavailableError } from './shopflow-errors.js';

interface RequestOptions {
  query?: object;
  body?: unknown;
  headers?: Record<string, string>;
}

/** ShopFlow over HTTP. Passes the correlation ID on, so one search finds a tool call in every service's log. */
export class HttpShopFlowClient implements ShopFlowClient {
  constructor(
    private readonly urls: ShopFlowUrls,
    private readonly timeoutMs: number = SHOPFLOW_TIMEOUT_MS,
  ) {}

  public searchProducts(filter: ProductFilter): Promise<Page<Product>> {
    return this.send('GET', this.urls.inventory, ['products'], { query: filter });
  }

  public getProduct(productId: string): Promise<Product> {
    return this.send('GET', this.urls.inventory, ['products', productId]);
  }

  public createProduct(product: NewProduct): Promise<Product> {
    return this.send('POST', this.urls.inventory, ['products'], { body: product });
  }

  public restockProduct(productId: string, quantity: number): Promise<Product> {
    return this.send('POST', this.urls.inventory, ['products', productId, 'restock'], {
      body: { quantity },
    });
  }

  public placeOrder(order: NewOrder, idempotencyKey: string): Promise<Order> {
    return this.send('POST', this.urls.order, ['orders'], {
      body: order,
      headers: { [IDEMPOTENCY_KEY_HEADER]: idempotencyKey },
    });
  }

  public listOrders(filter: OrderFilter): Promise<Page<OrderSummary>> {
    return this.send('GET', this.urls.order, ['orders'], { query: filter });
  }

  public getOrder(orderId: string): Promise<Order> {
    return this.send('GET', this.urls.order, ['orders', orderId]);
  }

  public cancelOrder(orderId: string): Promise<Order> {
    return this.send('POST', this.urls.order, ['orders', orderId, 'cancel']);
  }

  public async findPayment(orderId: string): Promise<Payment | null> {
    const page = await this.send<Page<Payment>>('GET', this.urls.payment, ['payments'], {
      query: { orderId },
    });
    return page.items[0] ?? null;
  }

  public getWallet(customerId: string): Promise<Wallet> {
    return this.send('GET', this.urls.payment, ['wallets', customerId]);
  }

  public topUpWallet(customerId: string, amount: number): Promise<Wallet> {
    return this.send('POST', this.urls.payment, ['wallets', customerId, 'top-up'], {
      body: { amount },
    });
  }

  private async send<T>(
    method: 'GET' | 'POST',
    baseUrl: string,
    path: string[],
    { query = {}, body, headers = {} }: RequestOptions = {},
  ): Promise<T> {
    // Encoded, so an ID can never reach another path.
    const url = new URL(`${baseUrl}/api/v1/${path.map(encodeURIComponent).join('/')}`);
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined) {
        url.searchParams.set(name, String(value));
      }
    }
    const correlationId = getCorrelationId();
    const { status, ok, text } = await this.fetchText(url, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(correlationId === undefined ? {} : { [CORRELATION_ID_HEADER]: correlationId }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (status >= 500) {
      throw new ShopFlowUnavailableError(`${method} ${url.pathname} answered ${status}`);
    }
    if (!ok) {
      throw toRefusal(status, text);
    }
    return JSON.parse(text) as T;
  }

  /** The whole answer within the time limit, its body included. */
  private async fetchText(
    url: URL,
    init: RequestInit,
  ): Promise<{ status: number; ok: boolean; text: string }> {
    try {
      const response = await fetch(url, { ...init, signal: AbortSignal.timeout(this.timeoutMs) });
      return { status: response.status, ok: response.ok, text: await response.text() };
    } catch (error) {
      throw new ShopFlowUnavailableError(
        `${init.method} ${url.pathname} got no answer: ${reasonOf(error)}`,
        { cause: error },
      );
    }
  }
}

/** fetch() says only "fetch failed"; the reason, such as ECONNREFUSED, is in its cause. */
function reasonOf(error: unknown): string {
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  return isErrnoException(cause) ? cause.code : String(cause);
}

function isErrnoException(error: unknown): error is { code: string } {
  return error instanceof Error && 'code' in error && typeof error.code === 'string';
}

/** ShopFlow's own error body, or just the status if something else answered, such as a proxy. */
function toRefusal(status: number, text: string): ShopFlowRefusedError {
  const body = parseErrorBody(text);
  return new ShopFlowRefusedError({
    status,
    code: body?.code ?? `HTTP_${status}`,
    message: body?.message ?? `ShopFlow answered with status ${status}`,
    details: body?.details,
  });
}

function parseErrorBody(text: string): Partial<ErrorResponseBody> | null {
  try {
    return JSON.parse(text) as Partial<ErrorResponseBody> | null;
  } catch {
    return null;
  }
}
