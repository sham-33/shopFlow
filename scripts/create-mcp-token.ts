/**
 * Creates an access token for the MCP server and prints the command that adds
 * the server to Claude Code (docs/mcp-server.md).
 *
 *   npm run mcp:token                              # a new customer, 30 days
 *   npm run mcp:token -- --customer <uuid>         # an existing customer
 *   npm run mcp:token -- --admin --days 7          # also the admin tools
 *
 * Signs with MCP_TOKEN_SECRET for MCP_SERVER_URL, from the environment or .env;
 * the running server must use the same two. The token is a secret: whoever has
 * it can order as this customer until it ends.
 */
import { AccessTokens } from '../apps/mcp-service/src/auth/access-tokens.js';
import { parseTokenArgs } from '../apps/mcp-service/src/auth/token-args.js';
import { readTokenConfig } from '../apps/mcp-service/src/config/mcp.config.js';
import { MCP_SERVER_INFO } from '../apps/mcp-service/src/constants.js';

const config = readTokenConfig();
const request = parseTokenArgs(process.argv.slice(2));
const token = await new AccessTokens(config).create(request);
const endsAt = new Date(Date.now() + request.days * 24 * 3_600_000);

console.log(`Customer  ${request.customerId}`);
console.log(`Allows    ${request.admin ? 'shopping and the admin tools' : 'shopping'}`);
console.log(`Ends      ${endsAt.toDateString()}\n`);
console.log(`Token\n${token}\n`);
console.log('Add it to Claude Code, in the folder where you want to use it:');
console.log(
  `claude mcp add --transport http ${MCP_SERVER_INFO.name} ${config.serverUrl.href} --header "Authorization: Bearer ${token}"`,
);
