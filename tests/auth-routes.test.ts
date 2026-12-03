import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { buildApp } from '../src/v1/app.js';
import { hashPassword, PasswordPolicyError } from '../src/v1/authService.js';
import type {
  ApiDatabase,
  ErpIntegrationRecord,
  TenantContext
} from '../src/v1/database.js';
import type {
  AuthSessionRecord,
  AuthSessionSummary,
  AuthUser,
  RefreshTokenRecord
} from '../src/v1/authService.js';

const secret = 'test-secret-with-at-least-thirty-two-characters';
const tenantId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

type AuthDatabaseOptions = {
  integration?: ErpIntegrationRecord;
  upsertSgpClientIdentity?: (input: {
    tenantId: string;
    name: string;
    email: string;
    passwordHash: string;
    contractIds: string[];
    centralCredentialsEncrypted: unknown;
  }) => AuthUser | null;
};

function createAuthDatabase(user: AuthUser, options: AuthDatabaseOptions = {}): ApiDatabase {
  const sessions = new Map<string, AuthSessionRecord & { expiresAt: Date; createdAt: Date }>();
  const tokens = new Map<string, RefreshTokenRecord>();

  function revokeFamily(sessionId: string, at: Date) {
    const session = sessions.get(sessionId);
    if (session) session.revokedAt = at;
    for (const token of tokens.values()) {
      if (token.sessionId === sessionId && !token.revokedAt) token.revokedAt = at;
    }
  }

  return {
    async findUserForAuth(email, tenantSlug) {
      return email === user.email && (!tenantSlug || tenantSlug === 'net-vip') ? user : null;
    },
    async createAuthSession({ userId, tenantId: activeTenantId, refreshTokenHash, refreshTokenExpiresAt }) {
      const id = randomUUID();
      const now = new Date();
      const session: AuthSessionRecord & { expiresAt: Date; createdAt: Date } = {
        id,
        userId,
        tenantId: activeTenantId,
        revokedAt: null,
        expiresAt: refreshTokenExpiresAt,
        createdAt: now,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          tenantId: user.tenantId,
          active: user.active,
          tenantStatus: user.tenantStatus
        }
      };
      sessions.set(id, session);
      tokens.set(refreshTokenHash, {
        id: randomUUID(),
        sessionId: id,
        expiresAt: refreshTokenExpiresAt,
        usedAt: null,
        revokedAt: null,
        session
      });
      return { id };
    },
    async findActiveSession(sessionId, userId) {
      const session = sessions.get(sessionId);
      if (
        !session
        || session.userId !== userId
        || session.revokedAt
        || session.expiresAt <= new Date()
        || !session.user.active
      ) return null;
      return session;
    },
    async findRefreshToken(tokenHash) {
      return tokens.get(tokenHash) || null;
    },
    async rotateRefreshToken({ tokenId, sessionId, refreshTokenHash, refreshTokenExpiresAt }) {
      const token = [...tokens.values()].find((item) => item.id === tokenId);
      const session = sessions.get(sessionId);
      if (!token || !session || token.sessionId !== sessionId || session.revokedAt) return 'invalid';
      if (token.usedAt || token.revokedAt) {
        revokeFamily(sessionId, new Date());
        return 'reused';
      }
      if (token.expiresAt <= new Date()) return 'invalid';
      token.usedAt = new Date();
      session.expiresAt = refreshTokenExpiresAt;
      tokens.set(refreshTokenHash, {
        id: randomUUID(),
        sessionId,
        expiresAt: refreshTokenExpiresAt,
        usedAt: null,
        revokedAt: null,
        session
      });
      return 'rotated';
    },
    async revokeSession(sessionId, userId) {
      const session = sessions.get(sessionId);
      if (!session || session.userId !== userId || session.revokedAt) return false;
      revokeFamily(sessionId, new Date());
      return true;
    },
    async revokeAllSessions(userId) {
      for (const session of sessions.values()) {
        if (session.userId === userId && !session.revokedAt) revokeFamily(session.id, new Date());
      }
    },
    async listActiveSessions(userId): Promise<AuthSessionSummary[]> {
      return [...sessions.values()]
        .filter((session) => session.userId === userId && !session.revokedAt && session.expiresAt > new Date())
        .map(({ id, createdAt, expiresAt }) => ({ id, createdAt, expiresAt }));
    },
    async findTenantById(id): Promise<TenantContext | null> {
      return id === tenantId ? { id, name: 'Net Vip', status: 'ACTIVE' } : null;
    },
    async findActiveTenantBySlug(slug): Promise<TenantContext | null> {
      return slug === 'net-vip' ? { id: tenantId, name: 'Net Vip', status: 'ACTIVE' } : null;
    },
    async upsertSgpClientIdentity(input) {
      return options.upsertSgpClientIdentity?.(input) ?? null;
    },
    async getClientSgpCentralCredentials() {
      return null;
    },
    async listTenants() {
      return { items: [], total: 0 };
    },
    async listPublicProviders() {
      return [];
    },
    async createTenantWithAdmin() {
      throw new Error('Not implemented by auth test fixture.');
    },
    async updateTenantStatus() {
      return null;
    },
    async listTenantAdminUsers() {
      return { items: [], total: 0 };
    },
    async createTenantAdminUser() {
      throw new Error('Not implemented by auth test fixture.');
    },
    async updateTenantAdminUser() {
      return null;
    },
    async listTenantClients() {
      return { items: [], total: 0 };
    },
    async createTenantClient() {
      throw new Error('Not implemented by auth test fixture.');
    },
    async updateTenantClientMapping() {
      return null;
    },
    async updateTenantClientStatus() {
      return null;
    },
    async findTenantClient() {
      return null;
    },
    async recordClientDataAccess() {},
    async listTenantNotifications() {
      return { items: [], total: 0 };
    },
    async createTenantNotification() {
      return null;
    },
    async updateTenantNotificationStatus() {
      return null;
    },
    async deleteTenantNotification() {
      return false;
    },
    async listClientNotifications() {
      return [];
    },
    async markClientNotificationRead() {
      return false;
    },
    async listTenantMaintenance() {
      return { items: [], total: 0 };
    },
    async createTenantMaintenance() {
      return null;
    },
    async updateTenantMaintenance() {
      return null;
    },
    async deleteTenantMaintenance() {
      return false;
    },
    async listClientMaintenance() {
      return [];
    },
    async getClientChatHistory() {
      return { conversation: null, messages: [] };
    },
    async listTenantChatConversations() {
      return { items: [], total: 0 };
    },
    async findTenantChatConversation() {
      return null;
    },
    async listTenantChatMessages() {
      return [];
    },
    async createClientChatMessage() {
      throw new Error('Not expected in this test.');
    },
    async createStaffChatMessage() {
      return null;
    },
    async updateChatConversationStatus() {
      return null;
    },
    async getPublicAppConfiguration() {
      return null;
    },
    async getTenantAppConfiguration() {
      return null;
    },
    async updateTenantAppConfiguration() {
      return null;
    },
    async updateTenantFeature({ key, enabled }) {
      return { key, enabled };
    },
    async listTenantBanners() {
      return [];
    },
    async createTenantBanner() {
      throw new Error('Not implemented by auth test fixture.');
    },
    async updateTenantBanner() {
      return null;
    },
    async deleteTenantBanner() {
      return false;
    },
    async getTenantErpIntegration() {
      return options.integration ?? null;
    },
    async saveTenantErpIntegration() {
      return null;
    },
    async recordTenantErpIntegrationTest() {
      return null;
    },
    async checkConnection() {},
    async disconnect() {}
  };
}

async function createApp(userOverrides: Partial<AuthUser> = {}, databaseOptions: AuthDatabaseOptions = {}) {
  const user: AuthUser = {
    id: 'user-a',
    email: 'client@example.com',
    name: 'Test Client',
    passwordHash: await hashPassword('a-secure-test-password'),
    role: 'TENANT_ADMIN',
    tenantId,
    active: true,
    tenantStatus: 'ACTIVE',
    ...userOverrides
  };
  const app = buildApp({
    database: createAuthDatabase(user, databaseOptions),
    jwtSecret: secret,
    logger: false
  });
  await app.ready();
  return app;
}

test('password policy accepts 8 characters and rejects shorter passwords', async () => {
  await assert.doesNotReject(() => hashPassword('Abc123!x'));
  assert.throws(() => hashPassword('Abc123!'), PasswordPolicyError);
});

test('Central SGP login authenticates with CPF/CNPJ and stores only an internal identity', async (t) => {
  const previousKey = process.env.INTEGRATION_ENCRYPTION_KEY;
  process.env.INTEGRATION_ENCRYPTION_KEY = 'a'.repeat(64);
  t.after(() => {
    if (previousKey === undefined) delete process.env.INTEGRATION_ENCRYPTION_KEY;
    else process.env.INTEGRATION_ENCRYPTION_KEY = previousKey;
  });

  const { encryptCredentials } = await import('../src/v1/erp/credentialEncryption.js');
  const integration: ErpIntegrationRecord = {
    id: 'erp-integration',
    provider: 'sgp',
    credentialsEncrypted: encryptCredentials({
      server: 'https://api.sgp.net.br',
      app: 'provider-app',
      token: 'provider-token'
    }),
    settings: {},
    status: 'connected',
    lastCheckedAt: null
  };
  let savedIdentity: Parameters<NonNullable<AuthDatabaseOptions['upsertSgpClientIdentity']>>[0] | null = null;
  const app = await createApp({}, {
    integration,
    upsertSgpClientIdentity(input) {
      savedIdentity = input;
      return {
        id: 'sgp-client-user',
        email: input.email,
        name: input.name,
        passwordHash: input.passwordHash,
        role: 'CLIENT',
        tenantId: input.tenantId,
        active: true,
        tenantStatus: 'ACTIVE'
      };
    }
  });
  t.after(() => app.close());

  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    assert.equal(String(input), 'https://api.sgp.net.br/api/central/contratos');
    const form = new URLSearchParams(String(init?.body));
    assert.equal(form.get('cpfcnpj'), '12345678901');
    assert.equal(form.get('senha'), 'central-password');
    assert.equal(form.has('app'), false);
    assert.equal(form.has('token'), false);
    return new Response(JSON.stringify({
      auth: true,
      contratos: [
        { contrato: 306, razaosocial: 'Cliente de teste' },
        { contrato: 308, razaosocial: 'Cliente de teste' }
      ]
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  });

  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/client-login',
    payload: {
      cpfcnpj: '123.456.789-01',
      password: 'central-password',
      tenantSlug: 'net-vip'
    }
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data.user.name, 'Cliente de teste');
  assert.deepEqual(savedIdentity?.contractIds, ['306', '308']);
  assert.equal(savedIdentity?.email.endsWith('@client.invalid'), true);
  assert.equal(JSON.stringify(response.json()).includes('central-password'), false);
});

test('login issues a short-lived access token and an opaque refresh token', async (t) => {
  const app = await createApp();
  t.after(() => app.close());

  const login = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email: 'CLIENT@example.com', password: 'a-secure-test-password', tenantSlug: 'net-vip' }
  });

  assert.equal(login.statusCode, 200);
  const payload = login.json().data;
  assert.ok(payload.accessToken);
  assert.ok(payload.refreshToken);
  assert.notEqual(payload.accessToken, payload.refreshToken);
  assert.equal(payload.expiresIn, 900);
  assert.deepEqual(payload.user, {
    id: 'user-a',
    name: 'Test Client',
    email: 'client@example.com',
    role: 'TENANT_ADMIN',
    tenantId
  });
  assert.equal(JSON.stringify(payload).includes('passwordHash'), false);

  const profile = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/me',
    headers: { authorization: `Bearer ${payload.accessToken}` }
  });
  assert.equal(profile.statusCode, 200);
  assert.equal(profile.json().data.user.email, 'client@example.com');
});

test('login rejects an email when the supplied tenant slug does not match', async (t) => {
  const app = await createApp();
  t.after(() => app.close());

  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: {
      email: 'client@example.com',
      password: 'a-secure-test-password',
      tenantSlug: 'another-provider'
    }
  });
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().error.code, 'INVALID_CREDENTIALS');
});

test('email login is no longer available to client accounts', async (t) => {
  const app = await createApp({ role: 'CLIENT' });
  t.after(() => app.close());

  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email: 'client@example.com', password: 'a-secure-test-password', tenantSlug: 'net-vip' }
  });

  assert.equal(response.statusCode, 401);
  assert.equal(response.json().error.code, 'INVALID_CREDENTIALS');
});

test('login gives the same credential error for unknown users and bad passwords', async (t) => {
  const app = await createApp();
  t.after(() => app.close());

  const unknown = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email: 'unknown@example.com', password: 'a-secure-test-password' }
  });
  const incorrect = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email: 'client@example.com', password: 'incorrect-password' }
  });

  assert.equal(unknown.statusCode, 401);
  assert.equal(incorrect.statusCode, 401);
  assert.equal(unknown.json().error.code, 'INVALID_CREDENTIALS');
  assert.equal(incorrect.json().error.code, 'INVALID_CREDENTIALS');
});

test('login rejects inactive accounts and unavailable tenants', async (t) => {
  const inactiveApp = await createApp({ active: false });
  const suspendedTenantApp = await createApp({ tenantStatus: 'SUSPENDED' });
  t.after(async () => {
    await inactiveApp.close();
    await suspendedTenantApp.close();
  });

  for (const app of [inactiveApp, suspendedTenantApp]) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'client@example.com', password: 'a-secure-test-password' }
    });
    assert.equal(response.statusCode, 401);
    assert.equal(response.json().error.code, 'INVALID_CREDENTIALS');
  }
});

test('refresh rotates tokens and reuse revokes the session family', async (t) => {
  const app = await createApp();
  t.after(() => app.close());

  const login = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email: 'client@example.com', password: 'a-secure-test-password' }
  });
  const initial = login.json().data;

  const refreshed = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/refresh',
    payload: { refreshToken: initial.refreshToken }
  });
  assert.equal(refreshed.statusCode, 200);
  const rotated = refreshed.json().data;
  assert.notEqual(rotated.refreshToken, initial.refreshToken);

  const replay = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/refresh',
    payload: { refreshToken: initial.refreshToken }
  });
  assert.equal(replay.statusCode, 401);
  assert.equal(replay.json().error.code, 'REFRESH_TOKEN_REUSED');

  const profile = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/me',
    headers: { authorization: `Bearer ${rotated.accessToken}` }
  });
  assert.equal(profile.statusCode, 401);
  assert.equal(profile.json().error.code, 'SESSION_INVALID');
});

test('logout revokes the access and refresh tokens for that device', async (t) => {
  const app = await createApp();
  t.after(() => app.close());

  const login = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email: 'client@example.com', password: 'a-secure-test-password' }
  });
  const tokens = login.json().data;
  const logout = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/logout',
    headers: { authorization: `Bearer ${tokens.accessToken}` }
  });
  assert.equal(logout.statusCode, 200);

  const refresh = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/refresh',
    payload: { refreshToken: tokens.refreshToken }
  });
  assert.equal(refresh.statusCode, 401);

  const profile = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/me',
    headers: { authorization: `Bearer ${tokens.accessToken}` }
  });
  assert.equal(profile.statusCode, 401);
});

test('session management is restricted to the authenticated user', async (t) => {
  const app = await createApp();
  t.after(() => app.close());

  const firstLogin = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email: 'client@example.com', password: 'a-secure-test-password' }
  });
  const secondLogin = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email: 'client@example.com', password: 'a-secure-test-password' }
  });
  const firstSession = firstLogin.json().data;
  const secondSession = secondLogin.json().data;
  const sessions = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/sessions',
    headers: { authorization: `Bearer ${firstSession.accessToken}` }
  });

  assert.equal(sessions.statusCode, 200);
  assert.equal(sessions.json().data.sessions.length, 2);
  assert.equal(sessions.json().data.sessions.filter((session: { current: boolean }) => session.current).length, 1);

  const revokeOtherDevice = await app.inject({
    method: 'DELETE',
    url: `/api/v1/auth/sessions/${sessions.json().data.sessions.find((session: { id: string; current: boolean }) => !session.current).id}`,
    headers: { authorization: `Bearer ${firstSession.accessToken}` }
  });
  assert.equal(revokeOtherDevice.statusCode, 200);

  const otherDevice = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/me',
    headers: { authorization: `Bearer ${secondSession.accessToken}` }
  });
  assert.equal(otherDevice.statusCode, 401);

  const currentDevice = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/me',
    headers: { authorization: `Bearer ${firstSession.accessToken}` }
  });
  assert.equal(currentDevice.statusCode, 200);
});

test('login attempts are rate limited by client IP', async (t) => {
  const app = await createApp();
  t.after(() => app.close());

  const responses = [];
  for (let attempt = 0; attempt < 6; attempt += 1) {
    responses.push(await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'client@example.com', password: 'incorrect-password' }
    }));
  }

  assert.deepEqual(responses.slice(0, 5).map((response) => response.statusCode), [401, 401, 401, 401, 401]);
  assert.equal(responses[5].statusCode, 429);
  assert.equal(responses[5].json().error.code, 'RATE_LIMITED');
});

test('invalid request bodies are rejected before authentication work', async (t) => {
  const app = await createApp();
  t.after(() => app.close());

  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email: 'not-an-email', password: '', unexpected: true }
  });

  assert.equal(response.statusCode, 400);
});
