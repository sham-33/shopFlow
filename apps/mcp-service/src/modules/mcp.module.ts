import { originValidation, requireBearerAuth } from '@modelcontextprotocol/express';
import type { McpHttpHandler } from '@modelcontextprotocol/server';
import {
  type BeforeApplicationShutdown,
  Inject,
  type MiddlewareConsumer,
  Module,
  type NestModule,
} from '@nestjs/common';
import { AccessTokens } from '../auth/access-tokens.js';
import { MCP_CONFIG, type McpConfig, readMcpConfig } from '../config/mcp.config.js';
import { McpController } from '../controllers/mcp.controller.js';
import { Scope } from '../domain/enums.js';
import { createShopFlowMcpHandler, MCP_HANDLER } from '../mcp/mcp-handler.js';
import { HttpShopFlowClient } from '../shopflow/http-shopflow.client.js';
import { SHOPFLOW_CLIENT, type ShopFlowClient } from '../shopflow/shopflow-client.js';
import { createTools } from '../tools/create-tools.js';

/** The MCP endpoint, its tools and the token check in front of them. */
@Module({
  controllers: [McpController],
  providers: [
    { provide: MCP_CONFIG, useFactory: readMcpConfig },
    {
      provide: AccessTokens,
      inject: [MCP_CONFIG],
      useFactory: (config: McpConfig) => new AccessTokens(config),
    },
    {
      provide: SHOPFLOW_CLIENT,
      inject: [MCP_CONFIG],
      useFactory: ({ shopflow }: McpConfig) => new HttpShopFlowClient(shopflow),
    },
    {
      provide: MCP_HANDLER,
      inject: [SHOPFLOW_CLIENT],
      useFactory: (shopflow: ShopFlowClient) => createShopFlowMcpHandler(createTools(shopflow)),
    },
  ],
})
export class McpModule implements NestModule, BeforeApplicationShutdown {
  constructor(
    @Inject(MCP_CONFIG) private readonly config: McpConfig,
    @Inject(MCP_HANDLER) private readonly handler: McpHttpHandler,
    private readonly tokens: AccessTokens,
  ) {}

  public configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(
        // Browsers send an Origin, AI apps do not. A web page from elsewhere is
        // turned away before its token is even read, as the MCP specification asks.
        originValidation([this.config.serverUrl.hostname]),
        requireBearerAuth({ verifier: this.tokens, requiredScopes: [Scope.SHOP] }),
      )
      .forRoutes(McpController);
  }

  /** Ends the streams that AI apps hold open, which the HTTP server would otherwise wait for. */
  public async beforeApplicationShutdown(): Promise<void> {
    await this.handler.close();
  }
}
