import { z } from 'zod';
import { MAX_LISTED_ORDER_ITEMS } from '../constants.js';
import type { RunContext } from '../harness/run-context.js';
import type { OrderDetails, ShopFlowClient } from '../shopflow/shopflow-client.js';
import { ToolError, type ToolRisk } from './agent-tool.js';
import { BaseTool } from './base.tool.js';
import { cappedList } from './capped-list.js';

const inputSchema = z.strictObject({
  orderId: z.uuid().toLowerCase().describe('The whole ID of the order.'),
});

export class GetOrderTool extends BaseTool<typeof inputSchema> {
  public readonly name = 'get_order';
  public readonly description = [
    "Gets one of the customer's own orders: its status, what was bought, the amounts in rupees, the payment method and, if it was cancelled, why.",
    'Use it when you have the whole ID of the order the customer means, from them or from list_my_orders.',
    'Do not guess or complete an ID; use list_my_orders to find it.',
    `It shows at most ${MAX_LISTED_ORDER_ITEMS} of the order's items and says when there are more.`,
  ].join(' ');
  public readonly inputSchema = inputSchema;
  public readonly risk: ToolRisk = 'read';

  constructor(private readonly shopflow: ShopFlowClient) {
    super();
  }

  protected async execute(
    { orderId }: z.output<typeof inputSchema>,
    ctx: RunContext,
  ): Promise<unknown> {
    const order = await this.shopflow.getOrder(orderId, ctx);
    // Someone else's order gets the same answer as none at all, so nobody can
    // find out which IDs exist.
    if (order?.customerId !== ctx.customerId) {
      throw new ToolError(
        `Order ${orderId} was not found on this customer's account. Ask the customer to check the order ID, or call list_my_orders.`,
      );
    }
    return toOrder(order);
  }
}

function toOrder(order: OrderDetails) {
  const { items, showing } = cappedList(order.items, MAX_LISTED_ORDER_ITEMS);
  return {
    orderId: order.id,
    status: order.status,
    placedAt: order.createdAt,
    paymentMethod: order.paymentMethod,
    items: items.map(({ name, quantity, unitPrice, lineTotal }) => ({
      name,
      quantity,
      unitPrice,
      lineTotal,
    })),
    ...(showing !== undefined && { showing }),
    subtotal: order.subtotal,
    discount: order.discount,
    total: order.total,
    ...(order.couponCode !== null && { couponCode: order.couponCode }),
    ...(order.cancelReason !== null && { cancelReason: order.cancelReason }),
  };
}
