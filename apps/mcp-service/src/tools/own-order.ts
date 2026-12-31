import type { Order, ShopFlowClient } from '../shopflow/shopflow-client.js';
import { ShopFlowRefusedError } from '../shopflow/shopflow-errors.js';
import { ToolError, type ToolContext } from './shopflow-tool.js';

/**
 * The caller's own order. ShopFlow's API returns any customer's order, so this
 * is where another customer's is refused. It gets the same answer as an order
 * that does not exist, so nobody can find out which IDs are real.
 */
export async function getOwnOrder(
  shopflow: ShopFlowClient,
  orderId: string,
  { caller }: ToolContext,
): Promise<Order> {
  const order = await findOrder(shopflow, orderId);
  if (order?.customerId !== caller.customerId) {
    throw new ToolError(
      `This customer has no order ${orderId}. Find their orders with list_my_orders.`,
    );
  }
  return order;
}

async function findOrder(shopflow: ShopFlowClient, orderId: string): Promise<Order | null> {
  try {
    return await shopflow.getOrder(orderId);
  } catch (error) {
    if (error instanceof ShopFlowRefusedError && error.status === 404) {
      return null;
    }
    throw error;
  }
}
