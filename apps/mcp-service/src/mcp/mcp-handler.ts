import { createMcpHandler, type McpHttpHandler } from '@modelcontextprotocol/server';
import { Logger } from '@nestjs/common';
import { callerFrom } from '../auth/caller.js';
import type { ShopFlowTool } from '../tools/shopflow-tool.js';
import { createMcpServer } from './create-mcp-server.js';

/** Injection token for the McpHttpHandler. */
export const MCP_HANDLER = Symbol('MCP_HANDLER');

/**
 * Answers MCP requests, each with a server made for its caller. Nothing is kept
 * between requests, so any replica can answer any of them.
 */
export function createShopFlowMcpHandler(tools: readonly ShopFlowTool[]): McpHttpHandler {
  const logger = new Logger('McpHandler');
  return createMcpHandler(({ authInfo }) => createMcpServer(tools, callerFrom(authInfo)), {
    onerror: (error) => logger.warn(`MCP request failed: ${error.message}`),
    logger: { warn: (...args) => logger.warn(args.map(String).join(' ')) },
  });
}
