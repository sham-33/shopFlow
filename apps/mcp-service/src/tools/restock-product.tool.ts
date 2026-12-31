import { z } from 'zod';
import { Scope } from '../domain/enums.js';
import type { ShopFlowClient } from '../shopflow/shopflow-client.js';
import { productIdField, quantityField } from './input-fields.js';
import { ADDS, ShopFlowTool } from './shopflow-tool.js';
import { toProductView } from './views.js';

const inputSchema = z.strictObject({
  productId: productIdField,
  quantity: quantityField.describe('Units to add to the stock, not the new total'),
});

export class RestockProductTool extends ShopFlowTool<typeof inputSchema> {
  public readonly name = 'restock_product';
  public readonly title = 'Restock a product';
  public readonly description =
    'Adds units to a product’s stock and returns the product with its new stock. For shop admins.';
  public readonly inputSchema = inputSchema;
  public readonly annotations = ADDS;
  public override readonly scope = Scope.ADMIN;
  protected override readonly checkAfterNoAnswer =
    'Check the stock with get_product before you restock again.';

  constructor(private readonly shopflow: ShopFlowClient) {
    super();
  }

  protected async execute({ productId, quantity }: z.output<typeof inputSchema>): Promise<object> {
    return toProductView(await this.shopflow.restockProduct(productId, quantity));
  }
}
