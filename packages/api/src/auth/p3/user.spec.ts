import type { NewP3User, P3User, ResolveDeps } from './user';
import type { P3Identity } from './verify';
import { resolveP3User } from './user';

interface TestUser extends P3User {
  _id: string;
}

function setup(users: TestUser[], overrides: Partial<ResolveDeps<TestUser>> = {}) {
  const created: NewP3User[] = [];
  const deps: ResolveDeps<TestUser> = {
    findUser: async (query) =>
      users.find((user) =>
        Object.entries(query).every(([key, value]) => user[key as keyof TestUser] === value),
      ) ?? null,
    linkUser: async (user, p3Id) => Object.assign(user, { p3Id }),
    createUser: async (user) => {
      created.push(user);
      return { _id: 'new', provider: 'p3', email: user.email, p3Id: user.p3Id };
    },
    linkByEmail: false,
    emailDomain: 'p3.example.local',
    ...overrides,
  };
  return { deps, created };
}

const identity: P3Identity = {
  id: '4242',
  email: 'ana@example.com',
  emailVerified: true,
  username: 'ana',
};

describe('resolveP3User', () => {
  it('finds the user by P3 id even when the email changed', async () => {
    const { deps } = setup([{ _id: 'u1', provider: 'p3', email: 'old@example.com', p3Id: '4242' }]);
    const result = await resolveP3User(identity, deps);
    expect(result).toMatchObject({ ok: true, created: false, linked: false, user: { _id: 'u1' } });
  });

  it('never matches another account by P3 id alone', async () => {
    const { deps, created } = setup([{ _id: 'u1', provider: 'local', email: 'admin@example.com' }]);
    const result = await resolveP3User({ id: '7', emailVerified: false }, deps);
    expect(result).toMatchObject({ ok: true, created: true });
    expect(created[0]).toMatchObject({ email: 'p3-7@p3.example.local', p3Id: '7' });
  });

  it('refuses an existing account with the same email unless linking is enabled', async () => {
    const { deps } = setup([{ _id: 'u1', provider: 'local', email: 'ana@example.com' }]);
    expect(await resolveP3User(identity, deps)).toEqual({
      ok: false,
      error: { code: 'account_conflict' },
    });
  });

  it('links an existing account with the same verified email when enabled', async () => {
    const users: TestUser[] = [{ _id: 'u1', provider: 'local', email: 'ana@example.com' }];
    const { deps } = setup(users, { linkByEmail: true });
    const result = await resolveP3User(identity, deps);
    expect(result).toMatchObject({ ok: true, linked: true, user: { _id: 'u1', p3Id: '4242' } });
  });

  it('reports a conflict when the account was linked concurrently', async () => {
    const { deps } = setup([{ _id: 'u1', provider: 'local', email: 'ana@example.com' }], {
      linkByEmail: true,
      linkUser: async () => null,
    });
    expect(await resolveP3User(identity, deps)).toEqual({
      ok: false,
      error: { code: 'account_conflict' },
    });
  });

  it('does not link on an unverified email', async () => {
    const { deps } = setup([{ _id: 'u1', provider: 'local', email: 'ana@example.com' }], {
      linkByEmail: true,
    });
    const result = await resolveP3User({ ...identity, emailVerified: false }, deps);
    expect(result).toEqual({ ok: false, error: { code: 'account_conflict' } });
  });

  it('does not relink an account already bound to another P3 user', async () => {
    const { deps } = setup(
      [{ _id: 'u1', provider: 'p3', email: 'ana@example.com', p3Id: '9999' }],
      { linkByEmail: true },
    );
    expect(await resolveP3User(identity, deps)).toEqual({
      ok: false,
      error: { code: 'account_conflict' },
    });
  });

  it('creates a P3 user with the asserted email', async () => {
    const { deps, created } = setup([]);
    const result = await resolveP3User(identity, deps);
    expect(result).toMatchObject({ ok: true, created: true });
    expect(created[0]).toEqual({
      email: 'ana@example.com',
      emailVerified: true,
      p3Id: '4242',
      name: 'ana',
      username: 'ana',
    });
  });
});
