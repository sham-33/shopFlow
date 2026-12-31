import {
  type AuthInfo,
  OAuthError,
  OAuthErrorCode,
  type OAuthTokenVerifier,
} from '@modelcontextprotocol/server';
import { errors, jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';
import type { TokenConfig } from '../config/mcp.config.js';
import { TOKEN_ALGORITHM, TOKEN_ISSUER } from '../constants.js';
import { Scope } from '../domain/enums.js';
import { toAuthInfo } from './caller.js';

export interface NewToken {
  customerId: string;
  /** Whether the token also allows the admin tools. */
  admin: boolean;
  days: number;
}

/** What a token must hold besides a valid signature. `scope` is space-separated, as OAuth writes it. */
const claimsSchema = z.object({
  sub: z.uuid(),
  exp: z.number(),
  scope: z.string().transform((scope) => scope.split(' ')),
});

/**
 * Creates and checks the access tokens: JWTs signed with one secret. A token
 * names its customer, what it allows, the server it is for and when it ends.
 */
export class AccessTokens implements OAuthTokenVerifier {
  private readonly key: Uint8Array;
  private readonly audience: string;
  private readonly serverUrl: URL;

  constructor({ tokenSecret, serverUrl }: TokenConfig) {
    this.key = new TextEncoder().encode(tokenSecret);
    this.audience = serverUrl.href;
    this.serverUrl = serverUrl;
  }

  public create({ customerId, admin, days }: NewToken): Promise<string> {
    const scopes = admin ? [Scope.SHOP, Scope.ADMIN] : [Scope.SHOP];
    return new SignJWT({ scope: scopes.join(' ') })
      .setProtectedHeader({ alg: TOKEN_ALGORITHM })
      .setIssuer(TOKEN_ISSUER)
      .setAudience(this.audience)
      .setSubject(customerId)
      .setIssuedAt()
      .setExpirationTime(`${days} days`)
      .sign(this.key);
  }

  /** Called by the SDK for each request. Every way a token can be wrong is a 401. */
  public async verifyAccessToken(token: string): Promise<AuthInfo> {
    const { sub, exp, scope } = await this.readClaims(token);
    // Postgres returns IDs in lower case, and tools compare them as strings.
    const customerId = sub.toLowerCase();
    const scopes = Object.values(Scope).filter((known) => scope.includes(known));
    return toAuthInfo({ customerId, scopes }, { token, expiresAt: exp, resource: this.serverUrl });
  }

  private async readClaims(token: string): Promise<z.output<typeof claimsSchema>> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: [TOKEN_ALGORITHM],
        issuer: TOKEN_ISSUER,
        audience: this.audience,
      });
      return claimsSchema.parse(payload);
    } catch (error) {
      if (error instanceof errors.JWTExpired) {
        throw invalidToken('The access token has expired');
      }
      if (error instanceof errors.JOSEError || error instanceof z.ZodError) {
        throw invalidToken('The access token is not valid for this server');
      }
      throw error;
    }
  }
}

function invalidToken(message: string): OAuthError {
  return new OAuthError(OAuthErrorCode.InvalidToken, message);
}
