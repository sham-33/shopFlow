import { FakeShopFlowClient } from '../../src/shopflow/fake-shopflow.client.js';
import { anOrder, ORDER_ID, orderId } from '../builders/order.builder.js';
import { aRunContext } from '../builders/run.builder.js';

describe('FakeShopFlowClient', () => {
  it('starts empty', async () => {
    const shopflow = new FakeShopFlowClient();

    await expect(shopflow.listMyOrders({ limit: 10 }, aRunContext())).resolves.toEqual({
      items: [],
      totalItems: 0,
    });
    await expect(shopflow.getOrder(ORDER_ID, aRunContext())).resolves.toBeNull();
  });

  it('lists orders without their lines, as the order service does', async () => {
    const shopflow = new FakeShopFlowClient({ orders: [anOrder()] });

    const { items } = await shopflow.listMyOrders({ limit: 10 }, aRunContext());

    expect(items).toHaveLength(1);
    expect(items[0]).not.toHaveProperty('items');
  });

  it('counts every match, not only those it lists', async () => {
    const shopflow = new FakeShopFlowClient({
      orders: [1, 2, 3].map((n) => anOrder({ id: orderId(n) })),
    });

    await expect(shopflow.listMyOrders({ limit: 2 }, aRunContext())).resolves.toMatchObject({
      items: [expect.anything(), expect.anything()],
      totalItems: 3,
    });
  });

  it('keeps its own copy of the data', async () => {
    const order = anOrder();
    const shopflow = new FakeShopFlowClient({ orders: [order] });

    order.total = 1;
    const first = await shopflow.getOrder(ORDER_ID, aRunContext());
    first?.items.pop();

    await expect(shopflow.getOrder(ORDER_ID, aRunContext())).resolves.toEqual(anOrder());
  });
});
