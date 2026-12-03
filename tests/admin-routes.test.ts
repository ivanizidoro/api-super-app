import assert from 'node:assert/strict';
import test from 'node:test';
import { TenantStatus, UserRole } from '../generated/prisma/client.js';
import { buildApp } from '../src/v1/app.js';
import type {
  ApiDatabase,
  TenantAdminUser,
  TenantClient,
  TenantSummary
} from '../src/v1/database.js';
import type { AuthSessionRecord, AuthUser } from '../src/v1/authService.js';

const secret = 'test-secret-with-at-least-thirty-two-characters';
const tenantA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const tenantB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const adminId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const superAdminId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

function createDatabase() {
  const users: AuthUser[] = [
    {
      id: superAdminId,
      email: 'root@example.com',
      name: 'Platform Admin',
      passwordHash: '',
      role: UserRole.SUPER_ADMIN,
      tenantId: null,
      active: true,
      tenantStatus: null
    },
    {
      id: adminId,
      email: 'admin@example.com',
      name: 'Tenant Admin',
      passwordHash: '',
      role: UserRole.TENANT_ADMIN,
      tenantId: tenantA,
      active: true,
      tenantStatus: TenantStatus.ACTIVE
    }
  ];
  const tenant: TenantSummary = {
    id: tenantB,
    name: 'New Provider',
    slug: 'new-provider',
    status: TenantStatus.PENDING,
    createdAt: new Date()
  };
  const calls = { listTenants: 0, listTenantUsers: 0, createdTenant: null as null | Record<string, unknown> };
  const clients: TenantClient[] = [];
  const clientCall = { created: null as null | Record<string, unknown>, actorId: '' };

  const database: ApiDatabase = {
    async findUserForAuth() {
      return null;
    },
    async createAuthSession() {
      return { id: 'unused' };
    },
    async findActiveSession(sessionId, userId) {
      const user = users.find((item) => item.id === userId);
      if (!user || sessionId !== `session-${userId}`) return null;
      const session: AuthSessionRecord = {
        id: sessionId,
        userId,
        tenantId: user.tenantId,
        revokedAt: null,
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
      return session;
    },
    async findRefreshToken() {
      return null;
    },
    async rotateRefreshToken() {
      return 'invalid';
    },
    async revokeSession() {
      return false;
    },
    async revokeAllSessions() {},
    async listActiveSessions() {
      return [];
    },
    async findTenantById(id) {
      return id === tenantA
        ? { id, name: 'Provider A', status: TenantStatus.ACTIVE }
        : null;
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
      calls.listTenants += 1;
      return { items: [tenant], total: 1 };
    },
    async listPublicProviders() {
      return [];
    },
    async createTenantWithAdmin(input) {
      calls.createdTenant = input;
      return tenant;
    },
    async updateTenantStatus() {
      return tenant;
    },
    async listTenantAdminUsers(): Promise<{ items: TenantAdminUser[]; total: number }> {
      calls.listTenantUsers += 1;
      return { items: [], total: 0 };
    },
    async createTenantAdminUser() {
      throw new Error('Not expected in this test.');
    },
    async updateTenantAdminUser() {
      return null;
    },
    async listTenantClients(activeTenantId) {
      const items = clients.filter((client) => client.tenantId === activeTenantId);
      return { items, total: items.length };
    },
    async createTenantClient(input) {
      clientCall.created = input;
      clientCall.actorId = input.actorId;
      const client: TenantClient = {
        id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        tenantId: input.tenantId,
        name: input.name,
        email: input.email,
        role: UserRole.CLIENT,
        active: true,
        erpCustomerId: input.erpCustomerId,
        erpContractId: input.erpContractId,
        erpContractIds: [input.erpContractId],
        createdAt: new Date()
      };
      clients.push(client);
      return client;
    },
    async updateTenantClientMapping(input) {
      const client = clients.find((item) => item.id === input.clientId && item.tenantId === input.tenantId);
      if (!client) return null;
      client.erpCustomerId = input.erpCustomerId;
      client.erpContractId = input.erpContractId;
      client.erpContractIds = [input.erpContractId];
      clientCall.actorId = input.actorId;
      return client;
    },
    async listTenantClientContracts(activeTenantId, clientId) {
      const client = clients.find((item) => item.id === clientId && item.tenantId === activeTenantId);
      return client
        ? client.erpContractIds.map((contractId) => ({ contractId, isPrimary: contractId === client.erpContractId }))
        : null;
    },
    async addTenantClientContract(input) {
      const client = clients.find((item) => item.id === input.clientId && item.tenantId === input.tenantId);
      if (!client) return null;
      if (!client.erpContractIds.includes(input.contractId)) client.erpContractIds.push(input.contractId);
      clientCall.actorId = input.actorId;
      return client.erpContractIds.map((contractId) => ({ contractId, isPrimary: contractId === client.erpContractId }));
    },
    async removeTenantClientContract(input) {
      const client = clients.find((item) => item.id === input.clientId && item.tenantId === input.tenantId);
      if (!client) return null;
      const primary = input.contractId === client.erpContractId;
      const index = client.erpContractIds.indexOf(input.contractId);
      const deleted = !primary && index >= 0;
      if (deleted) client.erpContractIds.splice(index, 1);
      clientCall.actorId = input.actorId;
      return {
        contracts: client.erpContractIds.map((contractId) => ({ contractId, isPrimary: contractId === client.erpContractId })),
        deleted,
        primary
      };
    },
    async updateTenantClientStatus(input) {
      const client = clients.find((item) => item.id === input.clientId && item.tenantId === input.tenantId);
      if (!client) return null;
      client.active = input.active;
      clientCall.actorId = input.actorId;
      return client;
    },
    async findTenantClient(activeTenantId, clientId) {
      return clients.find((client) => client.tenantId === activeTenantId && client.id === clientId) || null;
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
      throw new Error('Not expected in this test.');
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
  return { database, calls, clients, clientCall };
}

test('platform administration requires super-admin access and tenant user management is isolated', async (t) => {
  const { database, calls } = createDatabase();
  const app = buildApp({ database, jwtSecret: secret, logger: false });
  t.after(() => app.close());
  await app.ready();

  const tokenFor = (userId: string, role: string, activeTenantId: string | null) => app.jwt.sign({
    sub: userId,
    email: userId === superAdminId ? 'root@example.com' : 'admin@example.com',
    role,
    tenantId: activeTenantId,
    sid: `session-${userId}`
  }, { expiresIn: 60 });
  const superToken = tokenFor(superAdminId, UserRole.SUPER_ADMIN, null);
  const tenantAdminToken = tokenFor(adminId, UserRole.TENANT_ADMIN, tenantA);

  const denied = await app.inject({
    method: 'GET',
    url: '/api/v1/admin/tenants',
    headers: { authorization: `Bearer ${tenantAdminToken}` }
  });
  assert.equal(denied.statusCode, 403);
  assert.equal(calls.listTenants, 0);

  const crossTenant = await app.inject({
    method: 'GET',
    url: `/api/v1/tenants/${tenantB}/admin/users`,
    headers: { authorization: `Bearer ${tenantAdminToken}` }
  });
  assert.equal(crossTenant.statusCode, 403);
  assert.equal(calls.listTenantUsers, 0);

  const created = await app.inject({
    method: 'POST',
    url: '/api/v1/admin/tenants',
    headers: { authorization: `Bearer ${superToken}` },
    payload: {
      name: 'New Provider',
      slug: 'new-provider',
      admin: {
        name: 'Initial Admin',
        email: 'initial@example.com',
        password: 'a-strong-initial-password'
      }
    }
  });
  assert.equal(created.statusCode, 201);
  assert.equal(calls.createdTenant?.actorId, superAdminId);
  assert.equal(calls.createdTenant?.adminPasswordHash?.toString().startsWith('$argon2id$'), true);
  assert.equal(JSON.stringify(created.json()).includes('a-strong-initial-password'), false);

  const list = await app.inject({
    method: 'GET',
    url: '/api/v1/admin/tenants?limit=10&offset=0',
    headers: { authorization: `Bearer ${superToken}` }
  });
  assert.equal(list.statusCode, 200);
  assert.equal(list.json().data.total, 1);
});

test('client account management endpoints are no longer available to tenant admins', async (t) => {
  const { database } = createDatabase();
  const app = buildApp({ database, jwtSecret: secret, logger: false });
  t.after(() => app.close());
  await app.ready();

  const token = app.jwt.sign({
    sub: adminId,
    role: UserRole.TENANT_ADMIN,
    tenantId: tenantA,
    sid: `session-${adminId}`
  }, { expiresIn: 60 });
  const list = await app.inject({
    method: 'GET',
    url: `/api/v1/tenants/${tenantA}/clients`,
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(list.statusCode, 404);

  const create = await app.inject({
    method: 'POST',
    url: `/api/v1/tenants/${tenantA}/clients`,
    headers: { authorization: `Bearer ${token}` }
  });
  assert.equal(create.statusCode, 404);
});
