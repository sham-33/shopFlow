import { randomUUID } from 'node:crypto';
import { AccessTokens } from '../apps/mcp-service/src/auth/access-tokens.js';
import { TestMcpClient } from '../apps/mcp-service/test/helpers/mcp-client.js';
import { ServiceProcess } from './helpers/service-process.js';
import { ShopFlowStack } from './helpers/shopflow-stack.js';

const TOKEN_CONFIG = {
  tokenSecret: `e2e-${randomUUID()}`,
  serverUrl: new URL('http://localhost:3005/api/mcp'),
};
const PRICE = 500;
const STOCK = 5;
/** Longest a scenario waits for the services to settle. */
const WAIT = { timeout: 30_000, interval: 250 };

interface OrderView {
  id: string;
  status: string;
  total: number;
  history: { to: string }[];
}

// What an AI app does with ShopFlow, through the MCP SDK's own client: the four
// built services, real access tokens, and no other way in than the tools.
describe('shopping through MCP, end to end', () => {
  const tokens = new AccessTokens(TOKEN_CONFIG);
  let stack: ShopFlowStack;
  let mcpService: ServiceProcess;
  let admin: TestMcpClient;
  let customer: TestMcpClient;

  const connect = async (isAdmin: boolean): Promise<TestMcpClient> =>
    TestMcpClient.overHttp(
      `${mcpService.url}/api/mcp`,
      await tokens.create({ customerId: randomUUID(), admin: isAdmin, days: 1 }),
    );

  beforeAll(async () => {
    stack = await ShopFlowStack.start('mcp');
    mcpService = await ServiceProcess.start('mcp-service', 'mcp', {
      ORDER_SERVICE_URL: stack.urls.order,
      INVENTORY_SERVICE_URL: stack.urls.inventory,
      PAYMENT_SERVICE_URL: stack.urls.payment,
      MCP_TOKEN_SECRET: TOKEN_CONFIG.tokenSecret,
      MCP_SERVER_URL: TOKEN_CONFIG.serverUrl.href,
    });
    admin = await connect(true);
  });

  // A new customer for each scenario.
  beforeEach(async () => {
    customer = await connect(false);
  });

  afterEach(async () => {
    await customer.close();
  });

  afterAll(async () => {
    await admin.close();
    await mcpService.stop();
    await stack.stop();
  });

  /** Calls a tool that must work, and returns its answer. */
  const use = async <T>(
    mcp: TestMcpClient,
    tool: string,
    args: Record<string, unknown> = {},
  ): Promise<T> => {
    const answer = await mcp.call(tool, args);
    if (answer.isError) {
      throw new Error(`${tool} failed: ${answer.text}`);
    }
    return answer.json() as T;
  };

  const createProduct = async (name: string): Promise<string> => {
    const sku = `MCP-${name}-${randomUUID().slice(0, 8)}`.toUpperCase();
    const product = { sku, name, price: PRICE, initialQuantity: STOCK };
    return (await use<{ id: string }>(admin, 'create_product', product)).id;
  };

  /** Orders, trying again while the new product has not reached the order service yet, as its hint says. */
  const order = (productId: string, quantity: number): Promise<OrderView> =>
    vi.waitFor(
      () =>
        use<OrderView>(customer, 'create_order', {
          items: [{ productId, quantity }],
          paymentMethod: 'WALLET',
        }),
      WAIT,
    );

  const stockOf = async (productId: string) =>
    (await use<{ stock: object }>(customer, 'get_product', { productId })).stock;

  it('1. order and cancel: create_order returns CONFIRMED, and cancelling gives the money and the stock back', async () => {
    const productId = await createProduct('kettle');
    await use(customer, 'top_up_my_wallet', { amount: 2000 });

    const placed = await order(productId, 2);

    expect(placed).toMatchObject({ status: 'CONFIRMED', total: 1000 });
    expect(await use(customer, 'list_my_orders')).toMatchObject({
      items: [{ id: placed.id, status: 'CONFIRMED' }],
      totalItems: 1,
    });
    expect(await use(customer, 'get_payment', { orderId: placed.id })).toMatchObject({
      payment: { status: 'COMPLETED', amount: 1000 },
    });
    expect(await use(customer, 'get_my_wallet')).toMatchObject({ balance: 1000 });
    await vi.waitFor(async () => {
      expect(await stockOf(productId)).toEqual({ available: 3, reserved: 0 });
    }, WAIT);

    await use(customer, 'cancel_order', { orderId: placed.id });

    await vi.waitFor(async () => {
      const { status, history } = await use<OrderView>(customer, 'get_order', {
        orderId: placed.id,
      });
      expect(status).toBe('REFUNDED');
      expect(history.map(({ to }) => to)).toEqual([
        'PENDING',
        'AWAITING_PAYMENT',
        'CONFIRMED',
        'CANCELLED',
        'REFUNDED',
      ]);
      expect(await stockOf(productId)).toEqual({ available: STOCK, reserved: 0 });
    }, WAIT);
    expect(await use(customer, 'get_my_wallet')).toMatchObject({ balance: 2000 });
  });

  it('2. out of stock: create_order returns FAILED and nothing is charged; after a restock it works', async () => {
    const productId = await createProduct('lamp');
    await use(customer, 'top_up_my_wallet', { amount: 5000 });

    const failed = await order(productId, 6);

    expect(failed.status).toBe('FAILED');
    expect(await use(customer, 'get_payment', { orderId: failed.id })).toMatchObject({
      payment: null,
    });
    expect(await use(customer, 'get_my_wallet')).toMatchObject({ balance: 5000 });

    await use(admin, 'restock_product', { productId, quantity: 1 });

    expect(await order(productId, 6)).toMatchObject({ status: 'CONFIRMED', total: 3000 });
  });

  it('3. someone else’s order cannot be read or cancelled', async () => {
    const productId = await createProduct('mug');
    await use(customer, 'top_up_my_wallet', { amount: 1000 });
    const { id: orderId } = await order(productId, 1);
    const stranger = await connect(true);

    for (const tool of ['get_order', 'cancel_order', 'get_payment']) {
      expect(await stranger.call(tool, { orderId })).toMatchObject({
        isError: true,
        text: expect.stringContaining(`This customer has no order ${orderId}`) as string,
      });
    }

    expect(await use(stranger, 'list_my_orders')).toMatchObject({ totalItems: 0 });
    expect(await use(customer, 'get_order', { orderId })).toMatchObject({ status: 'CONFIRMED' });
    await stranger.close();
  });

  it('4. payment service down: its tools say so, the others keep working', async () => {
    const productId = await createProduct('vase');
    await stack.payment.stop();

    const wallet = await customer.call('get_my_wallet');

    expect(wallet).toMatchObject({ isError: true });
    expect(wallet.text).toContain('ShopFlow did not answer');
    expect(await stockOf(productId)).toEqual({ available: STOCK, reserved: 0 });

    await stack.payment.restart();

    expect((await customer.call('get_my_wallet')).text).toContain('WALLET_NOT_FOUND');
  });
});
