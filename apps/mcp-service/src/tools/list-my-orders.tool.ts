import { z } from 'zod';
import { OrderStatus } from '../domain/enums.js';
import type { ShopFlowClient } from '../shopflow/shopflow-client.js';
import { pageFields } from './input-fields.js';
import { READS, ShopFlowTool, type ToolContext } from './shopflow-tool.js';
import { toOrderSummaryView, toPageView } from './views.js';

const inputSchema = z.strictObject({
  status: z.enum(OrderStatus).optional().describe('Only orders with this status'),
  ...pageFields,
});

export class ListMyOrdersTool extends ShopFlowTool<typeof inputSchema> {
  public readonly name = 'list_my_orders';
  public readonly title = 'List my orders';
  public readonly description =
    'Lists the customer’s own orders, newest first, with their status and total but without the products in them. Use get_order for those. totalItems is how many orders match in all.';
  public readonly inputSchema = inputSchema;
  public readonly annotations = READS;

  constructor(private readonly shopflow: ShopFlowClient) {
    super();
  }

  protected async execute(
    input: z.output<typeof inputSchema>,
    { caller }: ToolContext,
  ): Promise<object> {
    const page = await this.shopflow.listOrders({ ...input, customerId: caller.customerId });
    return toPageView(page, toOrderSummaryView);
  }
}
