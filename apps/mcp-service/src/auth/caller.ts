import type { AuthInfo } from '@modelcontextprotocol/server';
import type { Scope } from '../domain/enums.js';

/** Who is calling, as their access token says. Tools take the customer from here, never from the AI. */
export interface Caller {
  customerId: string;
  scopes: readonly Scope[];
}

/** A Caller, in the form the MCP SDK carries from the token check to the tools. */
export function toAuthInfo(
  caller: Caller,
  token: Pick<AuthInfo, 'token' | 'expiresAt' | 'resource'>,
): AuthInfo {
  return {
    ...token,
    // Tokens are made for a customer, not for an app, so there is no other client to name.
    clientId: caller.customerId,
    scopes: [...caller.scopes],
    extra: { caller },
  };
}

/** The Caller that toAuthInfo() put in. Throws without one, so no tool can ever run for nobody. */
export function callerFrom(authInfo: AuthInfo | undefined): Caller {
  const caller = authInfo?.extra?.caller as Caller | undefined;
  if (!caller) {
    throw new Error('An MCP request got past the token check without a caller');
  }
  return caller;
}
