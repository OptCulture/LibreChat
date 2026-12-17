import { logger } from '@librechat/data-schemas';
import type { NewP3User, P3User, ResolveDeps } from './user';
import type { P3Identity } from './verify';
import { resolveP3User } from './user';

jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn() },
}));

beforeEach(() => jest.clearAllMocks());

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
    createUser: async (user) => {
      created.push(user);
      const record = { _id: `new-${created.length}`, provider: 'p3', ...user };
      users.push(record);
      return record;
    },
    emailDomain: 'p3.example.local',
    ...overrides,
  };
  return { deps, created };
}

const member: P3Identity = {
  id: '1',
  email: 'alex@example.com',
  emailVerified: true,
  name: 'Alex',
  username: 'Alex__org__Acme',
};
const colleague: P3Identity = {
  id: '2',
  email: 'alex@example.com',
  emailVerified: false,
  username: 'Sam__org__Acme',
};

describe('resolveP3User', () => {
  it('creates the user under the email built from the username, not the one P3 sends', async () => {
    const { deps, created } = setup([]);
    const result = await resolveP3User(member, deps);
    expect(result).toMatchObject({ ok: true, created: true });
    expect(logger.info).toHaveBeenCalledWith(
      '[p3Login] Created account new-1 for P3 user 1 (Alex__org__Acme)',
    );
    expect(created[0]).toEqual({
      email: 'alex.acme@p3.example.local',
      emailVerified: false,
      p3Id: '1',
      name: 'Alex',
      username: 'Alex__org__Acme',
    });
  });

  it('gives each person in an org their own account, even with a shared P3 email', async () => {
    const { deps, created } = setup([]);
    await resolveP3User(member, deps);
    await resolveP3User(colleague, deps);
    expect(created.map((user) => user.email)).toEqual([
      'alex.acme@p3.example.local',
      'sam.acme@p3.example.local',
    ]);
  });

  it('gives the same person a separate account in each org', async () => {
    const { deps, created } = setup([]);
    await resolveP3User(member, deps);
    await resolveP3User({ ...member, id: '3', username: 'Alex__org__Globex' }, deps);
    expect(created.map((user) => user.email)).toEqual([
      'alex.acme@p3.example.local',
      'alex.globex@p3.example.local',
    ]);
  });

  it('falls back to the P3 id for a username without an org', async () => {
    const { deps, created } = setup([]);
    await resolveP3User({ id: '7', emailVerified: false, username: 'ana' }, deps);
    expect(created[0].email).toBe('p3-7@p3.example.local');
  });

  it('finds the user by P3 id even when the username changed', async () => {
    const { deps, created } = setup([
      { _id: 'u1', provider: 'p3', email: 'old.acme@p3.example.local', p3Id: '1' },
    ]);
    const result = await resolveP3User(member, deps);
    expect(result).toMatchObject({ ok: true, created: false, user: { _id: 'u1' } });
    expect(created).toHaveLength(0);
  });

  it('finds a P3 account by the username email when it has no P3 id', async () => {
    const { deps, created } = setup([
      { _id: 'u1', provider: 'p3', email: 'alex.acme@p3.example.local' },
    ]);
    const result = await resolveP3User(member, deps);
    expect(result).toMatchObject({ ok: true, created: false, user: { _id: 'u1' } });
    expect(created).toHaveLength(0);
    expect(logger.info).toHaveBeenCalledWith(
      '[p3Login] P3 user 1 (Alex__org__Acme) signed in to account u1, found by username email alex.acme@p3.example.local',
    );
  });

  it('refuses an account under the username email that belongs to another P3 user', async () => {
    const { deps, created } = setup([
      { _id: 'u1', provider: 'p3', email: 'alex.acme@p3.example.local', p3Id: '9' },
    ]);
    expect(await resolveP3User(member, deps)).toEqual({
      ok: false,
      error: { code: 'account_conflict' },
    });
    expect(created).toHaveLength(0);
    expect(logger.warn).toHaveBeenCalledWith(
      '[p3Login] Refused P3 user 1 (Alex__org__Acme): the username email alex.acme@p3.example.local is taken; it belongs to account u1 of another P3 user (P3 id 9)',
    );
  });

  it('refuses a non-P3 account under the username email', async () => {
    const { deps, created } = setup([
      { _id: 'u1', provider: 'local', email: 'alex.acme@p3.example.local' },
    ]);
    expect(await resolveP3User(member, deps)).toEqual({
      ok: false,
      error: { code: 'account_conflict' },
    });
    expect(created).toHaveLength(0);
    expect(logger.warn).toHaveBeenCalledWith(
      '[p3Login] Refused P3 user 1 (Alex__org__Acme): the username email alex.acme@p3.example.local is taken; it belongs to a local account (u1), not a P3 account',
    );
  });

  it('refuses when creation returns another P3 user’s account', async () => {
    const other: TestUser = {
      _id: 'u1',
      provider: 'p3',
      email: 'alex.acme@p3.example.local',
      p3Id: '9',
    };
    const { deps } = setup([], { createUser: async () => other });
    expect(await resolveP3User(member, deps)).toEqual({
      ok: false,
      error: { code: 'account_conflict' },
    });
    expect(logger.warn).toHaveBeenCalledWith(
      '[p3Login] Refused P3 user 1 (Alex__org__Acme): another sign-in created alex.acme@p3.example.local at the same moment; it belongs to account u1 of another P3 user (P3 id 9)',
    );
  });
});
