import { createHash, createHmac } from 'crypto';
import { draftHash, issueApproval, MAX_APPROVAL_TTL_SECONDS } from './approval';

const decode = (token: string) => {
  const [payload, signature] = token.split('.');
  return {
    payload: JSON.parse(Buffer.from(payload, 'base64url').toString()),
    payloadText: payload,
    signature,
  };
};

describe('P3 approval tokens', () => {
  it('hashes the draft without status, approval and dates, key order independent', () => {
    const a = draftHash({
      b: 1,
      a: { y: 2, x: 1 },
      status: 'Active',
      approval: 'x',
      createdDate: 'd',
    });
    const b = draftHash({ a: { x: 1, y: 2 }, b: 1, status: 'Draft' });
    expect(a).toBe(b);
    expect(draftHash({ a: 1, b: 2 })).not.toBe(draftHash({ a: 1, b: 3 }));
  });

  it('matches the MCP reference hash for a non-ASCII draft', () => {
    /** Computed with oc-mcp common/approval.py draft_hash({"subject": "Wintér 😀", "ids": [2, 1]}) */
    expect(draftHash({ subject: 'Wintér 😀', ids: [2, 1] })).toBe(
      createHash('sha256').update('{"ids":[2,1],"subject":"Wintér 😀"}', 'utf8').digest('hex'),
    );
  });

  it('signs the payload with the shared secret and binds user, tool and draft', () => {
    const token = issueApproval({
      secret: 's3cret',
      userId: 42,
      tool: 'schedule_email_campaign',
      body: { campaignName: 'x' },
      now: 1000,
      jti: 'j1',
    });
    const { payload, payloadText, signature } = decode(token);
    expect(payload).toEqual({
      uid: 42,
      tool: 'schedule_email_campaign',
      sha: draftHash({ campaignName: 'x' }),
      exp: 1600,
      jti: 'j1',
    });
    const expected = createHmac('sha256', 's3cret')
      .update(Buffer.from(payloadText, 'base64url'))
      .digest('base64url');
    expect(signature).toBe(expected);
  });

  it('never lives longer than the MCP accepts', () => {
    const token = issueApproval({
      secret: 's',
      userId: 1,
      tool: 't',
      body: {},
      now: 0,
      ttlSeconds: 99999,
    });
    expect(decode(token).payload.exp).toBe(MAX_APPROVAL_TTL_SECONDS);
  });
});
