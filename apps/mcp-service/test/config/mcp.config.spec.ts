import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readMcpConfig } from '../../src/config/mcp.config.js';
import { LOCAL_SERVER_URL, LOCAL_TOKEN_SECRET } from '../../src/constants.js';

const NAMES = [
  'MCP_TOKEN_SECRET',
  'MCP_SERVER_URL',
  'ORDER_SERVICE_URL',
  'INVENTORY_SERVICE_URL',
  'PAYMENT_SERVICE_URL',
];

describe('readMcpConfig', () => {
  beforeEach(() => {
    NAMES.forEach((name) => vi.stubEnv(name, ''));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('needs nothing outside production: it finds the services of npm run start:dev', () => {
    const { serverUrl, shopflow, tokenSecret } = readMcpConfig();

    expect(serverUrl.href).toBe('http://localhost:3005/api/mcp');
    expect(shopflow).toEqual({
      order: 'http://localhost:3001',
      inventory: 'http://localhost:3002',
      payment: 'http://localhost:3003',
    });
    expect(tokenSecret.length).toBeGreaterThanOrEqual(32);
  });

  // Otherwise a token made by `npm run mcp:token` would not work with the server in Docker.
  it.each([
    ['docker-compose.yml', ':-', '}'],
    ['.env.example', '=', '\n'],
  ])('has the same defaults as %s', (file, before, after) => {
    const text = readFileSync(join(import.meta.dirname, '../../../..', file), 'utf8');

    expect(text).toContain(`MCP_TOKEN_SECRET${before}${LOCAL_TOKEN_SECRET}${after}`);
    expect(text).toContain(`MCP_SERVER_URL${before}${LOCAL_SERVER_URL}${after}`);
  });

  it('reads every variable, and drops a slash at the end of a service URL', () => {
    vi.stubEnv('MCP_TOKEN_SECRET', 's'.repeat(32));
    vi.stubEnv('MCP_SERVER_URL', 'https://shop.example/api/mcp');
    vi.stubEnv('ORDER_SERVICE_URL', 'http://order-service:3000/');
    vi.stubEnv('INVENTORY_SERVICE_URL', 'http://inventory-service:3000');
    vi.stubEnv('PAYMENT_SERVICE_URL', 'http://gateway/payment/');

    expect(readMcpConfig()).toEqual({
      tokenSecret: 's'.repeat(32),
      serverUrl: new URL('https://shop.example/api/mcp'),
      shopflow: {
        order: 'http://order-service:3000',
        inventory: 'http://inventory-service:3000',
        payment: 'http://gateway/payment',
      },
    });
  });

  it('refuses a secret shorter than 32 characters, without showing it', () => {
    vi.stubEnv('MCP_TOKEN_SECRET', 'x'.repeat(31));

    expect(readMcpConfig).toThrow('MCP_TOKEN_SECRET must have at least 32 characters');
    expect(readMcpConfig).not.toThrow(/x{31}/);
  });

  it.each(['order-service:3000', 'ftp://order-service', 'nonsense'])(
    'refuses %s as a service URL',
    (value) => {
      vi.stubEnv('ORDER_SERVICE_URL', value);

      expect(readMcpConfig).toThrow('ORDER_SERVICE_URL must be an http or https URL');
    },
  );

  it.each(NAMES)('needs %s in production', (name) => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('MCP_TOKEN_SECRET', 's'.repeat(32));
    NAMES.slice(1).forEach((url) => vi.stubEnv(url, 'http://service:3000'));
    vi.stubEnv(name, '');

    expect(readMcpConfig).toThrow(`Missing required environment variable ${name}`);
  });
});
