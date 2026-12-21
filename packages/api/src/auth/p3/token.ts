/**
 * Per-user store for the P3 token that P3 hands over inside the SSO assertion.
 *
 * The token lets Xio's internal MCP act as the signed-in P3 user. It is kept server-side only
 * (app cache, Redis when configured), keyed by the Xio user id, and expires with the token.
 */

export interface P3TokenStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, ttl?: number): Promise<unknown>;
}

const DEFAULT_TTL_MS = 23 * 60 * 60 * 1000;
const EXPIRY_BUFFER_MS = 60 * 1000;

const keyFor = (userId: string) => `p3tok:${userId}`;

/** Milliseconds until the token's own `exp` (less a buffer); a default when it has none. */
export function p3TokenTtlMs(token: string, now: number = Date.now()): number {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    if (typeof payload.exp === 'number') {
      return Math.max(payload.exp * 1000 - now - EXPIRY_BUFFER_MS, 0);
    }
  } catch {
    /* fall through to the default */
  }
  return DEFAULT_TTL_MS;
}

export async function saveP3Token(
  store: P3TokenStore,
  userId: string,
  token: string,
): Promise<void> {
  const ttl = p3TokenTtlMs(token);
  if (ttl <= 0) {
    return;
  }
  await store.set(keyFor(userId), token, ttl);
}

export async function loadP3Token(
  store: P3TokenStore,
  userId: string,
): Promise<string | undefined> {
  const value = await store.get(keyFor(userId));
  return typeof value === 'string' && value ? value : undefined;
}
