import { z } from 'zod';
import { MAX_LISTED_ORDERS } from '../constants.js';
import { OrderStatus } from '../domain/enums.js';
import type { RunContext } from '../harness/run-context.js';
import type { OrderSummary, ShopFlowClient } from '../shopflow/shopflow-client.js';
import type { ToolRisk } from './agent-tool.js';
import { BaseTool } from './base.tool.js';
import { cappedList } from './capped-list.js';

const inputSchema = z.strictObject({
  status: z.enum(OrderStatus).optional().describe('Only orders in this status.'),
  limit: z
    .int()
    .min(1)
    .max(MAX_LISTED_ORDERS)
    .optional()
    .describe(
      `How many orders to list, from 1 to ${MAX_LISTED_ORDERS}. Leave it out for ${MAX_LISTED_ORDERS}.`,
    ),
});

export class ListMyOrdersTool extends BaseTool<typeof inputSchema> {
  public readonly name = 'list_my_orders';
  public readonly description = [
    "Lists the customer's own orders, newest first: each one's ID, status, total in rupees, payment method and the time it was placed.",
    'Use it when the customer asks about their orders without giving an order ID, such as "where is my order?" or "my last order", or gives only the start of an ID.',
    'Do not use it when you already have the whole ID of the order they mean; use get_order, which also shows what was bought.',
    `It shows at most ${MAX_LISTED_ORDERS} orders and says when there are more.`,
  ].join(' ');
  public readonly inputSchema = inputSchema;
  public readonly risk: ToolRisk = 'read';

  constructor(private readonly shopflow: ShopFlowClient) {
    super();
  }

  protected async execute(
    { status, limit = MAX_LISTED_ORDERS }: z.output<typeof inputSchema>,
    ctx: RunContext,
  ): Promise<unknown> {
    const { items, totalItems } = await this.shopflow.listMyOrders({ status, limit }, ctx);
    const { items: orders, ...rest } = cappedList(items.map(toListedOrder), limit, totalItems);
    return { orders, ...rest };
  }
}

function toListedOrder({ id, status, total, paymentMethod, createdAt }: OrderSummary) {
  return { orderId: id, status, total, paymentMethod, placedAt: createdAt };
}
