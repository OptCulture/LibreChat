import { createHash, createHmac, randomBytes } from 'crypto';

/**
 * Signed approvals for the OptCulture MCP's Draft-only guard.
 *
 * The MCP (oc-mcp `common/approval.py`) refuses to activate a campaign or send a test message unless
 * the call carries a token made here, after the user clicked Approve on that exact draft. The model
 * never has the secret, so it cannot make one. This file mirrors `issue_approval` and `draft_hash`
 * from that module and must stay in step with it.
 *
 * Token: `<payload>.<signature>`, both base64url. Payload JSON `{uid, tool, sha, exp, jti}`;
 * signature is HMAC-SHA256 of the payload bytes with the shared secret `MCP_APPROVAL_SECRET`.
 */

export const MAX_APPROVAL_TTL_SECONDS = 900;
const DEFAULT_TTL_SECONDS = 600;

/** Tools the MCP guards; anything else is refused here so the endpoint is not a general signer. */
export const APPROVABLE_TOOLS = [
  'schedule_email_campaign',
  'send_campaign_test',
  'send_test_message',
] as const;

/** Fields that differ between the reviewed draft and what is finally sent. Same as `_NOT_HASHED` in the MCP. */
const NOT_HASHED = new Set(['status', 'approval', 'createdDate', 'modifiedDate']);

/** Sorted keys at every level, no whitespace, non-ASCII kept as-is: Python's `json.dumps(sort_keys, separators=(',', ':'), ensure_ascii=False)`. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.keys(value as Record<string, unknown>)
      .sort()
      .map(
        (key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`,
      );
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

export function draftHash(body: Record<string, unknown>): string {
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (!NOT_HASHED.has(key)) {
      kept[key] = value;
    }
  }
  return createHash('sha256').update(canonicalJson(kept), 'utf8').digest('hex');
}

export function issueApproval(params: {
  secret: string;
  userId: number;
  tool: string;
  body: Record<string, unknown>;
  ttlSeconds?: number;
  now?: number;
  jti?: string;
}): string {
  const { secret, userId, tool, body, now = Date.now() / 1000 } = params;
  const ttl = Math.min(params.ttlSeconds ?? DEFAULT_TTL_SECONDS, MAX_APPROVAL_TTL_SECONDS);
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      tool,
      sha: draftHash(body),
      exp: Math.floor(now + ttl),
      jti: params.jti ?? randomBytes(12).toString('base64url'),
    }),
    'utf8',
  );
  const signature = createHmac('sha256', secret).update(payload).digest();
  return `${payload.toString('base64url')}.${signature.toString('base64url')}`;
}
