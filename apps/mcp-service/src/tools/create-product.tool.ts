import { z } from 'zod';
import { Scope } from '../domain/enums.js';
import type { ShopFlowClient } from '../shopflow/shopflow-client.js';
import { ADDS, ShopFlowTool } from './shopflow-tool.js';
import { toProductView } from './views.js';

const inputSchema = z.strictObject({
  sku: z
    .string()
    .describe(
      'Unique product code: capital letters, digits and hyphens, for example KETTLE-BLUE. It cannot change later.',
    ),
  name: z.string().describe('The name customers see'),
  price: z.number().nonnegative().describe('Price in rupees, with at most 2 decimals'),
  initialQuantity: z
    .int()
    .nonnegative()
    .optional()
    .describe('Units in stock from the start; 0 if left out'),
});

export class CreateProductTool extends ShopFlowTool<typeof inputSchema> {
  public readonly name = 'create_product';
  public readonly title = 'Create a product';
  public readonly description =
    'Adds a new product to the shop, with its starting stock. For shop admins. It can be ordered a few seconds later. To add stock to a product that exists, use restock_product.';
  public readonly inputSchema = inputSchema;
  public readonly annotations = ADDS;
  public override readonly scope = Scope.ADMIN;
  protected override readonly checkAfterNoAnswer =
    'Look for the SKU with search_products before you create it again.';

  constructor(private readonly shopflow: ShopFlowClient) {
    super();
  }

  protected async execute(input: z.output<typeof inputSchema>): Promise<object> {
    return toProductView(await this.shopflow.createProduct(input));
  }
}
