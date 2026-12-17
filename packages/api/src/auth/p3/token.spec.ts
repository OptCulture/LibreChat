import { loadP3Token, p3TokenTtlMs, saveP3Token } from './token';

const makeStore = () => {
  const data = new Map<string, { value: unknown; ttl?: number }>();
  return {
    data,
    get: async (key: string) => data.get(key)?.value,
    set: async (key: string, value: unknown, ttl?: number) => void data.set(key, { value, ttl }),
  };
};

const jwtWithExp = (exp: number) =>
  `h.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.s`;

describe('p3 token store', () => {
  it('derives the TTL from the token exp, less a minute', () => {
    const now = 1_000_000;
    expect(p3TokenTtlMs(jwtWithExp(now / 1000 + 3600), now)).toBe(3_600_000 - 60_000);
  });

  it('falls back to a default TTL for a token without exp', () => {
    expect(p3TokenTtlMs('not-a-jwt')).toBe(23 * 60 * 60 * 1000);
  });

  it('round-trips a token per user and skips an expired one', async () => {
    const store = makeStore();
    const live = jwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    await saveP3Token(store, 'u1', live);
    expect(await loadP3Token(store, 'u1')).toBe(live);
    expect(await loadP3Token(store, 'u2')).toBeUndefined();

    await saveP3Token(store, 'u3', jwtWithExp(1));
    expect(await loadP3Token(store, 'u3')).toBeUndefined();
  });
});
