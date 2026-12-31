import type { CancelReason, OrderStatus, PaymentMethod, PaymentStatus } from '../domain/enums.js';

// ShopFlow's public REST APIs, as far as the tools use them. Amounts are
// rupees, as the APIs send them. Nothing here knows about MCP.

/** Injection token for the ShopFlowClient. */
export const SHOPFLOW_CLIENT = Symbol('SHOPFLOW_CLIENT');

export interface PageQuery {
  page?: number;
  limit?: number;
}

export interface Page<T> {
  items: T[];
  meta: { page: number; limit: number; totalItems: number; totalPages: number };
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  price: number;
  /** Whether the product can be ordered. */
  active: boolean;
  stock: { available: number; reserved: number };
  createdAt: string;
  updatedAt: string;
}

export interface NewProduct {
  sku: string;
  name: string;
  price: number;
  initialQuantity?: number;
}

export interface ProductFilter extends PageQuery {
  search?: string;
}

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

export interface StatusChange {
  from: OrderStatus | null;
  to: OrderStatus;
  reason: string | null;
  at: string;
}

export interface Order extends OrderSummary {
  items: OrderLine[];
  history: StatusChange[];
}

export interface NewOrder {
  customerId: string;
  paymentMethod: PaymentMethod;
  items: { productId: string; quantity: number }[];
  couponCode?: string;
}

export interface OrderFilter extends PageQuery {
  customerId: string;
  status?: OrderStatus;
}

export interface Payment {
  id: string;
  orderId: string;
  customerId: string;
  amount: number;
  currency: string;
  method: PaymentMethod;
  status: PaymentStatus;
  failureReason: string | null;
  hasInvoice: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Wallet {
  customerId: string;
  balance: number;
  currency: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Every method throws ShopFlowRefusedError when ShopFlow says no, and
 * ShopFlowUnavailableError when it does not answer. None of them checks who is
 * asking: ShopFlow's APIs have no login, so the caller of this client must.
 */
export interface ShopFlowClient {
  searchProducts(filter: ProductFilter): Promise<Page<Product>>;
  getProduct(productId: string): Promise<Product>;
  createProduct(product: NewProduct): Promise<Product>;
  restockProduct(productId: string, quantity: number): Promise<Product>;

  /** Sending the same order again with the same key returns the first order, not a second one. */
  placeOrder(order: NewOrder, idempotencyKey: string): Promise<Order>;
  /** Newest first. */
  listOrders(filter: OrderFilter): Promise<Page<OrderSummary>>;
  getOrder(orderId: string): Promise<Order>;
  cancelOrder(orderId: string): Promise<Order>;

  /** The order's payment, or null when nothing has been charged for it. */
  findPayment(orderId: string): Promise<Payment | null>;
  getWallet(customerId: string): Promise<Wallet>;
  topUpWallet(customerId: string, amount: number): Promise<Wallet>;
}
