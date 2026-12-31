import { Logger } from '@nestjs/common';
import type { Mock, Mocked } from 'vitest';
import { MAX_QUANTITY_PER_ITEM } from '../../../order-service/src/constants.js';
import { CancelReason, OrderStatus, PaymentMethod } from '../../src/domain/enums.js';
import type { ShopFlowClient } from '../../src/shopflow/shopflow-client.js';
import {
  ShopFlowRefusedError,
  ShopFlowUnavailableError,
} from '../../src/shopflow/shopflow-errors.js';
import {
  aPageOf,
  aPayment,
  aProduct,
  aShopFlow,
  aWallet,
  anOrder,
  CUSTOMER_ID,
  ORDER_ID,
  OTHER_CUSTOMER_ID,
  PRODUCT_ID,
} from '../builders/shopflow.builder.js';
import { ADMIN, TestMcpClient } from '../helpers/mcp-client.js';
import { silenceLogs } from '../helpers/silence-logs.js';

const NEW_ORDER = { items: [{ productId: PRODUCT_ID, quantity: 2 }], paymentMethod: 'WALLET' };
const NEW_PRODUCT = { sku: 'KETTLE-BLUE', name: 'Blue kettle', price: 1499.5 };

const PRODUCT_VIEW = {
  id: PRODUCT_ID,
  sku: 'KETTLE-BLUE',
  name: 'Blue kettle',
  price: 1499.5,
  active: true,
  stock: { available: 10, reserved: 2 },
};

/** A valid call of every tool. */
const CALLS: [tool: string, args: Record<string, unknown>][] = [
  ['search_products', { search: 'kettle' }],
  ['get_product', { productId: PRODUCT_ID }],
  ['create_order', NEW_ORDER],
  ['list_my_orders', {}],
  ['get_order', { orderId: ORDER_ID }],
  ['cancel_order', { orderId: ORDER_ID }],
  ['get_payment', { orderId: ORDER_ID }],
  ['get_my_wallet', {}],
  ['top_up_my_wallet', { amount: 500 }],
  ['create_product', NEW_PRODUCT],
  ['restock_product', { productId: PRODUCT_ID, quantity: 5 }],
];

// Each tool is called the way an AI app calls it: through the MCP SDK's own
// client and server. Only ShopFlow is a mock.
describe('the tools', () => {
  let shopflow: Mocked<ShopFlowClient>;
  let mcp: TestMcpClient;

  beforeEach(async () => {
    silenceLogs();
    shopflow = aShopFlow();
    mcp = await TestMcpClient.inProcess(shopflow, ADMIN);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await mcp.close();
  });

  it('are all covered by these tests', async () => {
    expect(CALLS.map(([tool]) => tool)).toEqual(await mcp.toolNames());
  });

  it.each(CALLS)('%s works', async (tool, args) => {
    expect(await mcp.call(tool, args)).toMatchObject({ isError: false });
  });

  describe('products', () => {
    it('search_products returns a small first page unless asked for more', async () => {
      const answer = await mcp.call('search_products', { search: 'kettle' });

      expect(shopflow.searchProducts).toHaveBeenCalledWith({
        search: 'kettle',
        page: 1,
        limit: 10,
      });
      expect(answer.json()).toEqual({
        items: [PRODUCT_VIEW],
        page: 1,
        totalPages: 1,
        totalItems: 1,
      });
    });

    it('search_products lists everything without a search, and passes the page on', async () => {
      shopflow.searchProducts.mockResolvedValue(aPageOf());

      const answer = await mcp.call('search_products', { page: 3, limit: 50 });

      expect(shopflow.searchProducts).toHaveBeenCalledWith({ page: 3, limit: 50 });
      expect(answer.json()).toMatchObject({ items: [], totalItems: 0 });
    });

    it('get_product returns the product', async () => {
      const answer = await mcp.call('get_product', { productId: PRODUCT_ID });

      expect(shopflow.getProduct).toHaveBeenCalledWith(PRODUCT_ID);
      expect(answer.json()).toEqual(PRODUCT_VIEW);
    });

    it('create_product creates it, free of charge and without stock if asked', async () => {
      const product = { ...NEW_PRODUCT, price: 0, initialQuantity: 0 };

      const answer = await mcp.call('create_product', product);

      expect(shopflow.createProduct).toHaveBeenCalledWith(product);
      expect(answer.json()).toEqual(PRODUCT_VIEW);
    });

    it('restock_product adds the units', async () => {
      shopflow.restockProduct.mockResolvedValue(
        aProduct({ stock: { available: 15, reserved: 2 } }),
      );

      const answer = await mcp.call('restock_product', { productId: PRODUCT_ID, quantity: 5 });

      expect(shopflow.restockProduct).toHaveBeenCalledWith(PRODUCT_ID, 5);
      expect(answer.json()).toMatchObject({ stock: { available: 15, reserved: 2 } });
    });
  });

  describe('orders', () => {
    it('create_order orders for the token’s customer', async () => {
      const answer = await mcp.call('create_order', { ...NEW_ORDER, couponCode: 'SAVE10' });

      expect(shopflow.placeOrder).toHaveBeenCalledExactlyOnceWith(
        { ...NEW_ORDER, couponCode: 'SAVE10', customerId: CUSTOMER_ID },
        expect.stringMatching(/^[0-9a-f-]{36}$/),
      );
      expect(answer.json()).toMatchObject({ id: ORDER_ID, status: 'CONFIRMED', total: 2999 });
    });

    it('list_my_orders lists the token’s customer’s orders only', async () => {
      const answer = await mcp.call('list_my_orders', { status: 'CONFIRMED', limit: 5 });

      expect(shopflow.listOrders).toHaveBeenCalledWith({
        customerId: CUSTOMER_ID,
        status: OrderStatus.CONFIRMED,
        page: 1,
        limit: 5,
      });
      expect(answer.json()).toMatchObject({ items: [{ id: ORDER_ID }], totalItems: 1 });
    });

    it('get_order returns the lines and the history', async () => {
      const answer = await mcp.call('get_order', { orderId: ORDER_ID });

      expect(answer.json()).toMatchObject({
        id: ORDER_ID,
        items: [{ name: 'Blue kettle', quantity: 2, lineTotal: 2999 }],
        history: [{ from: null, to: 'PENDING' }],
      });
    });

    it('cancel_order cancels the order', async () => {
      const answer = await mcp.call('cancel_order', { orderId: ORDER_ID });

      expect(shopflow.cancelOrder).toHaveBeenCalledExactlyOnceWith(ORDER_ID);
      expect(answer.json()).toMatchObject({ id: ORDER_ID, status: 'CANCELLED' });
    });

    it('get_payment returns the order’s payment', async () => {
      const answer = await mcp.call('get_payment', { orderId: ORDER_ID });

      expect(shopflow.findPayment).toHaveBeenCalledWith(ORDER_ID);
      expect(answer.json()).toMatchObject({
        orderStatus: 'CONFIRMED',
        payment: { amount: 2999, status: 'COMPLETED', method: 'WALLET' },
      });
    });

    it('get_payment says when nothing was charged', async () => {
      shopflow.getOrder.mockResolvedValue(anOrder({ status: OrderStatus.FAILED }));
      shopflow.findPayment.mockResolvedValue(null);

      const answer = await mcp.call('get_payment', { orderId: ORDER_ID });

      expect(answer.json()).toEqual({ orderStatus: 'FAILED', payment: null });
    });
  });

  describe('the wallet', () => {
    it('get_my_wallet returns the token’s customer’s balance', async () => {
      const answer = await mcp.call('get_my_wallet');

      expect(shopflow.getWallet).toHaveBeenCalledWith(CUSTOMER_ID);
      expect(answer.json()).toEqual({ balance: 5000, currency: 'INR' });
    });

    it('top_up_my_wallet adds to the token’s customer’s wallet', async () => {
      shopflow.topUpWallet.mockResolvedValue(aWallet({ balance: 5499.5 }));

      const answer = await mcp.call('top_up_my_wallet', { amount: 499.5 });

      expect(shopflow.topUpWallet).toHaveBeenCalledExactlyOnceWith(CUSTOMER_ID, 499.5);
      expect(answer.json()).toEqual({ balance: 5499.5, currency: 'INR' });
    });
  });

  describe('another customer’s order', () => {
    const ORDER_TOOLS = ['get_order', 'cancel_order', 'get_payment'];

    it.each(ORDER_TOOLS)(
      '%s gives it the same answer as an order that is missing',
      async (tool) => {
        shopflow.getOrder.mockResolvedValue(anOrder({ customerId: OTHER_CUSTOMER_ID }));
        const others = await mcp.call(tool, { orderId: ORDER_ID });
        shopflow.getOrder.mockRejectedValue(
          new ShopFlowRefusedError({
            status: 404,
            code: 'ORDER_NOT_FOUND',
            message: 'Order not found',
          }),
        );
        const missing = await mcp.call(tool, { orderId: ORDER_ID });

        expect(others).toMatchObject({
          isError: true,
          text: `This customer has no order ${ORDER_ID}. Find their orders with list_my_orders.`,
        });
        expect(others.text).toBe(missing.text);
        expect(shopflow.cancelOrder).not.toHaveBeenCalled();
        expect(shopflow.findPayment).not.toHaveBeenCalled();
      },
    );
  });

  it.each(CALLS)('%s never shows a customer ID', async (tool, args) => {
    shopflow.findPayment.mockResolvedValue(aPayment());

    expect((await mcp.call(tool, args)).text).not.toContain(CUSTOMER_ID);
  });

  describe('when something goes wrong', () => {
    const failEverywhere = (error: Error): void => {
      for (const method of Object.values(shopflow) as Mock<() => Promise<never>>[]) {
        method.mockRejectedValue(error);
      }
    };

    it('passes on ShopFlow’s message, code and details', async () => {
      shopflow.topUpWallet.mockRejectedValue(
        new ShopFlowRefusedError({
          status: 400,
          code: 'VALIDATION_FAILED',
          message: 'Request validation failed',
          details: { fields: [{ field: 'amount', messages: ['at most 100000'] }] },
        }),
      );

      const answer = await mcp.call('top_up_my_wallet', { amount: 1e9 });

      expect(answer).toMatchObject({
        isError: true,
        text: [
          'ShopFlow refused this: Request validation failed (VALIDATION_FAILED).',
          'Details: {"fields":[{"field":"amount","messages":["at most 100000"]}]}',
        ].join('\n'),
      });
    });

    it('adds what to do about it where that helps', async () => {
      shopflow.placeOrder.mockRejectedValue(
        new ShopFlowRefusedError({
          status: 422,
          code: 'UNKNOWN_PRODUCTS',
          message: 'Some products do not exist',
        }),
      );

      const answer = await mcp.call('create_order', NEW_ORDER);

      expect(answer.isError).toBe(true);
      expect(answer.text).toContain('may not have reached the order service yet');
      expect(shopflow.placeOrder).toHaveBeenCalledOnce();
    });

    it.each([
      'search_products',
      'get_product',
      'list_my_orders',
      'get_order',
      'get_payment',
      'get_my_wallet',
    ])('%s says it can be tried again when ShopFlow does not answer', async (tool) => {
      failEverywhere(new ShopFlowUnavailableError('no answer from http://order-service:3000'));

      const answer = await mcp.call(tool, Object.fromEntries(CALLS)[tool]);

      expect(answer).toMatchObject({
        isError: true,
        text: 'ShopFlow did not answer. Nothing was changed. Try again in a moment.',
      });
    });

    it.each([
      ['cancel_order', 'cancelOrder', 'get_order'],
      ['top_up_my_wallet', 'topUpWallet', 'get_my_wallet'],
      ['create_product', 'createProduct', 'search_products'],
      ['restock_product', 'restockProduct', 'get_product'],
    ] as const)(
      '%s is tried only once, and says to check first, when ShopFlow does not answer',
      async (tool, method, checkWith) => {
        shopflow[method].mockRejectedValue(new ShopFlowUnavailableError('no answer'));

        const answer = await mcp.call(tool, Object.fromEntries(CALLS)[tool]);

        expect(shopflow[method]).toHaveBeenCalledOnce();
        expect(answer.isError).toBe(true);
        expect(answer.text).toContain(
          'It may still have gone through, so do not simply try again.',
        );
        expect(answer.text).toContain(checkWith);
      },
    );

    it('hides an unexpected error from the AI, and logs it', async () => {
      shopflow.getWallet.mockRejectedValue(new Error('password=hunter2 at /app/src/secret.ts'));

      const answer = await mcp.call('get_my_wallet');

      expect(answer).toMatchObject({
        isError: true,
        text: 'This did not work because of a problem in ShopFlow. Nothing was changed. Try again in a moment.',
      });
      expect(Logger.prototype.error).toHaveBeenCalledWith(
        expect.stringContaining('hunter2'),
        expect.any(String),
      );
    });
  });

  describe('the inputs', () => {
    it.each<[string, Record<string, unknown>]>([
      ['get_order', { orderId: 'the kettle one' }],
      ['get_order', {}],
      ['create_order', { ...NEW_ORDER, items: [] }],
      ['create_order', { ...NEW_ORDER, items: [{ productId: PRODUCT_ID, quantity: 0 }] }],
      ['create_order', { ...NEW_ORDER, items: [{ productId: PRODUCT_ID, quantity: 1.5 }] }],
      ['create_order', { ...NEW_ORDER, paymentMethod: 'CASH' }],
      ['create_order', { items: NEW_ORDER.items }],
      ['top_up_my_wallet', { amount: 0 }],
      ['top_up_my_wallet', { amount: -5 }],
      ['restock_product', { productId: PRODUCT_ID, quantity: -5 }],
      ['create_product', { ...NEW_PRODUCT, price: -1 }],
      ['list_my_orders', { status: 'SHIPPED' }],
      ['search_products', { page: 0 }],
    ])('%s refuses %j and does not call ShopFlow', async (tool, args) => {
      const answer = await mcp.call(tool, args);

      expect(answer.isError).toBe(true);
      Object.values(shopflow).forEach((method) => expect(method).not.toHaveBeenCalled());
    });

    it.each(CALLS)('%s refuses a customer ID instead of ignoring it', async (tool, args) => {
      const answer = await mcp.call(tool, { ...args, customerId: OTHER_CUSTOMER_ID });

      expect(answer.isError).toBe(true);
      expect(answer.text).toContain('customerId');
      Object.values(shopflow).forEach((method) => expect(method).not.toHaveBeenCalled());
    });
  });

  describe('what the AI reads about them', () => {
    it('no tool has an input that names a customer', async () => {
      const { tools } = await mcp.client.listTools();

      for (const { name, inputSchema } of tools) {
        expect(inputSchema.additionalProperties, name).toBe(false);
        expect(JSON.stringify(inputSchema.properties), name).not.toMatch(/"(customer|user)/i);
      }
    });

    it('marks what only looks, and what spends money or cannot be undone', async () => {
      const { tools } = await mcp.client.listTools();
      const namesWhere = (hint: 'readOnlyHint' | 'destructiveHint') =>
        tools.filter(({ annotations }) => annotations?.[hint]).map(({ name }) => name);

      expect(namesWhere('readOnlyHint')).toEqual([
        'search_products',
        'get_product',
        'list_my_orders',
        'get_order',
        'get_payment',
        'get_my_wallet',
      ]);
      expect(namesWhere('destructiveHint')).toEqual(['create_order', 'cancel_order']);
    });

    it('states the limits and values the services really have', async () => {
      const { tools } = await mcp.client.listTools();
      const createOrder = JSON.stringify(tools.find(({ name }) => name === 'create_order'));

      expect(createOrder).toContain(`at most ${MAX_QUANTITY_PER_ITEM}`);
      expect(createOrder).toContain(CancelReason.PAYMENT_FAILED);
      Object.values(PaymentMethod).forEach((method) => expect(createOrder).toContain(method));
    });
  });
});
