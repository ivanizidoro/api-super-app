import assert from 'node:assert/strict';
import test from 'node:test';
import { UserRole } from '../generated/prisma/client.js';
import { buildApp } from '../src/v1/app.js';
import type {
  ApiDatabase,
  AppBannerInput,
  AppBannerRecord,
  RemoteAppConfiguration
} from '../src/v1/database.js';
import type { AuthSessionRecord, AuthUser } from '../src/v1/authService.js';

const secret = 'test-secret-with-at-least-thirty-two-characters';
const tenantId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const otherTenantId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const adminId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const otherAdminId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

function createFixture() {
  const users: AuthUser[] = [
    {
      id: adminId,
      email: 'admin@example.com',
      name: 'App Admin',
      passwordHash: '',
      role: UserRole.TENANT_ADMIN,
      tenantId,
      active: true,
      tenantStatus: 'ACTIVE'
    },
    {
      id: otherAdminId,
      email: 'other@example.com',
      name: 'Other Admin',
      passwordHash: '',
      role: UserRole.TENANT_ADMIN,
      tenantId: otherTenantId,
      active: true,
      tenantStatus: 'ACTIVE'
    }
  ];
  const config: RemoteAppConfiguration = {
    tenant: { id: tenantId, slug: 'net-test' },
    branding: {
      name: 'Net Test',
      logoUrl: null,
      primaryColor: '#0066FF',
      secondaryColor: '#111827',
      backgroundColor: '#F8FAFC',
      theme: 'light'
    },
    app: {
      name: 'Net Test',
      description: '',
      supportEmail: null,
      privacyUrl: null,
      termsUrl: null
    },
    login: {
      title: 'Sua conexão,\nno seu controle.',
      subtitle: '',
      cpfLabel: 'CPF ou CNPJ da Central do SGP',
      passwordLabel: 'Senha da Central',
      buttonText: 'Entrar na minha conta',
      helpText: '',
      backgroundImageUrl: null
    },
    features: {
      billing: false,
      connection: false,
      plans: false,
      tickets: false,
      chat: false,
      notifications: false,
      maintenance: false,
      integrations: false
    },
    home: [],
    menu: [],
    banners: [],
    maintenance: { enabled: false, message: null },
    version: {
      minimumVersion: '1.0.0',
      latestVersion: '1.0.0',
      forceUpdate: false,
      maintenanceMode: false,
      maintenanceMessage: null
    },
    chat: { enabled: false },
    notifications: { enabled: false }
  };
  const calls = {
    feature: [] as Array<{ tenantId: string; key: string; enabled: boolean }>,
    configUpdate: [] as string[],
    bannerCreate: [] as Array<{ tenantId: string; banner: AppBannerInput }>,
    bannerDeletes: [] as string[]
  };
  const banner: AppBannerRecord = {
    id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    title: 'Promotion',
    description: null,
    imageUrl: 'https://cdn.example.com/banner.png',
    buttonText: null,
    actionUrl: null,
    startsAt: null,
    endsAt: null,
    sortOrder: 1,
    enabled: true,
    createdAt: new Date(),
    updatedAt: new Date()
  };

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
      return { id, name: 'Tenant', status: 'ACTIVE' };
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
      return [{ id: tenantId, name: 'Net Test', slug: 'net-test' }];
    },
    async createTenantWithAdmin() {
      throw new Error('Not expected in this test.');
    },
    async updateTenantStatus() {
      return null;
    },
    async listTenantAdminUsers() {
      return { items: [], total: 0 };
    },
    async createTenantAdminUser() {
      throw new Error('Not expected in this test.');
    },
    async updateTenantAdminUser() {
      return null;
    },
    async listTenantClients() {
      return { items: [], total: 0 };
    },
    async createTenantClient() {
      throw new Error('Not expected in this test.');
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
    async getPublicAppConfiguration(slug) {
      return slug === 'net-test' ? config : null;
    },
    async getTenantAppConfiguration(id) {
      return id === tenantId ? config : null;
    },
    async updateTenantAppConfiguration({ tenantId: id, config: nextConfig }) {
      calls.configUpdate.push(id);
      Object.assign(config, nextConfig);
      return id === tenantId ? config : null;
    },
    async updateTenantFeature({ tenantId: id, key, enabled }) {
      calls.feature.push({ tenantId: id, key, enabled });
      return { key, enabled };
    },
    async listTenantBanners(id) {
      return id === tenantId ? [banner] : [];
    },
    async createTenantBanner({ tenantId: id, banner: input }) {
      calls.bannerCreate.push({ tenantId: id, banner: input });
      return { ...banner, ...input };
    },
    async updateTenantBanner({ tenantId: id, bannerId }) {
      return id === tenantId && bannerId === banner.id ? banner : null;
    },
    async deleteTenantBanner({ tenantId: id, bannerId }) {
      if (id !== tenantId || bannerId !== banner.id) return false;
      calls.bannerDeletes.push(bannerId);
      return true;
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
  return { database, calls, config, banner };
}

test('public app config returns only active tenant app data and denies unknown slugs', async (t) => {
  const { database } = createFixture();
  const app = buildApp({ database, jwtSecret: secret, logger: false });
  t.after(() => app.close());
  await app.ready();

  const providers = await app.inject({ method: 'GET', url: '/api/v1/app/providers' });
  assert.equal(providers.statusCode, 200);
  assert.equal(providers.headers['cache-control'], 'no-store');
  assert.deepEqual(providers.json().data.providers, [
    { id: tenantId, name: 'Net Test', slug: 'net-test' }
  ]);

  const response = await app.inject({ method: 'GET', url: '/api/v1/app/config/net-test' });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.json().data.features.chat, false);
  assert.deepEqual(response.json().data.home, []);
  assert.equal(JSON.stringify(response.json()).includes('credentials'), false);

  const missing = await app.inject({ method: 'GET', url: '/api/v1/app/config/unknown-tenant' });
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.json().error.code, 'APP_NOT_FOUND');

  const queryRoute = await app.inject({ method: 'GET', url: '/api/v1/app/config?tenant=net-test' });
  assert.equal(queryRoute.statusCode, 200);
  const missingTenantQuery = await app.inject({ method: 'GET', url: '/api/v1/app/config' });
  assert.equal(missingTenantQuery.statusCode, 400);
});

test('tenant app configuration and features reject cross-tenant access and malformed config', async (t) => {
  const { database, calls } = createFixture();
  const app = buildApp({ database, jwtSecret: secret, logger: false });
  t.after(() => app.close());
  await app.ready();
  const tokenFor = (id: string, activeTenantId: string) => app.jwt.sign({
    sub: id,
    role: UserRole.TENANT_ADMIN,
    tenantId: activeTenantId,
    sid: `session-${id}`
  }, { expiresIn: 60 });
  const adminToken = tokenFor(adminId, tenantId);
  const otherToken = tokenFor(otherAdminId, otherTenantId);

  const denied = await app.inject({
    method: 'GET',
    url: `/api/v1/tenants/${otherTenantId}/app/config`,
    headers: { authorization: `Bearer ${adminToken}` }
  });
  assert.equal(denied.statusCode, 403);

  const enabled = await app.inject({
    method: 'PATCH',
    url: `/api/v1/tenants/${tenantId}/app/features/chat`,
    headers: { authorization: `Bearer ${adminToken}` },
    payload: { enabled: true }
  });
  assert.equal(enabled.statusCode, 200);
  assert.deepEqual(calls.feature, [{ tenantId, key: 'chat', enabled: true }]);

  const unsupportedFeature = await app.inject({
    method: 'PATCH',
    url: `/api/v1/tenants/${tenantId}/app/features/not-real`,
    headers: { authorization: `Bearer ${adminToken}` },
    payload: { enabled: true }
  });
  assert.equal(unsupportedFeature.statusCode, 400);
  assert.equal(calls.feature.length, 1);

  const badConfig = await app.inject({
    method: 'PUT',
    url: `/api/v1/tenants/${tenantId}/app/config`,
    headers: { authorization: `Bearer ${adminToken}` },
    payload: { ...structuredClone({
      branding: {
        name: 'Net Test',
        logoUrl: null,
        primaryColor: '#0066FF',
        secondaryColor: '#111827',
        backgroundColor: '#F8FAFC',
        theme: 'light'
      },
      app: { name: 'Net Test', description: '', supportEmail: null, privacyUrl: null, termsUrl: null },
      home: [],
      menu: [{ key: 'chat', title: 'Chat', icon: 'chat', route: 'javascript:alert(1)', enabled: true, order: 0 }],
      version: {
        minimumVersion: '2.0.0',
        latestVersion: '1.0.0',
        forceUpdate: true,
        maintenanceMode: false,
        maintenanceMessage: null
      }
    }) }
  });
  assert.equal(badConfig.statusCode, 400);
  assert.equal(calls.configUpdate.length, 0);

  const invalidVersionRange = await app.inject({
    method: 'PUT',
    url: `/api/v1/tenants/${tenantId}/app/config`,
    headers: { authorization: `Bearer ${adminToken}` },
    payload: {
      branding: {
        name: 'Net Test',
        logoUrl: null,
        primaryColor: '#0066FF',
        secondaryColor: '#111827',
        backgroundColor: '#F8FAFC',
        theme: 'light'
      },
      app: { name: 'Net Test', description: '', supportEmail: null, privacyUrl: null, termsUrl: null },
      home: [],
      menu: [],
      version: {
        minimumVersion: '1.10.0',
        latestVersion: '1.9.9',
        forceUpdate: true,
        maintenanceMode: false,
        maintenanceMessage: null
      }
    }
  });
  assert.equal(invalidVersionRange.statusCode, 400);
  assert.equal(invalidVersionRange.json().error.code, 'INVALID_VERSION_RANGE');
  assert.equal(calls.configUpdate.length, 0);

  const customizedLogin = await app.inject({
    method: 'PUT',
    url: `/api/v1/tenants/${tenantId}/app/config`,
    headers: { authorization: `Bearer ${adminToken}` },
    payload: {
      branding: {
        name: 'Net Test',
        logoUrl: null,
        primaryColor: '#0066FF',
        secondaryColor: '#111827',
        backgroundColor: '#F8FAFC',
        theme: 'light'
      },
      app: { name: 'Net Test', description: '', supportEmail: null, privacyUrl: null, termsUrl: null },
      login: {
        title: 'Bem-vindo',
        subtitle: 'Acesse sua conta',
        cpfLabel: 'Documento',
        passwordLabel: 'Sua senha',
        buttonText: 'Continuar',
        helpText: 'Fale com o suporte se precisar de ajuda.',
        backgroundImageUrl: 'https://cdn.example.com/login.jpg'
      },
      home: [],
      menu: [],
      version: {
        minimumVersion: '1.0.0',
        latestVersion: '1.0.0',
        forceUpdate: false,
        maintenanceMode: false,
        maintenanceMessage: null
      }
    }
  });
  assert.equal(customizedLogin.statusCode, 200);
  assert.equal(customizedLogin.json().data.login.buttonText, 'Continuar');
  assert.equal(calls.configUpdate.length, 1);

  const otherDenied = await app.inject({
    method: 'PATCH',
    url: `/api/v1/tenants/${tenantId}/app/features/chat`,
    headers: { authorization: `Bearer ${otherToken}` },
    payload: { enabled: true }
  });
  assert.equal(otherDenied.statusCode, 403);
});

test('banner writes are tenant scoped, validated, and audited by database operations', async (t) => {
  const { database, calls, banner } = createFixture();
  const app = buildApp({ database, jwtSecret: secret, logger: false });
  t.after(() => app.close());
  await app.ready();
  const token = app.jwt.sign({
    sub: adminId,
    role: UserRole.TENANT_ADMIN,
    tenantId,
    sid: `session-${adminId}`
  }, { expiresIn: 60 });
  const headers = { authorization: `Bearer ${token}` };

  const create = await app.inject({
    method: 'POST',
    url: `/api/v1/tenants/${tenantId}/app/banners`,
    headers,
    payload: {
      title: 'Promotion',
      description: null,
      imageUrl: 'https://cdn.example.com/banner.png',
      buttonText: null,
      actionUrl: null,
      startsAt: '2026-11-02T10:00:00.000Z',
      endsAt: '2026-11-01T10:00:00.000Z',
      sortOrder: 1,
      enabled: true
    }
  });
  assert.equal(create.statusCode, 400);
  assert.equal(calls.bannerCreate.length, 0);

  const list = await app.inject({
    method: 'GET',
    url: `/api/v1/tenants/${tenantId}/app/banners`,
    headers
  });
  assert.equal(list.statusCode, 200);
  assert.equal(list.json().data.banners[0].id, banner.id);

  const crossTenantDelete = await app.inject({
    method: 'DELETE',
    url: `/api/v1/tenants/${otherTenantId}/app/banners/${banner.id}`,
    headers
  });
  assert.equal(crossTenantDelete.statusCode, 403);
  assert.deepEqual(calls.bannerDeletes, []);
});
