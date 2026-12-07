import type { RunContext } from '../harness/run-context.js';
import type {
  OrderDetails,
  OrderFilter,
  OrderList,
  OrderSummary,
  ShopFlowClient,
} from './shopflow-client.js';

export interface FakeShopFlowData {
  orders?: readonly OrderDetails[];
}

/** ShopFlow in memory, for the terminal chat, the tests and the evals. */
export class FakeShopFlowClient implements ShopFlowClient {
  private readonly orders: readonly OrderDetails[];

  constructor({ orders = [] }: FakeShopFlowData = {}) {
    this.orders = structuredClone(orders);
  }

  public listMyOrders({ status, limit }: OrderFilter, ctx: RunContext): Promise<OrderList> {
    const matching = this.orders
      .filter((order) => order.customerId === ctx.customerId)
      .filter((order) => status === undefined || order.status === status)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return Promise.resolve({
      items: matching.slice(0, limit).map(toSummary),
      totalItems: matching.length,
    });
  }

  public getOrder(orderId: string, _ctx: RunContext): Promise<OrderDetails | null> {
    const order = this.orders.find(({ id }) => id === orderId);
    return Promise.resolve(order ? structuredClone(order) : null);
  }
}

/** As GET /api/v1/orders lists it: without its lines. */
function toSummary({ items: _items, ...summary }: OrderDetails): OrderSummary {
  return summary;
}
