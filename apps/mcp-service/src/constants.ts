// Fixed values used across the mcp-service.

/** Name on every log line. */
export const SERVICE_NAME = 'mcp-service';

/** Port used when PORT is not set. */
export const DEFAULT_PORT = 3005;

/** Title and description of the Swagger page at /docs. */
export const API_DOCS = {
  title: 'MCP Service',
  description:
    'Lets AI apps such as Claude Code use ShopFlow through the Model Context Protocol, at /api/mcp (docs/mcp-server.md). AI apps read the tools from there, so this page lists only the health probes.',
};

// MCP

/** Where AI apps connect, under /api. It has no /v1: the protocol agrees on its own version. */
export const MCP_PATH = 'mcp';

/** How the server introduces itself to an AI app. */
export const MCP_SERVER_INFO = { name: 'shopflow', title: 'ShopFlow', version: '1.0.0' } as const;

/** What the AI is told about the server as a whole; each tool describes itself. */
export const MCP_INSTRUCTIONS =
  'ShopFlow is an online shop. These tools act for one customer, the owner of the access token: "my orders" and "my wallet" are always theirs. Amounts are in Indian rupees (INR). To order something, find its product ID with search_products first. Ask the user before you order, cancel or top up something they did not clearly ask for.';

// Access tokens

/** Signs tokens outside production when MCP_TOKEN_SECRET is not set. Public, so only for local use. */
export const LOCAL_TOKEN_SECRET = 'shopflow-local-mcp-secret-never-use-in-production';

/** The server's address outside production when MCP_SERVER_URL is not set. */
export const LOCAL_SERVER_URL = `http://localhost:${DEFAULT_PORT}/api/${MCP_PATH}`;

/** Shortest secret accepted: 32 characters are the 256 bits that HS256 needs. */
export const MIN_TOKEN_SECRET_LENGTH = 32;

/** The only signing algorithm accepted, so a token cannot choose a weaker one. */
export const TOKEN_ALGORITHM = 'HS256';

/** The `iss` claim of every token. */
export const TOKEN_ISSUER = 'shopflow';

/** How long a token lasts when `npm run mcp:token` is not told otherwise. */
export const DEFAULT_TOKEN_DAYS = 30;

/** The longest a token may last: a single token cannot be cancelled early. */
export const MAX_TOKEN_DAYS = 365;

// ShopFlow's REST APIs

/** The services outside production when their *_SERVICE_URL is not set: the ports of `npm run start:dev`. */
export const LOCAL_SHOPFLOW_URLS = {
  order: 'http://localhost:3001',
  inventory: 'http://localhost:3002',
  payment: 'http://localhost:3003',
} as const;

/** Longest a ShopFlow service may take to answer one call. */
export const SHOPFLOW_TIMEOUT_MS = 5000;

/** Request header that makes POST /orders safe to repeat. */
export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';

// Tools

/** Results per page when the AI does not say. Small, because the AI reads every one. */
export const DEFAULT_PAGE_SIZE = 10;

/** Pause before an unanswered order is sent once more. */
export const ORDER_RETRY_DELAY_MS = 500;

/** Longest create_order waits for the stock check and the payment before it answers. */
export const ORDER_SETTLE_TIMEOUT_MS = 10_000;

/** Time between two looks at an order that is still being processed. */
export const ORDER_POLL_INTERVAL_MS = 500;
