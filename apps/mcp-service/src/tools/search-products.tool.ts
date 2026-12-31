import { z } from 'zod';
import type { ShopFlowClient } from '../shopflow/shopflow-client.js';
import { pageFields } from './input-fields.js';
import { READS, ShopFlowTool } from './shopflow-tool.js';
import { toPageView, toProductView } from './views.js';

const inputSchema = z.strictObject({
  search: z
    .string()
    .optional()
    .describe(
      'Text to find in the name or SKU, for example "kettle". One or two words work best: the whole text must appear as written. Leave it out to list every product.',
    ),
  ...pageFields,
});

export class SearchProductsTool extends ShopFlowTool<typeof inputSchema> {
  public readonly name = 'search_products';
  public readonly title = 'Search products';
  public readonly description =
    'Finds products in the shop by name or SKU, newest first, with their ID, price and stock. Use it to get the product ID that the other tools need. Only products with active: true can be ordered, and stock.available is how many can still be sold.';
  public readonly inputSchema = inputSchema;
  public readonly annotations = READS;

  constructor(private readonly shopflow: ShopFlowClient) {
    super();
  }

  protected async execute(input: z.output<typeof inputSchema>): Promise<object> {
    return toPageView(await this.shopflow.searchProducts(input), toProductView);
  }
}
