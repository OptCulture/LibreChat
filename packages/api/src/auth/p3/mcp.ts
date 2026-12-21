import jwt from 'jsonwebtoken';
import { createHash, timingSafeEqual } from 'crypto';
import type { TokenMethods } from '@librechat/data-schemas';
import type { FlowStateManager } from '~/flow/manager';
import { MCPTokenStorage } from '~/mcp/oauth/tokens';

/**
 * MCP access granted at P3 sign-in.
 *
 * P3 mints an access token for its MCP server alongside the SSO assertion and posts it with the
 * assertion. The assertion carries `mcp_token_hash` (base64url SHA-256 of that token), so the
 * token is bound to the verified sign-in: a token posted with someone else's assertion, or
 * altered in transit, is refused. The token is stored where an interactive MCP OAuth flow would
 * store its own, so the user is connected without a consent round trip.
 */

/**
 * Client id recorded with a sign-in grant. It has no redirect URI, so when the token expires the
 * interactive connect flow registers a real client instead of reusing this one.
 */
export const P3_MCP_CLIENT_ID = 'p3-sso';

export type GrantErrorCode = 'unbound' | 'mismatch' | 'malformed' | 'expired';

export type GrantCheck =
  | { ok: true; expiresAt: number }
  | { ok: false; error: { code: GrantErrorCode } };

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}

/** Checks that `token` is the one the assertion vouches for and is still usable. */
export function checkGrant(
  token: string,
  hash: string | undefined,
  now: number = Date.now(),
): GrantCheck {
  if (!hash) {
    return { ok: false, error: { code: 'unbound' } };
  }
  const expected = Buffer.from(hash);
  const actual = Buffer.from(hashToken(token));
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return { ok: false, error: { code: 'mismatch' } };
  }

  const claims = jwt.decode(token);
  if (!claims || typeof claims === 'string' || typeof claims.exp !== 'number') {
    return { ok: false, error: { code: 'malformed' } };
  }
  const expiresAt = claims.exp * 1000;
  if (expiresAt <= now) {
    return { ok: false, error: { code: 'expired' } };
  }
  return { ok: true, expiresAt };
}

export interface GrantDeps {
  serverName: string;
  flowManager?: Pick<FlowStateManager, 'acquireLease'>;
  db: Pick<TokenMethods, 'createToken' | 'updateToken' | 'deleteTokens' | 'findToken'>;
}

/** Stores the granted token as the user's MCP OAuth credential, replacing any earlier one. */
export async function storeGrant(
  userId: string,
  token: string,
  expiresAt: number,
  deps: GrantDeps,
): Promise<void> {
  const { serverName, flowManager, db } = deps;
  await MCPTokenStorage.storeTokens({
    flowManager,
    userId,
    serverName,
    tokens: {
      access_token: token,
      token_type: 'Bearer',
      obtained_at: Date.now(),
      expires_at: expiresAt,
    },
    createToken: db.createToken,
    updateToken: db.updateToken,
    deleteTokens: db.deleteTokens,
    findToken: db.findToken,
    clientInfo: { client_id: P3_MCP_CLIENT_ID },
    metadata: { client_source: 'configured' },
  });
}

/**
 * Connects the user to the P3 MCP server with the token posted at sign-in. Expected refusals come
 * back as a result; a storage failure throws, and the caller decides whether sign-in continues.
 */
export async function grantMcpAccess(
  userId: string,
  token: string,
  hash: string | undefined,
  deps: GrantDeps,
): Promise<GrantCheck> {
  const check = checkGrant(token, hash);
  if (!check.ok) {
    return check;
  }
  await storeGrant(userId, token, check.expiresAt, deps);
  return check;
}
