import { z } from 'zod';
import type { ShopFlowClient } from '../shopflow/shopflow-client.js';
import { orderIdField } from './input-fields.js';
import { getOwnOrder } from './own-order.js';
import { COMMITS, ShopFlowTool, type ToolContext } from './shopflow-tool.js';
import { toOrderView } from './views.js';

const inputSchema = z.strictObject({ orderId: orderIdField });

export class CancelOrderTool extends ShopFlowTool<typeof inputSchema> {
  public readonly name = 'cancel_order';
  public readonly title = 'Cancel an order';
  public readonly description =
    'Cancels one of the customer’s own orders for good; it cannot be undone. Works while the order is PENDING, AWAITING_PAYMENT or CONFIRMED. The whole order is cancelled, never a part of it. If it was paid, the money goes back by itself a moment later, and get_order then shows REFUNDED.';
  public readonly inputSchema = inputSchema;
  public readonly annotations = COMMITS;
  protected override readonly checkAfterNoAnswer =
    'Look at the order with get_order before you cancel it again.';

  constructor(private readonly shopflow: ShopFlowClient) {
    super();
  }

  protected async execute(
    { orderId }: z.output<typeof inputSchema>,
    ctx: ToolContext,
  ): Promise<object> {
    const order = await getOwnOrder(this.shopflow, orderId, ctx);
    return toOrderView(await this.shopflow.cancelOrder(order.id));
  }
}
