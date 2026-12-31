import { OAuthError } from '@modelcontextprotocol/server';
import { decodeJwt, type JWTPayload, SignJWT } from 'jose';
import { AccessTokens } from '../../src/auth/access-tokens.js';
import { callerFrom } from '../../src/auth/caller.js';
import { CUSTOMER_ID } from '../builders/shopflow.builder.js';

const SECRET = 'a-secret-for-these-tests-only-123456';
const SERVER_URL = new URL('http://localhost:3005/api/mcp');
const tokens = new AccessTokens({ tokenSecret: SECRET, serverUrl: SERVER_URL });

const VALID_CLAIMS = {
  iss: 'shopflow',
  aud: SERVER_URL.href,
  sub: CUSTOMER_ID,
  scope: 'shop',
  exp: Math.floor(Date.now() / 1000) + 3600,
};

/** A correctly signed token with any claims, to try the ones create() never writes. */
const sign = (claims: JWTPayload, alg = 'HS256'): Promise<string> =>
  new SignJWT(claims).setProtectedHeader({ alg }).sign(new TextEncoder().encode(SECRET.repeat(2)));
const signer = new AccessTokens({ tokenSecret: SECRET.repeat(2), serverUrl: SERVER_URL });

describe('AccessTokens', () => {
  it('creates a token for a customer that it accepts again', async () => {
    const token = await tokens.create({ customerId: CUSTOMER_ID, admin: false, days: 30 });

    const authInfo = await tokens.verifyAccessToken(token);

    expect(callerFrom(authInfo)).toEqual({ customerId: CUSTOMER_ID, scopes: ['shop'] });
    expect(authInfo).toMatchObject({ token, scopes: ['shop'], resource: SERVER_URL });
  });

  it('gives an admin token both scopes', async () => {
    const token = await tokens.create({ customerId: CUSTOMER_ID, admin: true, days: 30 });

    const { scopes } = callerFrom(await tokens.verifyAccessToken(token));

    expect(scopes).toEqual(['shop', 'admin']);
  });

  it('ends the token after the days asked for', async () => {
    const { iat = 0, exp } = decodeJwt(
      await tokens.create({ customerId: CUSTOMER_ID, admin: false, days: 7 }),
    );

    expect(exp).toBe(iat + 7 * 24 * 3600);
  });

  it('reads the customer in lower case, as ShopFlow stores it', async () => {
    const token = await sign({ ...VALID_CLAIMS, sub: CUSTOMER_ID.toUpperCase() });

    expect(callerFrom(await signer.verifyAccessToken(token)).customerId).toBe(CUSTOMER_ID);
  });

  it('ignores a scope it does not know', async () => {
    const token = await sign({ ...VALID_CLAIMS, scope: 'shop superuser' });

    expect(callerFrom(await signer.verifyAccessToken(token)).scopes).toEqual(['shop']);
  });

  it('says so when a token has expired', async () => {
    const token = await sign({ ...VALID_CLAIMS, exp: Math.floor(Date.now() / 1000) - 60 });

    await expect(signer.verifyAccessToken(token)).rejects.toThrow('The access token has expired');
  });

  it.each([
    ['for another server', { aud: 'https://elsewhere.example/api/mcp' }],
    ['from another issuer', { iss: 'someone-else' }],
    ['without an end', { exp: undefined }],
    ['without a customer', { sub: undefined }],
    ['whose customer is not an ID', { sub: 'priya' }],
    ['without scopes', { scope: undefined }],
  ])('refuses a token %s', async (_case, claims) => {
    const attempt = signer.verifyAccessToken(await sign({ ...VALID_CLAIMS, ...claims }));

    await expect(attempt).rejects.toThrow(OAuthError);
    await expect(attempt).rejects.toMatchObject({ code: 'invalid_token' });
  });

  it('refuses a token signed with another secret', async () => {
    const token = await signer.create({ customerId: CUSTOMER_ID, admin: true, days: 1 });

    await expect(tokens.verifyAccessToken(token)).rejects.toMatchObject({ code: 'invalid_token' });
  });

  it('refuses a token signed with another algorithm', async () => {
    const token = await sign(VALID_CLAIMS, 'HS512');

    await expect(signer.verifyAccessToken(token)).rejects.toMatchObject({ code: 'invalid_token' });
  });

  it('refuses a customer token whose claims were changed to admin', async () => {
    const token = await tokens.create({ customerId: CUSTOMER_ID, admin: false, days: 1 });
    const [header, , signature] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ ...decodeJwt(token), scope: 'shop admin' }));

    await expect(
      tokens.verifyAccessToken([header, forged.toString('base64url'), signature].join('.')),
    ).rejects.toMatchObject({ code: 'invalid_token' });
  });

  it.each(['', 'not-a-token', 'a.b.c'])('refuses "%s"', async (token) => {
    await expect(tokens.verifyAccessToken(token)).rejects.toMatchObject({ code: 'invalid_token' });
  });
});

describe('callerFrom', () => {
  it('throws when nobody checked a token, so no tool runs for nobody', () => {
    expect(() => callerFrom(undefined)).toThrow('without a caller');
    expect(() => callerFrom({ token: 't', clientId: 'c', scopes: ['shop'] })).toThrow(
      'without a caller',
    );
  });
});
