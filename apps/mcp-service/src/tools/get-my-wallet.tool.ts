import { z } from 'zod';
import type { ShopFlowClient } from '../shopflow/shopflow-client.js';
import { READS, ShopFlowTool, type ToolContext } from './shopflow-tool.js';
import { toWalletView } from './views.js';

const inputSchema = z.strictObject({});

export class GetMyWalletTool extends ShopFlowTool<typeof inputSchema> {
  public readonly name = 'get_my_wallet';
  public readonly title = 'Get my wallet';
  public readonly description =
    'Returns the balance of the customer’s ShopFlow wallet, which pays for orders with paymentMethod WALLET.';
  public readonly inputSchema = inputSchema;
  public readonly annotations = READS;

  constructor(private readonly shopflow: ShopFlowClient) {
    super();
  }

  protected async execute(_input: object, { caller }: ToolContext): Promise<object> {
    return toWalletView(await this.shopflow.getWallet(caller.customerId));
  }
}
