import { CancelReason, OrderStatus, PaymentMethod } from '../../src/domain/enums.js';
import { FakeShopFlowClient } from '../../src/shopflow/fake-shopflow.client.js';
import type { OrderDetails } from '../../src/shopflow/shopflow-client.js';
import type { ToolOutcome } from '../../src/tools/agent-tool.js';
import { GetOrderTool } from '../../src/tools/get-order.tool.js';
import { anOrder, anOrderLine, ORDER_ID, orderId } from '../builders/order.builder.js';
import { aRunContext, CUSTOMER_ID, OTHER_CUSTOMER_ID } from '../builders/run.builder.js';

function get(order: OrderDetails | null, id: string = ORDER_ID): Promise<ToolOutcome> {
  const shopflow = new FakeShopFlowClient({ orders: order ? [order] : [] });
  return new GetOrderTool(shopflow).run({ orderId: id }, aRunContext());
}

async function read(order: OrderDetails): Promise<Record<string, unknown>> {
  const { content, isError } = await get(order);
  expect(isError).toBe(false);
  return JSON.parse(content) as Record<string, unknown>;
}

describe('GetOrderTool', () => {
  it('gives what the model needs to know about the order, and no more', async () => {
    await expect(read(anOrder())).resolves.toEqual({
      orderId: ORDER_ID,
      status: OrderStatus.CONFIRMED,
      placedAt: '2026-12-01T10:15:00.000Z',
      paymentMethod: PaymentMethod.WALLET,
      items: [{ name: 'Blue Kettle', quantity: 2, unitPrice: 1249.5, lineTotal: 2499 }],
      subtotal: 2499,
      discount: 0,
      total: 2499,
    });
  });

  it('says why an order was cancelled, and which coupon it used', async () => {
    await expect(
      read(
        anOrder({
          status: OrderStatus.CANCELLED,
          cancelReason: CancelReason.PAYMENT_FAILED,
          couponCode: 'SAVE10',
          discount: 249.9,
          total: 2249.1,
        }),
      ),
    ).resolves.toMatchObject({
      status: 'CANCELLED',
      cancelReason: 'PAYMENT_FAILED',
      couponCode: 'SAVE10',
      discount: 249.9,
      total: 2249.1,
    });
  });

  it('shows at most 20 items, and says so', async () => {
    const order = await read(anOrder({ items: Array.from({ length: 45 }, () => anOrderLine()) }));

    expect(order.items).toHaveLength(20);
    expect(order.showing).toBe('showing 20 of 45');
  });

  it('finds an order whose ID is written in capitals', async () => {
    await expect(get(anOrder(), ORDER_ID.toUpperCase())).resolves.toMatchObject({ isError: false });
  });

  it('says what to do about an order that does not exist', async () => {
    await expect(get(null, orderId(404))).resolves.toEqual({
      isError: true,
      content: `Order ${orderId(404)} was not found on this customer's account. Ask the customer to check the order ID, or call list_my_orders.`,
    });
  });

  it("answers the same for another customer's order, and shows nothing of it", async () => {
    const theirs = await get(anOrder({ customerId: OTHER_CUSTOMER_ID }));
    const missing = await get(null);

    expect(theirs).toEqual(missing);
  });

  it.each(['2f9c41d7', '', 'ord_42', `${ORDER_ID}x`])('rejects the ID "%s"', async (id) => {
    const { isError, content } = await get(anOrder(), id);

    expect(isError).toBe(true);
    expect(content).toContain('orderId');
  });

  it("never shows the customer's ID", async () => {
    const { content } = await get(anOrder());

    expect(content).not.toContain(CUSTOMER_ID);
  });
});
