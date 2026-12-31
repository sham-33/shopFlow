import { z } from 'zod';
import type { ShopFlowClient } from '../shopflow/shopflow-client.js';
import { orderIdField } from './input-fields.js';
import { getOwnOrder } from './own-order.js';
import { READS, ShopFlowTool, type ToolContext } from './shopflow-tool.js';
import { toOrderView } from './views.js';

const inputSchema = z.strictObject({ orderId: orderIdField });

export class GetOrderTool extends ShopFlowTool<typeof inputSchema> {
  public readonly name = 'get_order';
  public readonly title = 'Get an order';
  public readonly description =
    'Returns one of the customer’s own orders: the products in it, the amounts, and every status it has been in with the reason. Use list_my_orders when you do not know the ID.';
  public readonly inputSchema = inputSchema;
  public readonly annotations = READS;

  constructor(private readonly shopflow: ShopFlowClient) {
    super();
  }

  protected async execute(
    { orderId }: z.output<typeof inputSchema>,
    ctx: ToolContext,
  ): Promise<object> {
    return toOrderView(await getOwnOrder(this.shopflow, orderId, ctx));
  }
}
