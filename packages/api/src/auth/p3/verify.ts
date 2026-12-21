import jwt from 'jsonwebtoken';
import jwksRsa from 'jwks-rsa';
import type { JwtPayload } from 'jsonwebtoken';

/**
 * Verification of P3 SSO assertions.
 *
 * P3 (the OptCulture app that embeds Xio) issues a short-lived assertion for the signed-in user:
 * an asymmetrically signed JWT with `iss` = P3, `aud` = Xio, a unique `jti` and a lifetime of about
 * a minute. Xio verifies it against P3's published JWKS and accepts each `jti` once, the same way
 * an OIDC relying party treats an ID token.
 */

export type AssertionErrorCode =
  | 'malformed'
  | 'unknown_key'
  | 'invalid_signature'
  | 'expired'
  | 'not_yet_valid'
  | 'too_old'
  | 'wrong_issuer'
  | 'wrong_audience'
  | 'missing_claims'
  | 'replayed';

export interface P3Identity {
  /** Stable P3 user id (`sub`) */
  id: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  username?: string;
  /** base64url SHA-256 of the MCP access token P3 posted with this assertion */
  mcpTokenHash?: string;
  /** The user's P3 token for Xio's internal MCP; server-side only, never sent to the browser. */
  p3Token?: string;
}

export type AssertionResult =
  | { ok: true; identity: P3Identity }
  | { ok: false; error: { code: AssertionErrorCode } };

/** Records assertion ids until they expire; backed by the app cache (Redis when configured). */
export interface ReplayStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, ttl?: number): Promise<unknown>;
}

/** Resolves the PEM public key for a JWT `kid`; null when the issuer publishes no such key. */
export type KeyResolver = (kid: string | undefined) => Promise<string | null>;

export interface AssertionConfig {
  issuer: string;
  audience: string;
  /** Algorithms the issuer may use; symmetric algorithms are never accepted. */
  algorithms?: jwt.Algorithm[];
  /** Upper bound on `exp - iat`, so a long-lived token cannot pose as an assertion. */
  maxLifetimeSec?: number;
  clockToleranceSec?: number;
}

const DEFAULT_ALGORITHMS: jwt.Algorithm[] = ['RS256', 'RS384', 'RS512', 'ES256', 'ES384'];
const DEFAULT_MAX_LIFETIME_SEC = 300;
const DEFAULT_CLOCK_TOLERANCE_SEC = 30;

/** Key resolver backed by the issuer's JWKS endpoint, with caching and refetch rate limiting. */
export function createJwksKeyResolver(jwksUri: string): KeyResolver {
  const client = jwksRsa({
    jwksUri,
    cache: true,
    cacheMaxAge: 10 * 60 * 1000,
    rateLimit: true,
    jwksRequestsPerMinute: 10,
  });

  return async (kid) => {
    try {
      const key = await client.getSigningKey(kid);
      return key.getPublicKey();
    } catch (error) {
      if (error instanceof jwksRsa.SigningKeyNotFoundError) {
        return null;
      }
      throw error;
    }
  };
}

function mapVerifyError(error: unknown): AssertionErrorCode {
  if (error instanceof jwt.TokenExpiredError) {
    return 'expired';
  }
  if (error instanceof jwt.NotBeforeError) {
    return 'not_yet_valid';
  }
  const message = error instanceof Error ? error.message : '';
  if (message.startsWith('jwt issuer invalid')) {
    return 'wrong_issuer';
  }
  if (message.startsWith('jwt audience invalid')) {
    return 'wrong_audience';
  }
  if (message === 'jwt malformed' || message === 'invalid token') {
    return 'malformed';
  }
  return 'invalid_signature';
}

function toIdentity(claims: JwtPayload): P3Identity {
  const email =
    typeof claims.email === 'string' && claims.email.includes('@')
      ? claims.email.trim().toLowerCase()
      : undefined;
  return {
    id: String(claims.sub),
    email,
    emailVerified: email != null && claims.email_verified === true,
    name: typeof claims.name === 'string' ? claims.name : undefined,
    username: typeof claims.preferred_username === 'string' ? claims.preferred_username : undefined,
    mcpTokenHash: typeof claims.mcp_token_hash === 'string' ? claims.mcp_token_hash : undefined,
    p3Token:
      typeof claims.p3_token === 'string' &&
      claims.p3_token.length > 0 &&
      claims.p3_token.length < 8192
        ? claims.p3_token
        : undefined,
  };
}

/**
 * Builds the verifier. Expected rejections come back as `{ ok: false }` with a stable code;
 * operational failures (JWKS unreachable, cache down) throw.
 */
export function createAssertionVerifier(deps: {
  config: AssertionConfig;
  resolveKey: KeyResolver;
  replayStore: ReplayStore;
}): (token: string) => Promise<AssertionResult> {
  const { config, resolveKey, replayStore } = deps;
  const algorithms = config.algorithms ?? DEFAULT_ALGORITHMS;
  const maxLifetime = config.maxLifetimeSec ?? DEFAULT_MAX_LIFETIME_SEC;
  const tolerance = config.clockToleranceSec ?? DEFAULT_CLOCK_TOLERANCE_SEC;

  return async (token) => {
    const decoded = jwt.decode(token, { complete: true });
    if (!decoded || typeof decoded.payload === 'string') {
      return { ok: false, error: { code: 'malformed' } };
    }
    if (!algorithms.includes(decoded.header.alg as jwt.Algorithm)) {
      return { ok: false, error: { code: 'invalid_signature' } };
    }

    const key = await resolveKey(decoded.header.kid);
    if (!key) {
      return { ok: false, error: { code: 'unknown_key' } };
    }

    let claims: JwtPayload;
    try {
      claims = jwt.verify(token, key, {
        algorithms,
        issuer: config.issuer,
        audience: config.audience,
        clockTolerance: tolerance,
      }) as JwtPayload;
    } catch (error) {
      return { ok: false, error: { code: mapVerifyError(error) } };
    }

    const { sub, jti, iat, exp } = claims;
    if (
      !sub ||
      typeof jti !== 'string' ||
      !jti ||
      typeof iat !== 'number' ||
      typeof exp !== 'number'
    ) {
      return { ok: false, error: { code: 'missing_claims' } };
    }
    if (exp - iat > maxLifetime) {
      return { ok: false, error: { code: 'too_old' } };
    }

    const replayKey = `jti:${jti}`;
    if (await replayStore.get(replayKey)) {
      return { ok: false, error: { code: 'replayed' } };
    }
    const ttl = Math.max((exp + tolerance) * 1000 - Date.now(), 1000);
    await replayStore.set(replayKey, true, ttl);

    return { ok: true, identity: toIdentity(claims) };
  };
}
