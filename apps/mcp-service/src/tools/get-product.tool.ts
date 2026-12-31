import { z } from 'zod';
import type { ShopFlowClient } from '../shopflow/shopflow-client.js';
import { productIdField } from './input-fields.js';
import { READS, ShopFlowTool } from './shopflow-tool.js';
import { toProductView } from './views.js';

const inputSchema = z.strictObject({ productId: productIdField });

export class GetProductTool extends ShopFlowTool<typeof inputSchema> {
  public readonly name = 'get_product';
  public readonly title = 'Get a product';
  public readonly description =
    'Returns one product by its ID, with its current price and stock. Use search_products when you only know its name.';
  public readonly inputSchema = inputSchema;
  public readonly annotations = READS;

  constructor(private readonly shopflow: ShopFlowClient) {
    super();
  }

  protected async execute({ productId }: z.output<typeof inputSchema>): Promise<object> {
    return toProductView(await this.shopflow.getProduct(productId));
  }
}
