import type { CancelReason, OrderStatus, PaymentMethod } from '../domain/enums.js';
import type { RunContext } from '../harness/run-context.js';

// ShopFlow as the agent sees it: the parts of its public REST APIs that the
// tools use. Amounts are rupees, as the APIs send them.

/** Injection token for the ShopFlowClient. */
export const SHOPFLOW_CLIENT = Symbol('SHOPFLOW_CLIENT');

export interface OrderSummary {
  id: string;
  customerId: string;
  status: OrderStatus;
  subtotal: number;
  discount: number;
  total: number;
  currency: string;
  paymentMethod: PaymentMethod;
  couponCode: string | null;
  cancelReason: CancelReason | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrderLine {
  productId: string;
  sku: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface OrderDetails extends OrderSummary {
  items: OrderLine[];
}

export interface OrderFilter {
  status?: OrderStatus;
  limit: number;
}

export interface OrderList {
  /** The newest orders first, at most `limit` of them. */
  items: OrderSummary[];
  /** How many orders match in all. */
  totalItems: number;
}

/**
 * Calls ShopFlow for the run's customer. Every method takes the RunContext: the
 * customer comes from it, never from the model, and its signal stops a slow call.
 * Throws ShopFlowUnavailableError when ShopFlow does not answer.
 */
export interface ShopFlowClient {
  /** The run's own customer's orders. */
  listMyOrders(filter: OrderFilter, ctx: RunContext): Promise<OrderList>;
  /** Any customer's order, so the caller checks whose it is. Null when there is none. */
  getOrder(orderId: string, ctx: RunContext): Promise<OrderDetails | null>;
}

/** ShopFlow could not be reached, or answered with a server error. Trying again may help. */
export class ShopFlowUnavailableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = ShopFlowUnavailableError.name;
  }
}
