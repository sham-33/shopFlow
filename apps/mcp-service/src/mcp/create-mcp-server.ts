import { McpServer } from '@modelcontextprotocol/server';
import type { Caller } from '../auth/caller.js';
import { MCP_INSTRUCTIONS, MCP_SERVER_INFO } from '../constants.js';
import type { ShopFlowTool } from '../tools/shopflow-tool.js';

/**
 * The MCP server as one caller sees it. A tool their token does not allow is
 * never registered, so it is not in their list and calling it anyway fails.
 */
export function createMcpServer(tools: readonly ShopFlowTool[], caller: Caller): McpServer {
  const server = new McpServer(MCP_SERVER_INFO, { instructions: MCP_INSTRUCTIONS });
  for (const tool of tools) {
    if (!caller.scopes.includes(tool.scope)) {
      continue;
    }
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
      },
      (input, { mcpReq }) => tool.run(input, { caller, signal: mcpReq.signal }),
    );
  }
  return server;
}
