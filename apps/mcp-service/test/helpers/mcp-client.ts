import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { type Caller, toAuthInfo } from '../../src/auth/caller.js';
import { Scope } from '../../src/domain/enums.js';
import { createShopFlowMcpHandler } from '../../src/mcp/mcp-handler.js';
import type { ShopFlowClient } from '../../src/shopflow/shopflow-client.js';
import { createTools } from '../../src/tools/create-tools.js';
import { CUSTOMER_ID } from '../builders/shopflow.builder.js';

export const CUSTOMER: Caller = { customerId: CUSTOMER_ID, scopes: [Scope.SHOP] };
export const ADMIN: Caller = { customerId: CUSTOMER_ID, scopes: [Scope.SHOP, Scope.ADMIN] };

export interface ToolAnswer {
  isError: boolean;
  text: string;
  /** The text read as JSON. Only for an answer that is not an error. */
  json: () => unknown;
}

/** The MCP SDK's own client, as an AI app uses it. */
export class TestMcpClient {
  private constructor(
    public readonly client: Client,
    private readonly onClose: () => Promise<void>,
  ) {}

  /** Connects to the tools directly, as `caller`, without HTTP or tokens. */
  public static async inProcess(shopflow: ShopFlowClient, caller: Caller): Promise<TestMcpClient> {
    const handler = createShopFlowMcpHandler(createTools(shopflow));
    const authInfo = toAuthInfo(caller, { token: 'not-checked-here' });
    return TestMcpClient.connect(
      new StreamableHTTPClientTransport(new URL('http://test.local/mcp'), {
        fetch: (url, init) => handler.fetch(new Request(url, init), { authInfo }),
      }),
      () => handler.close(),
    );
  }

  /** Connects to a running server with an access token, as Claude Code does. */
  public static async overHttp(url: string, token: string): Promise<TestMcpClient> {
    return TestMcpClient.connect(
      new StreamableHTTPClientTransport(new URL(url), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
  }

  private static async connect(
    transport: StreamableHTTPClientTransport,
    onClose = (): Promise<void> => Promise.resolve(),
  ): Promise<TestMcpClient> {
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(transport);
    return new TestMcpClient(client, onClose);
  }

  public async call(name: string, args: Record<string, unknown> = {}): Promise<ToolAnswer> {
    const result = await this.client.callTool({ name, arguments: args });
    const [content] = result.content;
    if (content?.type !== 'text' || result.content.length !== 1) {
      throw new Error(`${name} did not answer with one text: ${JSON.stringify(result)}`);
    }
    const { text } = content;
    return { isError: result.isError ?? false, text, json: () => JSON.parse(text) as unknown };
  }

  public async toolNames(): Promise<string[]> {
    return (await this.client.listTools()).tools.map(({ name }) => name);
  }

  public async close(): Promise<void> {
    await this.client.close();
    await this.onClose();
  }
}
