import type { ShopFlowClient } from '../shopflow/shopflow-client.js';
import { CancelOrderTool } from './cancel-order.tool.js';
import { CreateOrderTool } from './create-order.tool.js';
import { CreateProductTool } from './create-product.tool.js';
import { GetMyWalletTool } from './get-my-wallet.tool.js';
import { GetOrderTool } from './get-order.tool.js';
import { GetPaymentTool } from './get-payment.tool.js';
import { GetProductTool } from './get-product.tool.js';
import { ListMyOrdersTool } from './list-my-orders.tool.js';
import { RestockProductTool } from './restock-product.tool.js';
import { SearchProductsTool } from './search-products.tool.js';
import type { ShopFlowTool } from './shopflow-tool.js';
import { TopUpMyWalletTool } from './top-up-my-wallet.tool.js';

/** Every tool the server has. A new tool is a new class and a line here. */
export function createTools(shopflow: ShopFlowClient): ShopFlowTool[] {
  return [
    new SearchProductsTool(shopflow),
    new GetProductTool(shopflow),
    new CreateOrderTool(shopflow),
    new ListMyOrdersTool(shopflow),
    new GetOrderTool(shopflow),
    new CancelOrderTool(shopflow),
    new GetPaymentTool(shopflow),
    new GetMyWalletTool(shopflow),
    new TopUpMyWalletTool(shopflow),
    new CreateProductTool(shopflow),
    new RestockProductTool(shopflow),
  ];
}
