import type { Mocked } from 'vitest';
import { createShopFlowMcpHandler } from '../../src/mcp/mcp-handler.js';
import type { ShopFlowClient } from '../../src/shopflow/shopflow-client.js';
import { createTools } from '../../src/tools/create-tools.js';
import { aShopFlow, PRODUCT_ID } from '../builders/shopflow.builder.js';
import { ADMIN, CUSTOMER, TestMcpClient } from '../helpers/mcp-client.js';
import { silenceLogs } from '../helpers/silence-logs.js';

const CUSTOMER_TOOLS = [
  'search_products',
  'get_product',
  'create_order',
  'list_my_orders',
  'get_order',
  'cancel_order',
  'get_payment',
  'get_my_wallet',
  'top_up_my_wallet',
];
const ADMIN_TOOLS = ['create_product', 'restock_product'];

describe('the ShopFlow MCP server', () => {
  let shopflow: Mocked<ShopFlowClient>;

  beforeEach(() => {
    silenceLogs();
    shopflow = aShopFlow();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('introduces itself and says who the tools act for', async () => {
    const mcp = await TestMcpClient.inProcess(shopflow, CUSTOMER);

    expect(mcp.client.getServerVersion()).toMatchObject({ name: 'shopflow', title: 'ShopFlow' });
    expect(mcp.client.getInstructions()).toContain('the owner of the access token');

    await mcp.close();
  });

  it('shows a customer the customer tools only', async () => {
    const mcp = await TestMcpClient.inProcess(shopflow, CUSTOMER);

    expect(await mcp.toolNames()).toEqual(CUSTOMER_TOOLS);

    await mcp.close();
  });

  it('shows an admin every tool', async () => {
    const mcp = await TestMcpClient.inProcess(shopflow, ADMIN);

    expect(await mcp.toolNames()).toEqual([...CUSTOMER_TOOLS, ...ADMIN_TOOLS]);

    await mcp.close();
  });

  it.each([
    ['create_product', { sku: 'FREE-TV', name: 'TV', price: 0 }],
    ['restock_product', { productId: PRODUCT_ID, quantity: 5 }],
  ])('refuses %s to a customer who calls it anyway', async (tool, args) => {
    const mcp = await TestMcpClient.inProcess(shopflow, CUSTOMER);

    await expect(mcp.call(tool, args)).rejects.toThrow(/not found/i);

    expect(shopflow.createProduct).not.toHaveBeenCalled();
    expect(shopflow.restockProduct).not.toHaveBeenCalled();
    await mcp.close();
  });

  it('answers nobody when the token check was skipped', async () => {
    const handler = createShopFlowMcpHandler(createTools(shopflow));

    const response = await handler.fetch(
      new Request('http://test.local/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
    );

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('search_products');
    await handler.close();
  });
});
