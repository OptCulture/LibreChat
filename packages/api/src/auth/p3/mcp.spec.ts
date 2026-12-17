import './creds.helper';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createMethods, createModels } from '@librechat/data-schemas';
import { checkGrant, hashToken, storeGrant, grantMcpAccess, P3_MCP_CLIENT_ID } from './mcp';
import { MCPTokenStorage } from '~/mcp/oauth/tokens';

const SERVER = 'optculture';

let mongoServer: MongoMemoryServer;
let methods: ReturnType<typeof createMethods>;

const mint = (expiresIn: number) =>
  jwt.sign({ userId: 1153, authority: ['VIEW_CAMPAIGNS'] }, 'secret', { expiresIn });

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  createModels(mongoose);
  methods = createMethods(mongoose);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe('checkGrant', () => {
  it('accepts the token the assertion vouches for', () => {
    const token = mint(600);
    const result = checkGrant(token, hashToken(token));
    expect(result.ok).toBe(true);
    expect(result.ok && result.expiresAt).toBe((jwt.decode(token) as { exp: number }).exp * 1000);
  });

  it('refuses a token when the assertion carries no hash', () => {
    expect(checkGrant(mint(600), undefined)).toEqual({ ok: false, error: { code: 'unbound' } });
  });

  it('refuses a token that is not the one the assertion vouches for', () => {
    expect(checkGrant(mint(600), hashToken(mint(601)))).toEqual({
      ok: false,
      error: { code: 'mismatch' },
    });
  });

  it('refuses a vouched token that is not a JWT', () => {
    expect(checkGrant('opaque', hashToken('opaque'))).toEqual({
      ok: false,
      error: { code: 'malformed' },
    });
  });

  it('refuses an expired token', () => {
    const token = mint(-10);
    expect(checkGrant(token, hashToken(token))).toEqual({
      ok: false,
      error: { code: 'expired' },
    });
  });
});

describe('storeGrant', () => {
  const db = () => ({
    createToken: methods.createToken,
    updateToken: methods.updateToken,
    deleteTokens: methods.deleteTokens,
    findToken: methods.findToken,
  });

  it('stores the token so the MCP connection loads it as a valid credential', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const token = mint(3600);
    const expiresAt = (jwt.decode(token) as { exp: number }).exp * 1000;

    await storeGrant(userId, token, expiresAt, { serverName: SERVER, db: db() });

    const tokens = await MCPTokenStorage.getTokens({
      userId,
      serverName: SERVER,
      findToken: methods.findToken,
    });
    expect(tokens?.access_token).toBe(token);
    expect(tokens?.refresh_token).toBeUndefined();
    expect(Math.abs((tokens?.expires_at ?? 0) - expiresAt)).toBeLessThan(1000);
  });

  it('records a client the interactive flow will not reuse', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const token = mint(3600);
    await storeGrant(userId, token, Date.now() + 3600_000, { serverName: SERVER, db: db() });

    const client = await MCPTokenStorage.getClientInfoAndMetadata({
      userId,
      serverName: SERVER,
      findToken: methods.findToken,
    });
    expect(client?.clientInfo.client_id).toBe(P3_MCP_CLIENT_ID);
    expect(client?.clientInfo).not.toHaveProperty('redirect_uris');
    expect(client?.clientMetadata.client_source).toBe('configured');
  });

  it('replaces the token from an earlier sign-in', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const first = mint(3600);
    const second = mint(7200);
    await storeGrant(userId, first, Date.now() + 3600_000, { serverName: SERVER, db: db() });
    await storeGrant(userId, second, Date.now() + 7200_000, { serverName: SERVER, db: db() });

    const tokens = await MCPTokenStorage.getTokens({
      userId,
      serverName: SERVER,
      findToken: methods.findToken,
    });
    expect(tokens?.access_token).toBe(second);
  });
});

describe('grantMcpAccess', () => {
  const deps = () => ({
    serverName: SERVER,
    db: {
      createToken: methods.createToken,
      updateToken: methods.updateToken,
      deleteTokens: methods.deleteTokens,
      findToken: methods.findToken,
    },
  });

  it('stores nothing for a token the assertion does not vouch for', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const result = await grantMcpAccess(userId, mint(3600), hashToken(mint(10)), deps());

    expect(result).toEqual({ ok: false, error: { code: 'mismatch' } });
    expect(
      await methods.findToken({ userId, type: 'mcp_oauth', identifier: `mcp:${SERVER}` }),
    ).toBeNull();
  });

  it('stores a vouched token', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const token = mint(3600);
    const result = await grantMcpAccess(userId, token, hashToken(token), deps());

    expect(result.ok).toBe(true);
    const tokens = await MCPTokenStorage.getTokens({
      userId,
      serverName: SERVER,
      findToken: methods.findToken,
    });
    expect(tokens?.access_token).toBe(token);
  });
});
