import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  ORDER_POLL_INTERVAL_MS,
  ORDER_RETRY_DELAY_MS,
  ORDER_SETTLE_TIMEOUT_MS,
} from '../constants.js';
import { OrderStatus, PaymentMethod } from '../domain/enums.js';
import type { NewOrder, Order, ShopFlowClient } from '../shopflow/shopflow-client.js';
import { ShopFlowUnavailableError } from '../shopflow/shopflow-errors.js';
import { productIdField, quantityField } from './input-fields.js';
import { COMMITS, ShopFlowTool, type ToolContext } from './shopflow-tool.js';
import { toOrderView } from './views.js';

const inputSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        productId: productIdField,
        quantity: quantityField.describe('How many of this product, at most 10'),
      }),
    )
    .min(1)
    .describe('What to order. List each product once.'),
  paymentMethod: z
    .enum(PaymentMethod)
    .describe(
      'WALLET takes the money from the customer’s ShopFlow wallet (see get_my_wallet). CARD and UPI charge a simulated card or bank account. Ask the user if they did not say.',
    ),
  couponCode: z.string().optional().describe('A discount code, only if the user gave one'),
});

export class CreateOrderTool extends ShopFlowTool<typeof inputSchema> {
  public readonly name = 'create_order';
  public readonly title = 'Place an order';
  public readonly description = [
    'Places an order for the customer and charges them. Each call places a new order, so call it once per order the user wants.',
    'It waits a few seconds for the stock check and the payment, then returns the order. Its status says what happened:',
    '- CONFIRMED: paid, the order is complete.',
    '- FAILED: not enough stock. Nothing was charged.',
    '- CANCELLED with cancelReason PAYMENT_FAILED: the payment was declined, for example because the wallet balance is too low. Nothing was charged.',
    '- PENDING or AWAITING_PAYMENT: placed but not finished yet. Look again with get_order; do not place it again.',
  ].join('\n');
  public readonly inputSchema = inputSchema;
  public readonly annotations = COMMITS;
  protected override readonly checkAfterNoAnswer =
    'Look for the order with list_my_orders before you place it again.';

  constructor(private readonly shopflow: ShopFlowClient) {
    super();
  }

  protected async execute(
    input: z.output<typeof inputSchema>,
    { caller, signal }: ToolContext,
  ): Promise<object> {
    const order = await this.place({ ...input, customerId: caller.customerId });
    return toOrderView(await this.waitUntilProcessed(order, signal));
  }

  /**
   * An order that gets no answer is sent once more with the same key. If the
   * first one did go through, ShopFlow returns it and places no second order.
   */
  private async place(order: NewOrder): Promise<Order> {
    const idempotencyKey = randomUUID();
    try {
      return await this.shopflow.placeOrder(order, idempotencyKey);
    } catch (error) {
      if (!(error instanceof ShopFlowUnavailableError)) {
        throw error;
      }
      this.logger.warn(`The order will be sent once more: ${error.message}`);
      await delay(ORDER_RETRY_DELAY_MS);
      return this.shopflow.placeOrder(order, idempotencyKey);
    }
  }

  /**
   * The order once its stock and payment are decided, or as it is when the time
   * is up. The order exists by now, so a failed look at it is not an error: the
   * AI must hear that it was placed.
   */
  private async waitUntilProcessed(placed: Order, signal: AbortSignal): Promise<Order> {
    const deadline = Date.now() + ORDER_SETTLE_TIMEOUT_MS;
    let order = placed;
    while (isBeingProcessed(order) && Date.now() < deadline && !signal.aborted) {
      await delay(ORDER_POLL_INTERVAL_MS);
      try {
        order = await this.shopflow.getOrder(placed.id);
      } catch (error) {
        this.logger.warn(`Could not look at order ${placed.id}: ${String(error)}`);
      }
    }
    return order;
  }
}

function isBeingProcessed({ status }: Order): boolean {
  return status === OrderStatus.PENDING || status === OrderStatus.AWAITING_PAYMENT;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
