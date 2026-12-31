import { readEnv } from '@app/common';
import {
  LOCAL_SERVER_URL,
  LOCAL_SHOPFLOW_URLS,
  LOCAL_TOKEN_SECRET,
  MIN_TOKEN_SECRET_LENGTH,
} from '../constants.js';

/** Injection token for the McpConfig. */
export const MCP_CONFIG = Symbol('MCP_CONFIG');

/** The base URL of each ShopFlow service, without a slash at the end. */
export interface ShopFlowUrls {
  order: string;
  inventory: string;
  payment: string;
}

export interface TokenConfig {
  /** Signs and checks the access tokens. A secret: never log it. */
  tokenSecret: string;
  /** This server's own address, as AI apps reach it. A token is only good for the server it names. */
  serverUrl: URL;
}

export interface McpConfig extends TokenConfig {
  shopflow: ShopFlowUrls;
}

/**
 * MCP_TOKEN_SECRET, MCP_SERVER_URL and the three *_SERVICE_URL variables, all
 * with defaults outside production. Throws when one is missing or invalid, so
 * the service stops at start rather than at the first call.
 */
export function readMcpConfig(): McpConfig {
  return {
    ...readTokenConfig(),
    shopflow: {
      order: readBaseUrl('ORDER_SERVICE_URL', LOCAL_SHOPFLOW_URLS.order),
      inventory: readBaseUrl('INVENTORY_SERVICE_URL', LOCAL_SHOPFLOW_URLS.inventory),
      payment: readBaseUrl('PAYMENT_SERVICE_URL', LOCAL_SHOPFLOW_URLS.payment),
    },
  };
}

/** The part that `npm run mcp:token` needs too: both must agree for a token to work. */
export function readTokenConfig(): TokenConfig {
  const tokenSecret = readEnv('MCP_TOKEN_SECRET', { devDefault: LOCAL_TOKEN_SECRET });
  if (tokenSecret.length < MIN_TOKEN_SECRET_LENGTH) {
    throw new Error(`MCP_TOKEN_SECRET must have at least ${MIN_TOKEN_SECRET_LENGTH} characters`);
  }
  return { tokenSecret, serverUrl: readUrl('MCP_SERVER_URL', LOCAL_SERVER_URL) };
}

function readBaseUrl(name: string, devDefault: string): string {
  return readUrl(name, devDefault).href.replace(/\/+$/, '');
}

function readUrl(name: string, devDefault: string): URL {
  const value = readEnv(name, { devDefault });
  const url = URL.parse(value);
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error(`${name} must be an http or https URL, got "${value}"`);
  }
  return url;
}
