/** What to do about a ShopFlow error code, where its own message does not say it to an AI. */
export const ERROR_HINTS: Readonly<Record<string, string>> = {
  UNKNOWN_PRODUCTS:
    'Check the IDs with search_products. A product created a few seconds ago may not have reached the order service yet: if the ID is right, wait a few seconds and try again.',
  INACTIVE_PRODUCTS: 'These products are no longer sold. Look for others with search_products.',
  INVALID_ORDER_STATE: 'Read the order with get_order to see where it stands.',
  ORDER_CHANGED_CONCURRENTLY: 'Read the order with get_order, then decide again.',
  PRODUCT_NOT_FOUND: 'Find the right ID with search_products.',
  DUPLICATE_SKU:
    'Find the existing product with search_products. To add stock to it, use restock_product.',
  WALLET_NOT_FOUND: 'top_up_my_wallet creates it.',
};
