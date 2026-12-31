import type { Mocked } from 'vitest';
import { OrderStatus, PaymentMethod, PaymentStatus } from '../../src/domain/enums.js';
import type {
  Order,
  Page,
  Payment,
  Product,
  ShopFlowClient,
  Wallet,
} from '../../src/shopflow/shopflow-client.js';

export const CUSTOMER_ID = '0b6f9a52-3c1e-4d7a-8f21-5e9c7a1b2d34';
export const OTHER_CUSTOMER_ID = '7d2c4e81-9a5b-4f36-b1d0-3c8e6f7a9b12';
export const ORDER_ID = 'c1a5e3f7-2b84-4d96-a07e-6f1d8b3c5e29';
export const PRODUCT_ID = '33444446-505d-4aaf-b42a-5cbc575a9783';
const NOW = '2026-12-30T10:00:00.000Z';

export function aProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: PRODUCT_ID,
    sku: 'KETTLE-BLUE',
    name: 'Blue kettle',
    price: 1499.5,
    active: true,
    stock: { available: 10, reserved: 2 },
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

/** A paid order of CUSTOMER_ID for two kettles. */
export function anOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: ORDER_ID,
    customerId: CUSTOMER_ID,
    status: OrderStatus.CONFIRMED,
    subtotal: 2999,
    discount: 0,
    total: 2999,
    currency: 'INR',
    paymentMethod: PaymentMethod.WALLET,
    couponCode: null,
    cancelReason: null,
    createdAt: NOW,
    updatedAt: NOW,
    items: [
      {
        productId: PRODUCT_ID,
        sku: 'KETTLE-BLUE',
        name: 'Blue kettle',
        quantity: 2,
        unitPrice: 1499.5,
        lineTotal: 2999,
      },
    ],
    history: [{ from: null, to: OrderStatus.PENDING, reason: 'Order placed', at: NOW }],
    ...overrides,
  };
}

export function aPayment(overrides: Partial<Payment> = {}): Payment {
  return {
    id: 'e8b7d6c5-4a39-4281-9f0e-1d2c3b4a5968',
    orderId: ORDER_ID,
    customerId: CUSTOMER_ID,
    amount: 2999,
    currency: 'INR',
    method: PaymentMethod.WALLET,
    status: PaymentStatus.COMPLETED,
    failureReason: null,
    hasInvoice: true,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function aWallet(overrides: Partial<Wallet> = {}): Wallet {
  return {
    customerId: CUSTOMER_ID,
    balance: 5000,
    currency: 'INR',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function aPageOf<T>(...items: T[]): Page<T> {
  return { items, meta: { page: 1, limit: 10, totalItems: items.length, totalPages: 1 } };
}

/** A ShopFlow where everything works: one product, one paid order and a wallet of CUSTOMER_ID. */
export function aShopFlow(): Mocked<ShopFlowClient> {
  return {
    searchProducts: vi
      .fn<ShopFlowClient['searchProducts']>()
      .mockResolvedValue(aPageOf(aProduct())),
    getProduct: vi.fn<ShopFlowClient['getProduct']>().mockResolvedValue(aProduct()),
    createProduct: vi.fn<ShopFlowClient['createProduct']>().mockResolvedValue(aProduct()),
    restockProduct: vi.fn<ShopFlowClient['restockProduct']>().mockResolvedValue(aProduct()),
    placeOrder: vi.fn<ShopFlowClient['placeOrder']>().mockResolvedValue(anOrder()),
    listOrders: vi.fn<ShopFlowClient['listOrders']>().mockResolvedValue(aPageOf(anOrder())),
    getOrder: vi.fn<ShopFlowClient['getOrder']>().mockResolvedValue(anOrder()),
    cancelOrder: vi
      .fn<ShopFlowClient['cancelOrder']>()
      .mockResolvedValue(anOrder({ status: OrderStatus.CANCELLED })),
    findPayment: vi.fn<ShopFlowClient['findPayment']>().mockResolvedValue(aPayment()),
    getWallet: vi.fn<ShopFlowClient['getWallet']>().mockResolvedValue(aWallet()),
    topUpWallet: vi.fn<ShopFlowClient['topUpWallet']>().mockResolvedValue(aWallet()),
  };
}
