import { z } from 'zod';
import type { ShopFlowClient } from '../shopflow/shopflow-client.js';
import { ADDS, ShopFlowTool, type ToolContext } from './shopflow-tool.js';
import { toWalletView } from './views.js';

const inputSchema = z.strictObject({
  amount: z.number().positive().describe('Rupees to add, with at most 2 decimals'),
});

export class TopUpMyWalletTool extends ShopFlowTool<typeof inputSchema> {
  public readonly name = 'top_up_my_wallet';
  public readonly title = 'Top up my wallet';
  public readonly description =
    'Adds money to the customer’s ShopFlow wallet and returns the new balance. The first top-up creates the wallet. This is test money. Use it only when the user asks for it, with the amount they gave.';
  public readonly inputSchema = inputSchema;
  public readonly annotations = ADDS;
  protected override readonly checkAfterNoAnswer =
    'Check the balance with get_my_wallet before you top up again.';

  constructor(private readonly shopflow: ShopFlowClient) {
    super();
  }

  protected async execute(
    { amount }: z.output<typeof inputSchema>,
    { caller }: ToolContext,
  ): Promise<object> {
    return toWalletView(await this.shopflow.topUpWallet(caller.customerId, amount));
  }
}
