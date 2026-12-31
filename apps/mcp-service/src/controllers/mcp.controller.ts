import type { McpHttpHandler } from '@modelcontextprotocol/server';
import { type NodeMcpRequestHandler, toNodeHandler } from '@modelcontextprotocol/node';
import { All, Controller, Inject, Logger, Req, Res, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { MCP_PATH } from '../constants.js';
import { MCP_HANDLER } from '../mcp/mcp-handler.js';

/**
 * Hands MCP requests to the SDK, which speaks the protocol and writes the
 * response. McpModule puts the token check in front of it. Not in Swagger: it
 * is one endpoint whose messages the protocol defines.
 */
@ApiExcludeController()
@Controller({ path: MCP_PATH, version: VERSION_NEUTRAL })
export class McpController {
  private readonly logger = new Logger(McpController.name);
  private readonly handle: NodeMcpRequestHandler;

  constructor(@Inject(MCP_HANDLER) handler: McpHttpHandler) {
    this.handle = toNodeHandler(handler, { onerror: (error) => this.logger.error(error) });
  }

  @All()
  public serve(@Req() request: Request, @Res() response: Response): Promise<void> {
    return this.handle(request, response, request.body);
  }
}
