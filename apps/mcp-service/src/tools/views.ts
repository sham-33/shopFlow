import type {
  Order,
  OrderSummary,
  Page,
  Payment,
  Product,
  Wallet,
} from '../shopflow/shopflow-client.js';

// What the AI gets to read: ShopFlow's answers without the fields it has no
// use for, such as the customer's own ID.

export function toProductView({ id, sku, name, price, active, stock }: Product) {
  return { id, sku, name, price, active, stock };
}

export function toOrderSummaryView({
  customerId: _customerId,
  updatedAt: _updatedAt,
  ...summary
}: OrderSummary) {
  return summary;
}

export function toOrderView({ items, history, ...summary }: Order) {
  return { ...toOrderSummaryView(summary), items, history };
}

export function toPaymentView({
  customerId: _customerId,
  updatedAt: _updatedAt,
  ...payment
}: Payment) {
  return payment;
}

export function toWalletView({ balance, currency }: Wallet) {
  return { balance, currency };
}

export function toPageView<T, V>({ items, meta }: Page<T>, toView: (item: T) => V) {
  const { page, totalPages, totalItems } = meta;
  return { items: items.map(toView), page, totalPages, totalItems };
}
