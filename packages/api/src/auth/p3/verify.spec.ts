import jwt from 'jsonwebtoken';
import { randomUUID, generateKeyPairSync } from 'crypto';
import type { ReplayStore, KeyResolver } from './verify';
import { createAssertionVerifier } from './verify';

const ISSUER = 'https://p3.example.com/';
const AUDIENCE = 'xio';
const KID = 'p3-key-1';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });

function memoryStore(): ReplayStore {
  const map = new Map<string, unknown>();
  return {
    get: async (key) => map.get(key),
    set: async (key, value) => map.set(key, value),
  };
}

const resolveKey: KeyResolver = async (kid) => (kid === KID ? publicPem : null);

function sign(claims: Record<string, unknown> = {}, options: jwt.SignOptions = {}): string {
  return jwt.sign(
    { sub: '4242', jti: randomUUID(), email: 'Ana@Example.com', email_verified: true, ...claims },
    privateKey,
    Object.fromEntries(
      Object.entries({
        algorithm: 'RS256',
        keyid: KID,
        issuer: ISSUER,
        audience: AUDIENCE,
        expiresIn: 60,
        ...options,
      }).filter(([, value]) => value !== undefined),
    ) as jwt.SignOptions,
  );
}

function verifier(store: ReplayStore = memoryStore()) {
  return createAssertionVerifier({
    config: { issuer: ISSUER, audience: AUDIENCE },
    resolveKey,
    replayStore: store,
  });
}

describe('createAssertionVerifier', () => {
  it('accepts a valid assertion and maps its identity', async () => {
    const result = await verifier()(sign({ name: 'Ana Silva', preferred_username: 'ana' }));
    expect(result).toEqual({
      ok: true,
      identity: {
        id: '4242',
        email: 'ana@example.com',
        emailVerified: true,
        name: 'Ana Silva',
        username: 'ana',
      },
    });
  });

  it('carries the hash of the MCP token posted with the assertion', async () => {
    const result = await verifier()(sign({ mcp_token_hash: 'abc' }));
    expect(result.ok && result.identity.mcpTokenHash).toBe('abc');
  });

  it('accepts each assertion once', async () => {
    const verify = verifier();
    const token = sign();
    expect((await verify(token)).ok).toBe(true);
    expect(await verify(token)).toEqual({ ok: false, error: { code: 'replayed' } });
  });

  it('treats an email without email_verified as unverified', async () => {
    const result = await verifier()(sign({ email_verified: undefined }));
    expect(result.ok && result.identity.emailVerified).toBe(false);
  });

  it.each([
    ['a token for another audience', () => sign({}, { audience: 'other-app' }), 'wrong_audience'],
    [
      'a token from another issuer',
      () => sign({}, { issuer: 'https://evil.example/' }),
      'wrong_issuer',
    ],
    [
      'an expired token',
      () =>
        sign(
          { iat: Math.floor(Date.now() / 1000) - 180, exp: Math.floor(Date.now() / 1000) - 120 },
          { expiresIn: undefined },
        ),
      'expired',
    ],
    ['a long-lived token', () => sign({}, { expiresIn: 3600 }), 'too_old'],
    ['a token without jti', () => sign({ jti: undefined }), 'missing_claims'],
    [
      'a token signed with an unpublished key id',
      () => sign({}, { keyid: 'unknown' }),
      'unknown_key',
    ],
    [
      'a token signed by another key under the published key id',
      () =>
        jwt.sign({ sub: '1', jti: randomUUID() }, other.privateKey, {
          algorithm: 'RS256',
          keyid: KID,
          issuer: ISSUER,
          audience: AUDIENCE,
          expiresIn: 60,
        }),
      'invalid_signature',
    ],
    [
      'an HMAC token (algorithm confusion)',
      () =>
        jwt.sign({ sub: '1', jti: randomUUID() }, publicPem, {
          algorithm: 'HS256',
          keyid: KID,
          issuer: ISSUER,
          audience: AUDIENCE,
          expiresIn: 60,
        }),
      'invalid_signature',
    ],
    ['a malformed token', () => 'not-a-jwt', 'malformed'],
  ])('rejects %s', async (_label, makeToken, code) => {
    expect(await verifier()(makeToken())).toEqual({ ok: false, error: { code } });
  });

  it('does not record a rejected assertion as used', async () => {
    const store = memoryStore();
    const set = jest.spyOn(store, 'set');
    await verifier(store)(sign({}, { audience: 'other-app' }));
    expect(set).not.toHaveBeenCalled();
  });

  it('throws when the key source fails, rather than reporting a bad token', async () => {
    const verify = createAssertionVerifier({
      config: { issuer: ISSUER, audience: AUDIENCE },
      resolveKey: async () => {
        throw new Error('JWKS unreachable');
      },
      replayStore: memoryStore(),
    });
    await expect(verify(sign())).rejects.toThrow('JWKS unreachable');
  });
});
