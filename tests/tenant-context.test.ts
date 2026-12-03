import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/v1/app.js';
import type { ApiDatabase, TenantContext } from '../src/v1/database.js';

const secret = 'test-secret-with-at-least-thirty-two-characters';

function createTestDatabase(tenants: TenantContext[]): ApiDatabase & { lookups: string[] } {
  const lookups: string[] = [];
  return {
    lookups,
    async findUserForAuth() {
      return null;
    },
    async createAuthSession() {
      return { id: 'session-a' };
    },
    async findActiveSession(sessionId, userId) {
      if (sessionId !== 'session-a') return null;
      const tenantUser = userId !== 'saas-admin';
      return {
        id: sessionId,
        userId,
        tenantId: tenantUser ? 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' : null,
        revokedAt: null,
        user: {
          id: userId,
          email: 'test@example.com',
          name: 'Test User',
          role: tenantUser ? 'TENANT_ADMIN' : 'SUPER_ADMIN',
          tenantId: tenantUser ? 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' : null,
          active: true,
          tenantStatus: tenantUser ? 'ACTIVE' : null
        }
      };
    },
    async findRefreshToken() {
      return null;
    },
    async rotateRefreshToken() {
      return 'invalid';
    },
    async revokeSession() {
      return true;
    },
    async revokeAllSessions() {},
    async listActiveSessions() {
      return [];
    },
    async findTenantById(id) {
      lookups.push(id);
      return tenants.find((tenant) => tenant.id === id) || null;
    },
    async findActiveTenantBySlug() {
      return null;
    },
    async upsertSgpClientIdentity() {
      return null;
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
      throw new Error('Not implemented by tenant-context test fixture.');
    },
    async updateTenantStatus() {
      return null;
    },
    async listTenantAdminUsers() {
      return { items: [], total: 0 };
    },
    async createTenantAdminUser() {
      throw new Error('Not implemented by tenant-context test fixture.');
    },
    async updateTenantAdminUser() {
      return null;
    },
    async listTenantClients() {
      return { items: [], total: 0 };
    },
    async createTenantClient() {
      throw new Error('Not implemented by tenant-context test fixture.');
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
      throw new Error('Not implemented by tenant-context test fixture.');
    },
    async updateTenantBanner() {
      return null;
    },
    async deleteTenantBanner() {
      return false;
    },
    async getTenantErpIntegration() {
      return null;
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

test('a tenant user cannot access another tenant context', async (t) => {
  const database = createTestDatabase([
    { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Tenant A', status: 'ACTIVE' }
  ]);
  const app = buildApp({ database, jwtSecret: secret, logger: false });
  t.after(() => app.close());
  await app.ready();

  const token = app.jwt.sign({ sub: 'user-a', role: 'TENANT_ADMIN', tenantId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', sid: 'session-a' });
  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/tenants/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/context',
    headers: { authorization: `Bearer ${token}` }
  });

  assert.equal(response.statusCode, 403);
  assert.equal(response.json().error.code, 'TENANT_ACCESS_DENIED');
  assert.deepEqual(database.lookups, []);
});

test('a tenant route requires a token with a valid tenant identifier', async (t) => {
  const database = createTestDatabase([]);
  const app = buildApp({ database, jwtSecret: secret, logger: false });
  t.after(() => app.close());
  await app.ready();

  const token = app.jwt.sign({ sub: 'user-a', role: 'TENANT_ADMIN', tenantId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', sid: 'session-a' });
  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/tenants/not-a-uuid/context',
    headers: { authorization: `Bearer ${token}` }
  });

  assert.equal(response.statusCode, 400);
  assert.equal(response.json().error.code, 'TENANT_ID_INVALID');
  assert.deepEqual(database.lookups, []);
});

test('real-time socket context is authenticated and scoped to the current tenant', async (t) => {
  const tenantId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const database = createTestDatabase([
    { id: tenantId, name: 'Tenant A', status: 'ACTIVE' }
  ]);
  const app = buildApp({ database, jwtSecret: secret, logger: false });
  t.after(() => app.close());
  await app.ready();

  const tenantToken = app.jwt.sign({
    sub: 'tenant-user',
    role: 'TENANT_ADMIN',
    tenantId,
    sid: 'session-a'
  });
  const context = await app.inject({
    method: 'GET',
    url: '/api/v1/events/socket-context',
    headers: { authorization: `Bearer ${tenantToken}` }
  });
  assert.equal(context.statusCode, 200);
  assert.deepEqual(context.json().data.context, { tenantId, userId: 'tenant-user' });

  const superAdminToken = app.jwt.sign({
    sub: 'saas-admin',
    role: 'SUPER_ADMIN',
    tenantId: null,
    sid: 'session-a'
  });
  const denied = await app.inject({
    method: 'GET',
    url: '/api/v1/events/socket-context',
    headers: { authorization: `Bearer ${superAdminToken}` }
  });
  assert.equal(denied.statusCode, 403);
});

test('a tenant user receives only their own resolved tenant context', async (t) => {
  const database = createTestDatabase([
    { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Tenant A', status: 'ACTIVE' },
    { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Tenant B', status: 'ACTIVE' }
  ]);
  const app = buildApp({ database, jwtSecret: secret, logger: false });
  t.after(() => app.close());
  await app.ready();

  const token = app.jwt.sign({ sub: 'user-a', role: 'TENANT_ADMIN', tenantId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', sid: 'session-a' });
  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/tenants/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/context',
    headers: {
      authorization: `Bearer ${token}`,
      'x-tenant-id': 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    }
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data.tenant.id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  assert.deepEqual(database.lookups, ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']);
});

test('provider administrator claims retain tenant isolation on v1 routes', async (t) => {
  const database = createTestDatabase([
    { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Tenant A', status: 'ACTIVE' }
  ]);
  const app = buildApp({ database, jwtSecret: secret, logger: false });
  t.after(() => app.close());
  await app.ready();

  const token = app.jwt.sign({ sub: 'user-a', role: 'TENANT_ADMIN', tenantId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', sid: 'session-a' });
  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/tenants/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/context',
    headers: { authorization: `Bearer ${token}` }
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data.tenant.id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
});

test('a suspended tenant is unavailable to tenant users', async (t) => {
  const database = createTestDatabase([
    { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Tenant A', status: 'SUSPENDED' }
  ]);
  const app = buildApp({ database, jwtSecret: secret, logger: false });
  t.after(() => app.close());
  await app.ready();

  const token = app.jwt.sign({ sub: 'user-a', role: 'TENANT_ADMIN', tenantId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', sid: 'session-a' });
  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/tenants/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/context',
    headers: { authorization: `Bearer ${token}` }
  });

  assert.equal(response.statusCode, 403);
  assert.equal(response.json().error.code, 'TENANT_UNAVAILABLE');
});

test('a super admin can resolve another tenant without weakening tenant-user checks', async (t) => {
  const database = createTestDatabase([
    { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Tenant B', status: 'ACTIVE' }
  ]);
  const app = buildApp({ database, jwtSecret: secret, logger: false });
  t.after(() => app.close());
  await app.ready();

  const token = app.jwt.sign({ sub: 'saas-admin', role: 'SUPER_ADMIN', tenantId: null, sid: 'session-a' });
  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/tenants/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/context',
    headers: { authorization: `Bearer ${token}` }
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data.tenant.id, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
});
