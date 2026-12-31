import { getCorrelationId, setupApp } from '@app/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { SignJWT } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { Mocked } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import { AccessTokens } from '../../src/auth/access-tokens.js';
import { API_DOCS } from '../../src/constants.js';
import { SHOPFLOW_CLIENT, type ShopFlowClient } from '../../src/shopflow/shopflow-client.js';
import {
  aShopFlow,
  aWallet,
  CUSTOMER_ID,
  OTHER_CUSTOMER_ID,
} from '../builders/shopflow.builder.js';
import { TestMcpClient } from '../helpers/mcp-client.js';

const SECRET = 'a-secret-for-these-tests-only-123456';
const SERVER_URL = 'http://localhost:3005/api/mcp';
const LIST_TOOLS = { jsonrpc: '2.0', id: 1, method: 'tools/list' };

// The whole service as main.ts starts it, listening on a real port. Only the
// calls to ShopFlow are mocked.
describe('the MCP endpoint', () => {
  let app: INestApplication<App>;
  let shopflow: Mocked<ShopFlowClient>;
  let url: string;
  const tokens = new AccessTokens({ tokenSecret: SECRET, serverUrl: new URL(SERVER_URL) });

  beforeAll(async () => {
    vi.stubEnv('MCP_TOKEN_SECRET', SECRET);
    vi.stubEnv('MCP_SERVER_URL', SERVER_URL);
    shopflow = aShopFlow();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SHOPFLOW_CLIENT)
      .useValue(shopflow)
      .compile();
    app = moduleRef.createNestApplication({ bufferLogs: true });
    setupApp(app, API_DOCS);
    await app.listen(0);
    url = `${await app.getUrl()}/api/mcp`.replace('[::1]', 'localhost');
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await app.close();
    vi.unstubAllEnvs();
  });

  const aToken = (admin = false, customerId = CUSTOMER_ID): Promise<string> =>
    tokens.create({ customerId, admin, days: 1 });

  const post = (path = '/api/mcp') =>
    request(app.getHttpServer())
      .post(path)
      .set('Accept', 'application/json, text/event-stream')
      .send(LIST_TOOLS);

  it('serves an AI app that has a token', async () => {
    const mcp = await TestMcpClient.overHttp(url, await aToken());

    expect(await mcp.toolNames()).toHaveLength(9);
    expect((await mcp.call('get_my_wallet')).json()).toEqual({ balance: 5000, currency: 'INR' });

    await mcp.close();
  });

  it('acts for the customer of each token, also when they call at the same time', async () => {
    shopflow.getWallet.mockImplementation((customerId) =>
      Promise.resolve(aWallet({ balance: customerId === CUSTOMER_ID ? 1 : 2 })),
    );
    const [one, two] = await Promise.all([
      TestMcpClient.overHttp(url, await aToken()),
      TestMcpClient.overHttp(url, await aToken(true, OTHER_CUSTOMER_ID)),
    ]);

    const [first, second] = await Promise.all([
      one.call('get_my_wallet'),
      two.call('get_my_wallet'),
    ]);

    expect(first.json()).toMatchObject({ balance: 1 });
    expect(second.json()).toMatchObject({ balance: 2 });
    expect(await one.toolNames()).toHaveLength(9);
    expect(await two.toolNames()).toHaveLength(11);
    await Promise.all([one.close(), two.close()]);
  });

  it('keeps the request’s correlation ID for the calls to ShopFlow', async () => {
    let seen: string | undefined;
    shopflow.getWallet.mockImplementation(() => {
      seen = getCorrelationId();
      return Promise.resolve(aWallet());
    });

    const response = await post()
      .set('Authorization', `Bearer ${await aToken()}`)
      .set('X-Correlation-Id', 'c-91ab')
      .send({ ...LIST_TOOLS, method: 'tools/call', params: { name: 'get_my_wallet' } });

    expect(response.status).toBe(200);
    expect(response.headers['x-correlation-id']).toBe('c-91ab');
    expect(seen).toBe('c-91ab');
  });

  describe('without a good token', () => {
    const sign = (claims: Record<string, unknown>): Promise<string> =>
      new SignJWT({
        iss: 'shopflow',
        aud: SERVER_URL,
        sub: CUSTOMER_ID,
        scope: 'shop',
        exp: Math.floor(Date.now() / 1000) + 60,
        ...claims,
      })
        .setProtectedHeader({ alg: 'HS256' })
        .sign(new TextEncoder().encode(SECRET));

    it('answers 401 to a call without one', async () => {
      const response = await post();

      expect(response.status).toBe(401);
      expect(response.headers['www-authenticate']).toContain('Bearer');
      expect(response.body).toMatchObject({ error: 'invalid_token' });
    });

    it.each(['/api/mcp/', '/api/MCP', '//api/mcp', '/api/mcp?x=1', '/api/%6Dcp'])(
      'never serves %s without one either',
      async (path) => {
        const response = await post(path);

        expect([401, 404]).toContain(response.status);
        expect(response.text).not.toContain('search_products');
      },
    );

    it.each(['get', 'delete', 'put'] as const)('answers 401 to %s too', async (method) => {
      expect((await request(app.getHttpServer())[method]('/api/mcp')).status).toBe(401);
    });

    it.each<[string, () => Promise<string>, string]>([
      [
        'has expired',
        () => sign({ exp: Math.floor(Date.now() / 1000) - 60 }),
        'The access token has expired',
      ],
      [
        'is for another server',
        () => sign({ aud: 'https://elsewhere.example/api/mcp' }),
        'not valid for this server',
      ],
      [
        'was changed',
        async () => (await sign({})).replace(/\.[^.]+$/, (signature) => `${signature}x`),
        'not valid for this server',
      ],
      ['is not a token', () => Promise.resolve('hello'), 'not valid for this server'],
    ])('answers 401 when it %s, and says why', async (_case, create, reason) => {
      const response = await post().set('Authorization', `Bearer ${await create()}`);

      expect(response.status).toBe(401);
      expect((response.body as { error_description: string }).error_description).toContain(reason);
    });

    it('answers 403 when it does not allow shopping', async () => {
      const response = await post().set('Authorization', `Bearer ${await sign({ scope: '' })}`);

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ error: 'insufficient_scope' });
    });
  });

  it('refuses a web page from another site, even with a token', async () => {
    const response = await post()
      .set('Authorization', `Bearer ${await aToken()}`)
      .set('Origin', 'https://evil.example');

    expect(response.status).toBe(403);
  });

  it('allows a page on the server’s own host, such as the MCP Inspector', async () => {
    const response = await post()
      .set('Authorization', `Bearer ${await aToken()}`)
      .set('Origin', 'http://localhost:6274');

    expect(response.status).toBe(200);
  });

  it.each(['/health/live', '/health/ready'])('answers %s without a token', async (path) => {
    const response = await request(app.getHttpServer()).get(path);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: 'ok' });
  });

  it('documents the probes in Swagger, and leaves the MCP endpoint out', async () => {
    const response = await request(app.getHttpServer()).get('/docs-json');

    expect(Object.keys((response.body as { paths: object }).paths)).toEqual([
      '/health/live',
      '/health/ready',
    ]);
  });
});
