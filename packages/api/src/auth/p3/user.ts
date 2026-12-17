import { logger } from '@librechat/data-schemas';
import type { P3Identity } from './verify';

/**
 * Maps a verified P3 identity to a LibreChat user.
 *
 * The LibreChat email is built from the P3 username (`<member>__org__<org>` becomes
 * `<member>.<org>@domain`); the email P3 sends is not used, since one person can be a user in
 * several P3 orgs. A user is found by P3 id, then by that username email, and created when neither
 * matches. An account found by email is signed into only if it is a P3 account of this P3 user.
 */

export interface P3User {
  _id: unknown;
  provider: string;
  email?: string;
  p3Id?: string;
}

export type ResolveErrorCode = 'account_conflict';

export type ResolveResult<U extends P3User> =
  | { ok: true; user: U; created: boolean }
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
  createUser: (user: NewP3User) => Promise<U>;
  /** Domain of the email built from the P3 username. */
  emailDomain: string;
}

export const P3_PROVIDER = 'p3';

/** P3 usernames have the form `<member>__org__<org>`. */
function parseUsername(username?: string): { member: string; org: string } | null {
  const [member, org, ...rest] = username?.toLowerCase().split('__org__') ?? [];
  return member && org && !rest.length ? { member, org } : null;
}

/** `<member>.<org>@domain` for an org username, else `p3-<id>@domain`. */
export function usernameEmail(identity: P3Identity, domain: string): string {
  const parsed = parseUsername(identity.username);
  const local = parsed ? `${parsed.member}.${parsed.org}` : '';
  return /^[a-z0-9._-]+$/.test(local)
    ? `${local}@${domain}`.toLowerCase()
    : `p3-${identity.id}@${domain}`.toLowerCase();
}

/** Why an account under the username email is not this P3 user's, or null when it is. A P3
 *  account without `p3Id` predates the field and is taken as theirs. */
function refusal(user: P3User, identity: P3Identity): string | null {
  if (user.provider !== P3_PROVIDER) {
    return `it belongs to a ${user.provider} account (${String(user._id)}), not a P3 account`;
  }
  if (user.p3Id != null && user.p3Id !== identity.id) {
    return `it belongs to account ${String(user._id)} of another P3 user (P3 id ${user.p3Id})`;
  }
  return null;
}

export async function resolveP3User<U extends P3User>(
  identity: P3Identity,
  deps: ResolveDeps<U>,
): Promise<ResolveResult<U>> {
  const who = `P3 user ${identity.id} (${identity.username ?? 'no username'})`;
  const byId = await deps.findUser({ p3Id: identity.id });
  if (byId) {
    logger.info(`[p3Login] ${who} signed in to account ${String(byId._id)}, found by P3 id`);
    return { ok: true, user: byId, created: false };
  }

  const email = usernameEmail(identity, deps.emailDomain);
  const byEmail = await deps.findUser({ email });
  if (byEmail) {
    const reason = refusal(byEmail, identity);
    if (reason) {
      logger.warn(`[p3Login] Refused ${who}: the username email ${email} is taken; ${reason}`);
      return { ok: false, error: { code: 'account_conflict' } };
    }
    logger.info(
      `[p3Login] ${who} signed in to account ${String(byEmail._id)}, found by username email ${email}`,
    );
    return { ok: true, user: byEmail, created: false };
  }

  logger.info(`[p3Login] No account for ${who}; creating one with email ${email}`);
  const user = await deps.createUser({
    email,
    emailVerified: false,
    p3Id: identity.id,
    name: identity.name ?? identity.username,
    username: identity.username,
  });
  // A concurrent sign-in can make creation return an existing account: sign in only to our own
  const reason = refusal(user, identity);
  if (reason) {
    logger.warn(
      `[p3Login] Refused ${who}: another sign-in created ${email} at the same moment; ${reason}`,
    );
    return { ok: false, error: { code: 'account_conflict' } };
  }
  logger.info(`[p3Login] Created account ${String(user._id)} for ${who}`);
  return { ok: true, user, created: true };
}
