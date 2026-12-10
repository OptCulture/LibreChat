import type { P3Identity } from './verify';

/**
 * Maps a verified P3 identity to a LibreChat user.
 *
 * Users are keyed by the stable P3 user id (`p3Id`), never by email alone. An existing account
 * with the same email is linked only when the deployment opts in and P3 vouches for the email.
 */

export interface P3User {
  _id: unknown;
  provider: string;
  email?: string;
  p3Id?: string;
}

export type ResolveErrorCode = 'account_conflict';

export type ResolveResult<U extends P3User> =
  | { ok: true; user: U; created: boolean; linked: boolean }
  | { ok: false; error: { code: ResolveErrorCode } };

export interface NewP3User {
  email: string;
  emailVerified: boolean;
  p3Id: string;
  name?: string;
  username?: string;
}

export interface ResolveDeps<U extends P3User> {
  findUser: (query: Record<string, unknown>) => Promise<U | null>;
  /**
   * Records the P3 id on an existing account that has none, invalidating cached copies of it.
   * Returns null when the account gained a P3 id concurrently.
   */
  linkUser: (user: U, p3Id: string) => Promise<U | null>;
  createUser: (user: NewP3User) => Promise<U>;
  /** Sign P3 users into an existing account with the same verified email. */
  linkByEmail: boolean;
  /** Domain for the placeholder email of P3 users whose assertion carries none. */
  emailDomain: string;
}

export const P3_PROVIDER = 'p3';

export function placeholderEmail(id: string, domain: string): string {
  return `p3-${id}@${domain}`.toLowerCase();
}

export async function resolveP3User<U extends P3User>(
  identity: P3Identity,
  deps: ResolveDeps<U>,
): Promise<ResolveResult<U>> {
  const byId = await deps.findUser({ p3Id: identity.id });
  if (byId) {
    return { ok: true, user: byId, created: false, linked: false };
  }

  const email = identity.email ?? placeholderEmail(identity.id, deps.emailDomain);
  const byEmail = await deps.findUser({ email });
  if (byEmail) {
    const canLink = deps.linkByEmail && identity.emailVerified && !byEmail.p3Id;
    if (!canLink) {
      return { ok: false, error: { code: 'account_conflict' } };
    }
    const user = await deps.linkUser(byEmail, identity.id);
    if (!user) {
      return { ok: false, error: { code: 'account_conflict' } };
    }
    return { ok: true, user, created: false, linked: true };
  }

  const user = await deps.createUser({
    email,
    emailVerified: identity.emailVerified,
    p3Id: identity.id,
    name: identity.name ?? identity.username,
    username: identity.username,
  });
  return { ok: true, user, created: true, linked: false };
}
