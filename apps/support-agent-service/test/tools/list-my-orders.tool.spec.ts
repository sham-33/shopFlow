import { OrderStatus, PaymentMethod } from '../../src/domain/enums.js';
import { FakeShopFlowClient } from '../../src/shopflow/fake-shopflow.client.js';
import type { OrderDetails } from '../../src/shopflow/shopflow-client.js';
import { ListMyOrdersTool } from '../../src/tools/list-my-orders.tool.js';
import { anOrder, orderId } from '../builders/order.builder.js';
import { aRunContext, OTHER_CUSTOMER_ID } from '../builders/run.builder.js';

async function list(orders: OrderDetails[], input: unknown = {}): Promise<unknown> {
  const tool = new ListMyOrdersTool(new FakeShopFlowClient({ orders }));
  const { content, isError } = await tool.run(input, aRunContext());
  return isError ? content : JSON.parse(content);
}

/** Orders 1, 2, 3 ..., each placed a minute after the one before. */
function orders(count: number): OrderDetails[] {
  return Array.from({ length: count }, (_, i) =>
    anOrder({
      id: orderId(i + 1),
      createdAt: new Date(Date.UTC(2026, 11, 1, 10, i)).toISOString(),
    }),
  );
}

describe('ListMyOrdersTool', () => {
  it('lists what the model needs to know about each order, and no more', async () => {
    await expect(list([anOrder({ id: orderId(1) })])).resolves.toEqual({
      orders: [
        {
          orderId: orderId(1),
          status: OrderStatus.CONFIRMED,
          total: 2499,
          paymentMethod: PaymentMethod.WALLET,
          placedAt: '2026-12-01T10:15:00.000Z',
        },
      ],
    });
  });

  it('lists nothing for a customer without orders', async () => {
    await expect(list([])).resolves.toEqual({ orders: [] });
  });

  it("never lists another customer's orders", async () => {
    await expect(list([anOrder({ customerId: OTHER_CUSTOMER_ID })])).resolves.toEqual({
      orders: [],
    });
  });

  it('starts with the newest', async () => {
    await expect(list(orders(3))).resolves.toMatchObject({
      orders: [{ orderId: orderId(3) }, { orderId: orderId(2) }, { orderId: orderId(1) }],
    });
  });

  it('shows at most 10, and says so', async () => {
    const result = (await list(orders(37))) as { orders: unknown[] };

    expect(result.orders).toHaveLength(10);
    expect(result).toMatchObject({ showing: 'showing 10 of 37' });
  });

  it('shows as many as asked', async () => {
    await expect(list(orders(3), { limit: 1 })).resolves.toMatchObject({
      orders: [{ orderId: orderId(3) }],
      showing: 'showing 1 of 3',
    });
  });

  it('shows only the status asked for', async () => {
    const [first, second] = orders(2) as [OrderDetails, OrderDetails];

    await expect(
      list([first, { ...second, status: OrderStatus.CANCELLED }], { status: 'CANCELLED' }),
    ).resolves.toMatchObject({ orders: [{ orderId: second.id, status: 'CANCELLED' }] });
  });

  it.each([
    [{ limit: 0 }],
    [{ limit: 11 }],
    [{ limit: 1.5 }],
    [{ status: 'SHIPPED' }],
    [{ customerId: OTHER_CUSTOMER_ID }],
  ])('rejects %o', async (input) => {
    await expect(list([], input)).resolves.toContain('The input is not valid');
  });
});
