import { z } from 'zod';
import type { ShopFlowClient } from '../shopflow/shopflow-client.js';
import { orderIdField } from './input-fields.js';
import { getOwnOrder } from './own-order.js';
import { READS, ShopFlowTool, type ToolContext } from './shopflow-tool.js';
import { toPaymentView } from './views.js';

const inputSchema = z.strictObject({ orderId: orderIdField });

export class GetPaymentTool extends ShopFlowTool<typeof inputSchema> {
  public readonly name = 'get_payment';
  public readonly title = 'Get an order’s payment';
  public readonly description =
    'Returns the payment of one of the customer’s own orders: how much, how, and whether it is COMPLETED, FAILED (failureReason says why) or REFUNDED. payment is null when nothing has been charged, for example because the order was out of stock.';
  public readonly inputSchema = inputSchema;
  public readonly annotations = READS;

  constructor(private readonly shopflow: ShopFlowClient) {
    super();
  }

  protected async execute(
    { orderId }: z.output<typeof inputSchema>,
    ctx: ToolContext,
  ): Promise<object> {
    const order = await getOwnOrder(this.shopflow, orderId, ctx);
    const payment = await this.shopflow.findPayment(order.id);
    return { orderStatus: order.status, payment: payment && toPaymentView(payment) };
  }
}
