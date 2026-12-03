import assert from 'node:assert/strict';
import test from 'node:test';
import { UserRole } from '../generated/prisma/client.js';
import { buildApp } from '../src/v1/app.js';
import { decryptCredentials, encryptCredentials } from '../src/v1/erp/credentialEncryption.js';
import type {
  ApiDatabase,
  ChatConversationRecord,
  ChatMessageRecord,
  ClientNotificationRecord,
  ErpIntegrationRecord,
  MaintenanceScheduleRecord,
  NotificationRecord,
  RemoteAppConfiguration,
  TenantClient
} from '../src/v1/database.js';
import type { AuthSessionRecord, AuthUser } from '../src/v1/authService.js';

const jwtSecret = 'test-secret-with-at-least-thirty-two-characters';
const tenantId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const otherTenantId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const adminId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const otherAdminId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const clientId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const otherClientId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const secondaryClientId = '12121212-1212-4121-8121-121212121212';
const notificationOneId = '13131313-1313-4131-8131-131313131313';
const notificationTwoId = '14141414-1414-4141-8141-141414141414';
const maintenanceOneId = '15151515-1515-4151-8151-151515151515';
const maintenanceTwoId = '16161616-1616-4161-8161-161616161616';
const maintenanceThreeId = '17171717-1717-4171-8171-171717171717';
const maintenanceFourId = '18181818-1818-4181-8181-181818181818';
const chatConversationId = '19191919-1919-4191-8191-191919191919';

function createFixture() {
  const users: AuthUser[] = [
    {
      id: adminId,
      email: 'admin@example.com',
      name: 'Tenant Admin',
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
    },
    {
      id: clientId,
      email: 'client@example.com',
      name: 'Customer One',
      passwordHash: '',
      role: UserRole.CLIENT,
      tenantId,
      active: true,
      tenantStatus: 'ACTIVE'
    },
    {
      id: otherClientId,
      email: 'other-client@example.com',
      name: 'Other Customer',
      passwordHash: '',
      role: UserRole.CLIENT,
      tenantId: otherTenantId,
      active: true,
      tenantStatus: 'ACTIVE'
    },
    {
      id: secondaryClientId,
      email: 'second-client@example.com',
      name: 'Customer Two',
      passwordHash: '',
      role: UserRole.CLIENT,
      tenantId,
      active: true,
      tenantStatus: 'ACTIVE'
    }
  ];
  const client: TenantClient = {
    id: clientId,
    tenantId,
    name: 'Customer One',
    email: 'client@example.com',
    role: UserRole.CLIENT,
    active: true,
    erpCustomerId: 'sgp-customer-1',
    erpContractId: 'sgp-contract-1',
    erpContractIds: ['sgp-contract-1'],
    createdAt: new Date()
  };
  const configuration: RemoteAppConfiguration = {
    tenant: { id: tenantId, slug: 'provider' },
    branding: {
      name: 'Provider',
      logoUrl: null,
      primaryColor: '#0066FF',
      secondaryColor: '#111827',
      backgroundColor: '#F8FAFC',
      theme: 'light'
    },
    app: {
      name: 'Provider App',
      description: '',
      supportEmail: null,
      privacyUrl: null,
      termsUrl: null
    },
    features: {
      billing: true,
      connection: true,
      plans: true,
      tickets: true,
      chat: true,
      notifications: true,
      maintenance: true,
      integrations: true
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
    saved: 0,
    tests: [] as Array<{ connected: boolean; errorCode?: string }>,
    requestedTenantIds: [] as string[],
    dataAccess: [] as Array<{ tenantId: string; clientId: string; operation: string }>,
    notificationAudits: [] as string[],
    maintenanceAudits: [] as string[],
    chatAudits: [] as string[]
  };
  const notifications: NotificationRecord[] = [];
  const notificationReads = new Set<string>();
  const maintenanceSchedules: MaintenanceScheduleRecord[] = [];
  const chatConversations: ChatConversationRecord[] = [];
  const chatMessages: ChatMessageRecord[] = [];
  const additionalClientContracts = new Map<string, Set<string>>();

  function getChatConversation(activeTenantId: string, conversationId: string) {
    return chatConversations.find((item) => item.tenantId === activeTenantId && item.id === conversationId) ?? null;
  }

  function chatSummary(conversation: ChatConversationRecord): ChatConversationRecord {
    return {
      ...conversation,
      latestMessage: [...chatMessages].filter((message) => message.conversationId === conversation.id)
        .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())[0] ?? null
    };
  }

  function addChatMessage(input: {
    tenantId: string;
    conversation: ChatConversationRecord;
    senderId: string;
    body: string;
  }) {
    const sender = users.find((item) => item.id === input.senderId && item.tenantId === input.tenantId);
    if (!sender) throw new Error('Chat sender was not found in tenant.');
    const message: ChatMessageRecord = {
      id: `chat-message-${chatMessages.length + 1}`,
      tenantId: input.tenantId,
      conversationId: input.conversation.id,
      senderId: sender.id,
      senderName: sender.name,
      senderRole: sender.role,
      body: input.body,
      createdAt: new Date()
    };
    chatMessages.push(message);
    input.conversation.updatedAt = message.createdAt;
    calls.chatAudits.push('CHAT_MESSAGE_SENT');
    return { conversation: chatSummary(input.conversation), message };
  }

  let integration: ErpIntegrationRecord | null = null;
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
      return { id, name: 'Provider', status: 'ACTIVE' };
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
    async listTenantClients(activeTenantId) {
      return activeTenantId === tenantId ? { items: [client], total: 1 } : { items: [], total: 0 };
    },
    async createTenantClient() {
      throw new Error('Not expected in this test.');
    },
    async updateTenantClientMapping() {
      return null;
    },
    async listTenantClientContracts(activeTenantId, requestedClientId) {
      if (activeTenantId !== tenantId || requestedClientId !== clientId) return null;
      return [
        { contractId: client.erpContractId!, isPrimary: true },
        ...[...(additionalClientContracts.get(requestedClientId) ?? [])]
          .filter((contractId) => contractId !== client.erpContractId)
          .map((contractId) => ({ contractId, isPrimary: false }))
      ];
    },
    async addTenantClientContract({ tenantId: activeTenantId, clientId: requestedClientId, contractId }) {
      if (activeTenantId !== tenantId || requestedClientId !== clientId) return null;
      const contracts = additionalClientContracts.get(requestedClientId) ?? new Set<string>();
      contracts.add(contractId);
      additionalClientContracts.set(requestedClientId, contracts);
      return [
        { contractId: client.erpContractId!, isPrimary: true },
        ...[...contracts]
          .filter((item) => item !== client.erpContractId)
          .map((item) => ({ contractId: item, isPrimary: false }))
      ];
    },
    async removeTenantClientContract({ tenantId: activeTenantId, clientId: requestedClientId, contractId }) {
      if (activeTenantId !== tenantId || requestedClientId !== clientId) return null;
      const contracts = additionalClientContracts.get(requestedClientId) ?? new Set<string>();
      const primary = contractId === client.erpContractId;
      const deleted = !primary && contracts.delete(contractId);
      return {
        contracts: [
          { contractId: client.erpContractId!, isPrimary: true },
          ...[...contracts]
            .filter((item) => item !== client.erpContractId)
            .map((item) => ({ contractId: item, isPrimary: false }))
        ],
        deleted,
        primary
      };
    },
    async updateTenantClientStatus() {
      return null;
    },
    async findTenantClient(activeTenantId, requestedClientId) {
      return activeTenantId === tenantId && requestedClientId === clientId ? client : null;
    },
    async recordClientDataAccess({ tenantId: activeTenantId, clientId: accessedClientId, operation }) {
      calls.dataAccess.push({ tenantId: activeTenantId, clientId: accessedClientId, operation });
    },
    async listTenantNotifications(activeTenantId, { limit, offset }) {
      const items = notifications.filter((notification) => notification.tenantId === activeTenantId);
      return { items: items.slice(offset, offset + limit), total: items.length };
    },
    async createTenantNotification(input) {
      if (input.tenantId !== tenantId) return null;
      const targetRecord = users.find((user) => user.id === input.targetUserId
        && user.tenantId === input.tenantId
        && user.role === UserRole.CLIENT
        && user.active);
      const targetUser = targetRecord
        ? { id: targetRecord.id, name: targetRecord.name, email: targetRecord.email }
        : null;
      if (input.targetUserId && !targetUser) return null;
      const now = new Date();
      const notification: NotificationRecord = {
        id: notifications.length === 0 ? notificationOneId : notificationTwoId,
        tenantId: input.tenantId,
        title: input.title,
        message: input.message,
        type: input.type,
        status: input.status,
        startsAt: input.startsAt,
        expiresAt: input.expiresAt,
        targetUserId: input.targetUserId,
        targetUser,
        createdAt: now,
        updatedAt: now
      };
      notifications.push(notification);
      calls.notificationAudits.push('NOTIFICATION_CREATED');
      return notification;
    },
    async updateTenantNotificationStatus(input) {
      const notification = notifications.find((item) => item.id === input.notificationId && item.tenantId === input.tenantId);
      if (!notification) return null;
      notification.status = input.status;
      notification.updatedAt = new Date();
      calls.notificationAudits.push('NOTIFICATION_STATUS_UPDATED');
      return notification;
    },
    async deleteTenantNotification(input) {
      const index = notifications.findIndex((item) => item.id === input.notificationId && item.tenantId === input.tenantId);
      if (index < 0) return false;
      notifications.splice(index, 1);
      calls.notificationAudits.push('NOTIFICATION_DELETED');
      return true;
    },
    async listClientNotifications(activeTenantId, userId): Promise<ClientNotificationRecord[]> {
      const now = Date.now();
      return notifications
        .filter((item) => item.tenantId === activeTenantId
          && item.status === 'active'
          && item.startsAt.getTime() <= now
          && (!item.expiresAt || item.expiresAt.getTime() >= now)
          && (!item.targetUserId || item.targetUserId === userId))
        .map((item) => ({
          id: item.id,
          type: item.type,
          title: item.title,
          message: item.message,
          createdAt: item.startsAt,
          read: notificationReads.has(`${item.id}:${userId}`)
        }));
    },
    async markClientNotificationRead(input) {
      const item = notifications.find((notification) => notification.id === input.notificationId
        && notification.tenantId === input.tenantId
        && notification.status === 'active'
        && notification.startsAt.getTime() <= Date.now()
        && (!notification.expiresAt || notification.expiresAt.getTime() >= Date.now())
        && (!notification.targetUserId || notification.targetUserId === input.userId));
      if (!item) return false;
      notificationReads.add(`${item.id}:${input.userId}`);
      return true;
    },
    async listTenantMaintenance(activeTenantId, { limit, offset }) {
      const items = maintenanceSchedules.filter((item) => item.tenantId === activeTenantId);
      return { items: items.slice(offset, offset + limit), total: items.length };
    },
    async createTenantMaintenance(input) {
      if (input.tenantId !== tenantId) return null;
      const now = new Date();
      const schedule: MaintenanceScheduleRecord = {
        id: [maintenanceOneId, maintenanceTwoId, maintenanceThreeId, maintenanceFourId][maintenanceSchedules.length] ?? maintenanceFourId,
        tenantId: input.tenantId,
        ...input.schedule,
        createdAt: now,
        updatedAt: now
      };
      maintenanceSchedules.push(schedule);
      calls.maintenanceAudits.push('MAINTENANCE_CREATED');
      return schedule;
    },
    async updateTenantMaintenance(input) {
      const schedule = maintenanceSchedules.find((item) => item.id === input.scheduleId && item.tenantId === input.tenantId);
      if (!schedule) return null;
      Object.assign(schedule, input.schedule, { updatedAt: new Date() });
      calls.maintenanceAudits.push('MAINTENANCE_UPDATED');
      return schedule;
    },
    async deleteTenantMaintenance(input) {
      const index = maintenanceSchedules.findIndex((item) => item.id === input.scheduleId && item.tenantId === input.tenantId);
      if (index < 0) return false;
      maintenanceSchedules.splice(index, 1);
      calls.maintenanceAudits.push('MAINTENANCE_DELETED');
      return true;
    },
    async listClientMaintenance(activeTenantId, userId, customerId) {
      return maintenanceSchedules.filter((item) => item.tenantId === activeTenantId
        && ['scheduled', 'active'].includes(item.status)
        && item.endsAt.getTime() >= Date.now()
        && (!item.affectedCustomers.length
          || item.affectedCustomers.includes(userId)
          || (customerId !== null && item.affectedCustomers.includes(customerId))));
    },
    async getClientChatHistory(activeTenantId, requestedClientId, { limit, offset }) {
      const conversation = chatConversations.find((item) => item.tenantId === activeTenantId && item.clientId === requestedClientId);
      if (!conversation) return { conversation: null, messages: [] };
      const messages = chatMessages.filter((message) => message.conversationId === conversation.id)
        .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime())
        .slice(offset, offset + limit);
      return { conversation: chatSummary(conversation), messages };
    },
    async listTenantChatConversations(activeTenantId, { limit, offset }) {
      const items = chatConversations.filter((item) => item.tenantId === activeTenantId)
        .sort((left, right) => right.updatedAt.getTime() - left.updatedAt.getTime())
        .slice(offset, offset + limit)
        .map(chatSummary);
      const total = chatConversations.filter((item) => item.tenantId === activeTenantId).length;
      return { items, total };
    },
    async findTenantChatConversation(activeTenantId, requestedConversationId) {
      const conversation = getChatConversation(activeTenantId, requestedConversationId);
      return conversation ? chatSummary(conversation) : null;
    },
    async listTenantChatMessages(activeTenantId, requestedConversationId, { limit, offset }) {
      return chatMessages.filter((message) => message.tenantId === activeTenantId && message.conversationId === requestedConversationId)
        .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime())
        .slice(offset, offset + limit);
    },
    async createClientChatMessage(input) {
      let conversation = chatConversations.find((item) => item.tenantId === input.tenantId && item.clientId === input.clientId);
      if (!conversation) {
        const clientUser = users.find((item) => item.id === input.clientId && item.tenantId === input.tenantId);
        if (!clientUser) throw new Error('Chat client was not found in tenant.');
        const now = new Date();
        conversation = {
          id: chatConversationId,
          tenantId: input.tenantId,
          clientId: clientUser.id,
          client: { id: clientUser.id, name: clientUser.name },
          status: 'open',
          satisfactionRating: null,
          createdAt: now,
          updatedAt: now,
          latestMessage: null
        };
        chatConversations.push(conversation);
      } else {
        conversation.status = 'open';
      }
      return addChatMessage({
        tenantId: input.tenantId,
        conversation,
        senderId: input.clientId,
        body: input.body
      });
    },
    async createStaffChatMessage(input) {
      const conversation = getChatConversation(input.tenantId, input.conversationId);
      if (!conversation || conversation.status !== 'open') return null;
      return addChatMessage({
        tenantId: input.tenantId,
        conversation,
        senderId: input.senderId,
        body: input.body
      });
    },
    async updateChatConversationStatus(input) {
      const conversation = getChatConversation(input.tenantId, input.conversationId);
      if (!conversation) return null;
      conversation.status = input.status;
      conversation.updatedAt = new Date();
      calls.chatAudits.push('CHAT_CONVERSATION_STATUS_UPDATED');
      return chatSummary(conversation);
    },
    async submitClientChatSatisfaction(input) {
      const conversation = chatConversations.find((item) =>
        item.tenantId === input.tenantId && item.clientId === input.clientId
      );
      if (!conversation || conversation.status !== 'closed') return null;
      if (conversation.satisfactionRating === null) {
        conversation.satisfactionRating = input.rating;
        calls.chatAudits.push('CHAT_SATISFACTION_SUBMITTED');
      }
      return chatSummary(conversation);
    },
    async getPublicAppConfiguration() {
      return null;
    },
    async getTenantAppConfiguration(activeTenantId) {
      return activeTenantId === tenantId ? configuration : null;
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
    async getTenantErpIntegration(id, provider) {
      calls.requestedTenantIds.push(id);
      return integration?.provider === provider ? integration : null;
    },
    async saveTenantErpIntegration({ tenantId: id, provider, credentialsEncrypted, settings }) {
      calls.requestedTenantIds.push(id);
      if (id !== tenantId) return null;
      calls.saved += 1;
      integration = {
        id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        provider,
        credentialsEncrypted: JSON.parse(JSON.stringify(credentialsEncrypted)),
        settings,
        status: 'configured',
        lastCheckedAt: null
      };
      return integration;
    },
    async recordTenantErpIntegrationTest({ tenantId: id, provider, connected, errorCode }) {
      calls.requestedTenantIds.push(id);
      calls.tests.push({ connected, ...(errorCode ? { errorCode } : {}) });
      if (!integration || id !== tenantId || integration.provider !== provider) return null;
      integration = {
        ...integration,
        status: connected ? 'connected' : 'error',
        lastCheckedAt: new Date()
      };
      return integration;
    },
    async checkConnection() {},
    async disconnect() {}
  };
  return {
    database,
    calls,
    client,
    configuration,
    notifications,
    maintenanceSchedules,
    getIntegration: () => integration
  };
}

function withEncryptionKey(t: test.TestContext) {
  const previousKey = process.env.INTEGRATION_ENCRYPTION_KEY;
  process.env.INTEGRATION_ENCRYPTION_KEY = 'ab'.repeat(32);
  t.after(() => {
    if (previousKey === undefined) delete process.env.INTEGRATION_ENCRYPTION_KEY;
    else process.env.INTEGRATION_ENCRYPTION_KEY = previousKey;
  });
}

test('tenant admins can save encrypted SGP credentials without receiving secrets back', async (t) => {
  withEncryptionKey(t);
  const { database, calls, getIntegration } = createFixture();
  const app = buildApp({ database, jwtSecret, logger: false });
  t.after(() => app.close());
  await app.ready();

  const token = app.jwt.sign({
    sub: adminId,
    role: UserRole.TENANT_ADMIN,
    tenantId,
    sid: `session-${adminId}`
  }, { expiresIn: 60 });
  const response = await app.inject({
    method: 'PUT',
    url: `/api/v1/tenants/${tenantId}/integrations/sgp`,
    headers: { authorization: `Bearer ${token}` },
    payload: { credentials: { server: 'https://api.sgp.net.br', app: 'provider-app', token: 'private-sgp-token' } }
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.includes('private-sgp-token'), false);
  assert.equal(response.body.includes('credentialsEncrypted'), false);
  assert.equal(calls.saved, 1);
  assert.equal(response.json().data.integration.server, 'https://api.sgp.net.br');
  assert.deepEqual(decryptCredentials(getIntegration()?.credentialsEncrypted), {
    server: 'https://api.sgp.net.br',
    app: 'provider-app',
    token: 'private-sgp-token'
  });
  assert.equal(JSON.stringify(getIntegration()?.credentialsEncrypted).includes('private-sgp-token'), false);

  const invalidServerResponse = await app.inject({
    method: 'PUT',
    url: `/api/v1/tenants/${tenantId}/integrations/sgp`,
    headers: { authorization: ['Bearer', token].join(' ') },
    payload: { credentials: { server: 'http://127.0.0.1', app: 'provider-app', token: 'private-sgp-token' } }
  });
  assert.equal(invalidServerResponse.statusCode, 400);
  assert.equal(invalidServerResponse.json().error.code, 'SGP_SERVER_URL_INVALID');
  assert.equal(calls.saved, 1);
});

test('SGP test uses stored credentials and persists only connection status', async (t) => {
  withEncryptionKey(t);
  const { database, getIntegration } = createFixture();
  const app = buildApp({ database, jwtSecret, logger: false });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), 'https://api.sgp.net.br/custom/api/ura/empresas/');
    assert.equal(init?.method, 'POST');
    const form = new URLSearchParams(String(init?.body));
    assert.equal(form.get('app'), 'provider-app');
    assert.equal(form.get('token'), 'private-sgp-token');
    return new Response(JSON.stringify([{ id: 1 }]), { status: 200 });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    return app.close();
  });
  await app.ready();

  const token = app.jwt.sign({
    sub: adminId,
    role: UserRole.TENANT_ADMIN,
    tenantId,
    sid: `session-${adminId}`
  }, { expiresIn: 60 });
  const headers = { authorization: `Bearer ${token}` };
  await app.inject({
    method: 'PUT',
    url: `/api/v1/tenants/${tenantId}/integrations/sgp`,
    headers,
    payload: { credentials: { server: 'https://api.sgp.net.br/custom', app: 'provider-app', token: 'private-sgp-token' } }
  });
  const response = await app.inject({
    method: 'POST',
    url: `/api/v1/tenants/${tenantId}/integrations/sgp/test`,
    headers
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.includes('private-sgp-token'), false);
  assert.equal(response.json().data.integration.server, 'https://api.sgp.net.br/custom');
  assert.equal(getIntegration()?.status, 'connected');
  assert.ok(getIntegration()?.lastCheckedAt instanceof Date);
});

test('ERP credentials are not persisted when encryption is unavailable', async (t) => {
  const previousKey = process.env.INTEGRATION_ENCRYPTION_KEY;
  delete process.env.INTEGRATION_ENCRYPTION_KEY;
  const { database, calls } = createFixture();
  const app = buildApp({ database, jwtSecret, logger: false });
  t.after(() => {
    if (previousKey === undefined) delete process.env.INTEGRATION_ENCRYPTION_KEY;
    else process.env.INTEGRATION_ENCRYPTION_KEY = previousKey;
    return app.close();
  });
  await app.ready();

  const token = app.jwt.sign({
    sub: adminId,
    role: UserRole.TENANT_ADMIN,
    tenantId,
    sid: `session-${adminId}`
  }, { expiresIn: 60 });
  const response = await app.inject({
    method: 'PUT',
    url: `/api/v1/tenants/${tenantId}/integrations/sgp`,
    headers: { authorization: `Bearer ${token}` },
    payload: { credentials: { server: 'https://api.sgp.net.br', app: 'provider-app', token: 'private-sgp-token' } }
  });

  assert.equal(response.statusCode, 503);
  assert.equal(calls.saved, 0);
  assert.equal(response.body.includes('private-sgp-token'), false);
});

test('ERP integration routes prevent cross-tenant access and avoid exposing credentials on failure', async (t) => {
  withEncryptionKey(t);
  const { database, calls } = createFixture();
  const app = buildApp({ database, jwtSecret, logger: false });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'invalid token' }), { status: 401 });
  t.after(() => {
    globalThis.fetch = originalFetch;
    return app.close();
  });
  await app.ready();

  const tokenFor = (userId: string, activeTenantId: string) => app.jwt.sign({
    sub: userId,
    role: UserRole.TENANT_ADMIN,
    tenantId: activeTenantId,
    sid: `session-${userId}`
  }, { expiresIn: 60 });
  const headers = { authorization: `Bearer ${tokenFor(adminId, tenantId)}` };
  const otherTenantHeaders = { authorization: `Bearer ${tokenFor(otherAdminId, otherTenantId)}` };

  const denied = await app.inject({
    method: 'GET',
    url: `/api/v1/tenants/${tenantId}/integrations/sgp`,
    headers: otherTenantHeaders
  });
  assert.equal(denied.statusCode, 403);
  assert.equal(calls.requestedTenantIds.length, 0);

  await app.inject({
    method: 'PUT',
    url: `/api/v1/tenants/${tenantId}/integrations/sgp`,
    headers,
    payload: { credentials: { server: 'https://api.sgp.net.br', app: 'provider-app', token: 'private-sgp-token' } }
  });
  const failedTest = await app.inject({
    method: 'POST',
    url: `/api/v1/tenants/${tenantId}/integrations/sgp/test`,
    headers
  });

  assert.equal(failedTest.statusCode, 502);
  assert.equal(failedTest.body.includes('private-sgp-token'), false);
  assert.equal(JSON.parse(failedTest.body).error.code, 'SGP_CREDENTIALS_REJECTED');
});

test('ERP credential encryption rejects invalid keys and tampered data', async (t) => {
  const previousKey = process.env.INTEGRATION_ENCRYPTION_KEY;
  delete process.env.INTEGRATION_ENCRYPTION_KEY;
  assert.throws(() => encryptCredentials({ server: 'https://api.sgp.net.br', app: 'provider-app', token: 'private-sgp-token' }), /not configured correctly/i);
  process.env.INTEGRATION_ENCRYPTION_KEY = 'ab'.repeat(32);
  t.after(() => {
    if (previousKey === undefined) delete process.env.INTEGRATION_ENCRYPTION_KEY;
    else process.env.INTEGRATION_ENCRYPTION_KEY = previousKey;
  });
  assert.throws(() => decryptCredentials({
    version: 1,
    algorithm: 'aes-256-gcm',
    iv: '00'.repeat(12),
    authTag: '00'.repeat(16),
    ciphertext: '0011'
  }), /could not be decrypted/i);
});

test('client data routes use tenant-scoped SGP mappings and enforce features', async (t) => {
  withEncryptionKey(t);
  const { database, calls, configuration } = createFixture();
  await database.saveTenantErpIntegration({
    tenantId,
    actorId: adminId,
    provider: 'sgp',
    credentialsEncrypted: encryptCredentials({ server: 'https://api.sgp.net.br', app: 'provider-app', token: 'private-sgp-token' })
  });
  await database.recordTenantErpIntegrationTest({
    tenantId,
    actorId: adminId,
    provider: 'sgp',
    connected: true
  });

  const app = buildApp({ database, jwtSecret, logger: false });
  const originalFetch = globalThis.fetch;
  const requestedForms: URLSearchParams[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const form = new URLSearchParams(String(init?.body));
    requestedForms.push(form);
    if (url.pathname.endsWith('/consultacliente/')) {
      return new Response(JSON.stringify({
        contratos: [{
          contratoId: 'sgp-contract-1',
          contratoStatusDisplay: 'Ativo',
          planointernet: 'Fibra 600',
          planointernet_valor: 69.9,
          servico_tipo_conexao: 'Fibra',
          servico_login: 'test-pppoe-user'
        }]
      }), { status: 200 });
    }
    if (url.pathname.endsWith('/radacct/list/all/')) {
      return new Response(JSON.stringify({
        paggination: { total: 1, limit: 10, returned: 1, offset: 0 },
        result: [{ pppoe_login: 'test-pppoe-user', online: true, ip: '192.0.2.10' }]
      }), { status: 200 });
    }
    if (url.pathname.endsWith('/titulos/')) {
      return new Response(JSON.stringify({
        faturas: [{
          id: 'invoice-1',
          vencimento: '31/12/2030',
          valor: '55,90',
          status: 'Pendente'
        }]
      }), { status: 200 });
    }
    if (url.pathname.endsWith('/chamado/list/')) {
      return new Response(JSON.stringify([{
        os_id: 'ticket-1',
        os_data_cadastro: '2026-01-02',
        os_status_descricao: 'open',
        os_conteudo: 'Connection issue'
      }]), { status: 200 });
    }
    if (url.pathname.endsWith('/chamado/')) {
      return new Response(JSON.stringify({ os_id: 'ticket-2' }), { status: 200 });
    }
    throw new Error(`Unexpected SGP endpoint: ${url.pathname}`);
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    return app.close();
  });
  await app.ready();

  const tokenForClient = (userId: string, activeTenantId: string) => app.jwt.sign({
    sub: userId,
    role: UserRole.CLIENT,
    tenantId: activeTenantId,
    sid: `session-${userId}`
  }, { expiresIn: 60 });
  const headers = { authorization: `Bearer ${tokenForClient(clientId, tenantId)}` };

  const connection = await app.inject({ method: 'GET', url: '/api/v1/client/connection', headers });
  assert.equal(connection.statusCode, 200);
  assert.equal(connection.json().data.status.plan, 'Fibra 600');
  assert.equal(connection.json().data.status.planPrice, 69.9);
  assert.equal(connection.json().data.status.contractStatus, 'Ativo');
  assert.equal(connection.json().data.status.status, 'online');
  assert.equal(connection.json().data.status.ip, '192.0.2.10');
  assert.equal(connection.body.includes('test-pppoe-user'), false);
  assert.equal(connection.body.includes('private-sgp-token'), false);

  const billing = await app.inject({ method: 'GET', url: '/api/v1/client/billing', headers });
  assert.equal(billing.statusCode, 200);
  assert.equal(billing.json().data.billing.invoices[0].amount, 55.9);

  const tickets = await app.inject({ method: 'GET', url: '/api/v1/client/tickets', headers });
  assert.equal(tickets.statusCode, 200);
  assert.equal(tickets.json().data.tickets[0].id, 'ticket-1');

  const createdTicket = await app.inject({
    method: 'POST',
    url: '/api/v1/client/tickets',
    headers,
    payload: { title: 'Sem conexão', description: 'Estou sem internet', priority: 'high' }
  });
  assert.equal(createdTicket.statusCode, 201);
  assert.equal(createdTicket.json().data.ticket.id, 'ticket-2');

  assert.equal(requestedForms[0].get('contrato'), 'sgp-contract-1');
  assert.equal(requestedForms[1].get('username'), 'test-pppoe-user');
  assert.equal(requestedForms[2].get('cliente'), 'sgp-customer-1');
  assert.equal(requestedForms[2].get('contrato'), 'sgp-contract-1');
  assert.ok(calls.dataAccess.some((entry) => entry.operation === 'create_ticket'));

  const crossTenant = await app.inject({
    method: 'GET',
    url: '/api/v1/client/billing',
    headers: { authorization: `Bearer ${tokenForClient(otherClientId, otherTenantId)}` }
  });
  assert.equal(crossTenant.statusCode, 404);
  assert.equal(requestedForms.length, 5);

  configuration.features.tickets = false;
  const disabledFeature = await app.inject({ method: 'GET', url: '/api/v1/client/tickets', headers });
  assert.equal(disabledFeature.statusCode, 403);
  assert.equal(disabledFeature.json().error.code, 'FEATURE_DISABLED');
  assert.equal(requestedForms.length, 4);
});

test('SGP-authenticated clients can load telephone contract data without an ERP customer mapping', async (t) => {
  withEncryptionKey(t);
  const { database, client } = createFixture();
  client.erpCustomerId = null;
  await database.saveTenantErpIntegration({
    tenantId,
    actorId: adminId,
    provider: 'sgp',
    credentialsEncrypted: encryptCredentials({ server: 'https://api.sgp.net.br', app: 'provider-app', token: 'private-sgp-token' })
  });
  await database.recordTenantErpIntegrationTest({
    tenantId,
    actorId: adminId,
    provider: 'sgp',
    connected: true
  });

  const app = buildApp({ database, jwtSecret, logger: false });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    assert.ok(new URL(String(input)).pathname.endsWith('/consultacliente/'));
    assert.equal(new URLSearchParams(String(init?.body)).get('contrato'), 'sgp-contract-1');
    return new Response(JSON.stringify({
      contratos: [{
        contratoId: 'sgp-contract-1',
        contratoStatusDisplay: 'Ativo',
        planointernet: ' ',
        servico_plano: 'Telefonia IP',
        servico_tipo_conexao: 'Telefonia'
      }]
    }), { status: 200 });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    return app.close();
  });
  await app.ready();

  const token = app.jwt.sign({
    sub: clientId,
    role: UserRole.CLIENT,
    tenantId,
    sid: `session-${clientId}`
  }, { expiresIn: 60 });
  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/client/connection',
    headers: { authorization: `Bearer ${token}` }
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data.status.plan, 'Telefonia IP');
  assert.equal(response.json().data.status.connectionType, 'Telefonia');
  assert.equal(response.json().data.status.status, 'unknown');
  assert.match(response.json().data.status.statusMessage, /telefonia/i);
});

test('clients can choose only contracts linked by their tenant administrator', async (t) => {
  withEncryptionKey(t);
  const { database } = createFixture();
  await database.saveTenantErpIntegration({
    tenantId,
    actorId: adminId,
    provider: 'sgp',
    credentialsEncrypted: encryptCredentials({ server: 'https://api.sgp.net.br', app: 'provider-app', token: 'private-sgp-token' })
  });
  await database.recordTenantErpIntegrationTest({
    tenantId,
    actorId: adminId,
    provider: 'sgp',
    connected: true
  });

  const app = buildApp({
    database,
    jwtSecret,
    logger: false,
    publishTenantUpdate: async () => {}
  });
  const originalFetch = globalThis.fetch;
  const requestedForms: URLSearchParams[] = [];
  globalThis.fetch = async (input, init) => {
    const form = new URLSearchParams(String(init?.body));
    requestedForms.push(form);
    if (new URL(String(input)).pathname.endsWith('/consultacliente/')) {
      const contractId = form.get('contrato') || 'sgp-contract-1';
      return new Response(JSON.stringify({
        contratos: [{
          contratoId: contractId,
          contratoStatusDisplay: 'Ativo',
          planointernet: contractId === 'sgp-contract-2' ? 'Fibra 800' : 'Fibra 600',
          servico_tipo_conexao: 'Fibra'
        }]
      }), { status: 200 });
    }
    if (new URL(String(input)).pathname.endsWith('/chamado/')) {
      return new Response(JSON.stringify({ os_id: 'ticket-selected-contract' }), { status: 200 });
    }
    throw new Error(`Unexpected SGP endpoint: ${String(input)}`);
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    return app.close();
  });
  await app.ready();

  const tokenFor = (userId: string, role: UserRole) => app.jwt.sign({
    sub: userId,
    role,
    tenantId,
    sid: `session-${userId}`
  }, { expiresIn: 60 });
  const clientHeaders = { authorization: `Bearer ${tokenFor(clientId, UserRole.CLIENT)}` };
  const adminHeaders = { authorization: `Bearer ${tokenFor(adminId, UserRole.TENANT_ADMIN)}` };

  const initialContracts = await app.inject({
    method: 'GET',
    url: '/api/v1/client/contracts',
    headers: clientHeaders
  });
  assert.equal(initialContracts.statusCode, 200);
  assert.deepEqual(initialContracts.json().data.contracts, [
    { contractId: 'sgp-contract-1', isPrimary: true }
  ]);

  const unlinkedContract = await app.inject({
    method: 'GET',
    url: '/api/v1/client/connection?contractId=sgp-contract-2',
    headers: clientHeaders
  });
  assert.equal(unlinkedContract.statusCode, 404);
  assert.equal(requestedForms.length, 0);

  const added = await app.inject({
    method: 'POST',
    url: `/api/v1/tenants/${tenantId}/clients/${clientId}/contracts`,
    headers: adminHeaders,
    payload: { erpContractId: 'sgp-contract-2' }
  });
  assert.equal(added.statusCode, 201);
  assert.equal(added.json().data.contracts.length, 2);

  const selectedConnection = await app.inject({
    method: 'GET',
    url: '/api/v1/client/connection?contractId=sgp-contract-2',
    headers: clientHeaders
  });
  assert.equal(selectedConnection.statusCode, 200);
  assert.equal(selectedConnection.json().data.status.plan, 'Fibra 800');
  assert.equal(requestedForms[0].get('contrato'), 'sgp-contract-2');

  const selectedTicket = await app.inject({
    method: 'POST',
    url: '/api/v1/client/tickets?contractId=sgp-contract-2',
    headers: clientHeaders,
    payload: { title: 'Suporte', description: 'Preciso de ajuda', priority: 'medium' }
  });
  assert.equal(selectedTicket.statusCode, 201);
  assert.equal(requestedForms[1].get('contrato'), 'sgp-contract-2');

  const cannotRemovePrimary = await app.inject({
    method: 'DELETE',
    url: `/api/v1/tenants/${tenantId}/clients/${clientId}/contracts/sgp-contract-1`,
    headers: adminHeaders
  });
  assert.equal(cannotRemovePrimary.statusCode, 409);

  const removed = await app.inject({
    method: 'DELETE',
    url: `/api/v1/tenants/${tenantId}/clients/${clientId}/contracts/sgp-contract-2`,
    headers: adminHeaders
  });
  assert.equal(removed.statusCode, 200);
  assert.equal(removed.json().data.contracts.length, 1);
  const removedContractAccess = await app.inject({
    method: 'GET',
    url: '/api/v1/client/connection?contractId=sgp-contract-2',
    headers: clientHeaders
  });
  assert.equal(removedContractAccess.statusCode, 404);
  assert.equal(requestedForms.length, 2);
});

test('client data overview only fetches enabled data and returns a combined portal summary', async (t) => {
  withEncryptionKey(t);
  const { database, configuration } = createFixture();
  await database.saveTenantErpIntegration({
    tenantId,
    actorId: adminId,
    provider: 'sgp',
    credentialsEncrypted: encryptCredentials({ server: 'https://api.sgp.net.br', app: 'provider-app', token: 'private-sgp-token' })
  });
  await database.recordTenantErpIntegrationTest({
    tenantId,
    actorId: adminId,
    provider: 'sgp',
    connected: true
  });
  configuration.features.billing = false;
  configuration.features.tickets = false;

  const app = buildApp({ database, jwtSecret, logger: false });
  const originalFetch = globalThis.fetch;
  const requestedPaths: string[] = [];
  globalThis.fetch = async (input) => {
    const path = new URL(String(input)).pathname;
    requestedPaths.push(path);
    return new Response(JSON.stringify({
      contratos: [{
        contratoId: 'sgp-contract-1',
        contratoStatusDisplay: 'Ativo',
        planointernet: 'Fibra 600',
        servico_tipo_conexao: 'Fibra',
        rua: 'Rua das Flores',
        numero: 123,
        bairro: 'Centro',
        cidade: 'Campinas'
      }]
    }), { status: 200 });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    return app.close();
  });
  await app.ready();

  const token = app.jwt.sign({
    sub: clientId,
    role: UserRole.CLIENT,
    tenantId,
    sid: `session-${clientId}`
  }, { expiresIn: 60 });
  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/client/overview',
    headers: { authorization: `Bearer ${token}` }
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data.overview.tenantName, 'Provider');
  assert.equal(response.json().data.overview.customer.plan, 'Fibra 600');
  assert.equal(
    response.json().data.overview.customer.installationAddress,
    'Rua das Flores, 123 · Centro · Campinas'
  );
  assert.deepEqual(requestedPaths, ['/api/ura/consultacliente/']);
});

test('notifications are tenant scoped, scheduled, targeted, and read per client', async (t) => {
  const { database, calls, configuration } = createFixture();
  const app = buildApp({ database, jwtSecret, logger: false });
  t.after(() => app.close());
  await app.ready();

  const tokenFor = (userId: string, role: string, activeTenantId: string) => app.jwt.sign({
    sub: userId,
    role,
    tenantId: activeTenantId,
    sid: `session-${userId}`
  }, { expiresIn: 60 });
  const adminHeaders = { authorization: `Bearer ${tokenFor(adminId, UserRole.TENANT_ADMIN, tenantId)}` };
  const clientHeaders = { authorization: `Bearer ${tokenFor(clientId, UserRole.CLIENT, tenantId)}` };
  const otherClientHeaders = { authorization: `Bearer ${tokenFor(secondaryClientId, UserRole.CLIENT, tenantId)}` };
  const otherTenantAdminHeaders = { authorization: `Bearer ${tokenFor(otherAdminId, UserRole.TENANT_ADMIN, otherTenantId)}` };
  const now = new Date();
  const expiration = new Date(now.getTime() + 60 * 60 * 1000).toISOString();

  const targeted = await app.inject({
    method: 'POST',
    url: `/api/v1/tenants/${tenantId}/notifications`,
    headers: adminHeaders,
    payload: {
      title: 'Aviso direcionado',
      message: 'Comunicado privado ao cliente.',
      type: 'warning',
      status: 'active',
      startsAt: new Date(now.getTime() - 1000).toISOString(),
      expiresAt: expiration,
      targetUserId: clientId
    }
  });
  assert.equal(targeted.statusCode, 201);
  assert.equal('targetUser' in targeted.json().data.notification, false);
  assert.equal('targetUserId' in targeted.json().data.notification, false);

  const scheduled = await app.inject({
    method: 'POST',
    url: `/api/v1/tenants/${tenantId}/notifications`,
    headers: adminHeaders,
    payload: {
      title: 'Aviso agendado',
      message: 'Ainda não deve aparecer no app.',
      type: 'information',
      status: 'active',
      startsAt: new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
      expiresAt: new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString()
    }
  });
  assert.equal(scheduled.statusCode, 201);

  const adminList = await app.inject({
    method: 'GET',
    url: `/api/v1/tenants/${tenantId}/notifications?limit=10`,
    headers: adminHeaders
  });
  assert.equal(adminList.statusCode, 200);
  assert.equal(adminList.json().data.total, 2);

  const clientList = await app.inject({
    method: 'GET',
    url: '/api/v1/client/notifications',
    headers: clientHeaders
  });
  assert.equal(clientList.statusCode, 200);
  assert.deepEqual(clientList.json().data.notifications.map((item: { id: string }) => item.id), [notificationOneId]);

  const otherClientList = await app.inject({
    method: 'GET',
    url: '/api/v1/client/notifications',
    headers: otherClientHeaders
  });
  assert.equal(otherClientList.statusCode, 200);
  assert.equal(otherClientList.json().data.notifications.length, 0);

  const hiddenRead = await app.inject({
    method: 'PATCH',
    url: `/api/v1/client/notifications/${notificationOneId}/read`,
    headers: otherClientHeaders
  });
  assert.equal(hiddenRead.statusCode, 404);

  const markRead = await app.inject({
    method: 'PATCH',
    url: `/api/v1/client/notifications/${notificationOneId}/read`,
    headers: clientHeaders
  });
  assert.equal(markRead.statusCode, 200);
  const alreadyRead = await app.inject({
    method: 'PATCH',
    url: `/api/v1/client/notifications/${notificationOneId}/read`,
    headers: clientHeaders
  });
  assert.equal(alreadyRead.statusCode, 200);
  const updatedClientList = await app.inject({
    method: 'GET',
    url: '/api/v1/client/notifications',
    headers: clientHeaders
  });
  assert.equal(updatedClientList.json().data.notifications[0].read, true);

  const crossTenant = await app.inject({
    method: 'GET',
    url: `/api/v1/tenants/${tenantId}/notifications`,
    headers: otherTenantAdminHeaders
  });
  assert.equal(crossTenant.statusCode, 403);

  const deactivated = await app.inject({
    method: 'PATCH',
    url: `/api/v1/tenants/${tenantId}/notifications/${notificationOneId}`,
    headers: adminHeaders,
    payload: { status: 'inactive' }
  });
  assert.equal(deactivated.statusCode, 200);
  assert.equal(deactivated.json().data.notification.status, 'inactive');

  configuration.features.notifications = false;
  const disabled = await app.inject({
    method: 'GET',
    url: '/api/v1/client/notifications',
    headers: clientHeaders
  });
  assert.equal(disabled.statusCode, 403);
  assert.equal(disabled.json().error.code, 'FEATURE_DISABLED');
  assert.deepEqual(calls.notificationAudits, [
    'NOTIFICATION_CREATED',
    'NOTIFICATION_CREATED',
    'NOTIFICATION_STATUS_UPDATED'
  ]);
});

test('maintenance is tenant scoped, validated, manageable, and filtered by client and ERP plan', async (t) => {
  withEncryptionKey(t);
  const { database, calls, configuration } = createFixture();
  await database.saveTenantErpIntegration({
    tenantId,
    actorId: adminId,
    provider: 'sgp',
    credentialsEncrypted: encryptCredentials({ server: 'https://api.sgp.net.br', app: 'provider-app', token: 'private-sgp-token' })
  });
  await database.recordTenantErpIntegrationTest({ tenantId, actorId: adminId, provider: 'sgp', connected: true });

  const app = buildApp({ database, jwtSecret, logger: false });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    assert.equal(new URL(String(input)).pathname, '/api/ura/consultacliente/');
    return new Response(JSON.stringify({
      contratos: [{
        contratoId: 'sgp-contract-1',
        contratoStatusDisplay: 'Ativo',
        planointernet: 'Fibra 600',
        servico_tipo_conexao: 'Fibra'
      }]
    }), { status: 200 });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    return app.close();
  });
  await app.ready();

  const adminToken = app.jwt.sign({
    sub: adminId,
    role: UserRole.TENANT_ADMIN,
    tenantId,
    sid: `session-${adminId}`
  }, { expiresIn: 60 });
  const clientToken = app.jwt.sign({
    sub: clientId,
    role: UserRole.CLIENT,
    tenantId,
    sid: `session-${clientId}`
  }, { expiresIn: 60 });
  const otherTenantToken = app.jwt.sign({
    sub: otherAdminId,
    role: UserRole.TENANT_ADMIN,
    tenantId: otherTenantId,
    sid: `session-${otherAdminId}`
  }, { expiresIn: 60 });
  const adminHeaders = { authorization: `Bearer ${adminToken}` };
  const clientHeaders = { authorization: `Bearer ${clientToken}` };
  const otherTenantHeaders = { authorization: `Bearer ${otherTenantToken}` };
  const startsAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const endsAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const createSchedule = (overrides: Record<string, unknown> = {}) => ({
    title: 'Manutenção programada',
    description: 'Interrupção temporária do serviço.',
    startsAt,
    endsAt,
    status: 'scheduled',
    affectedAreas: ['Centro'],
    affectedPlans: [],
    affectedCustomers: [],
    ...overrides
  });

  const created = await app.inject({
    method: 'POST',
    url: `/api/v1/tenants/${tenantId}/maintenance`,
    headers: adminHeaders,
    payload: createSchedule()
  });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(created.json().data.maintenance.id, maintenanceOneId);

  const planMatch = await app.inject({
    method: 'POST',
    url: `/api/v1/tenants/${tenantId}/maintenance`,
    headers: adminHeaders,
    payload: createSchedule({ title: 'Plano Fibra 600', affectedPlans: ['Fibra 600'] })
  });
  assert.equal(planMatch.statusCode, 201);
  const planMismatch = await app.inject({
    method: 'POST',
    url: `/api/v1/tenants/${tenantId}/maintenance`,
    headers: adminHeaders,
    payload: createSchedule({ title: 'Plano Fibra 300', affectedPlans: ['Fibra 300'] })
  });
  assert.equal(planMismatch.statusCode, 201);
  const customerMismatch = await app.inject({
    method: 'POST',
    url: `/api/v1/tenants/${tenantId}/maintenance`,
    headers: adminHeaders,
    payload: createSchedule({ title: 'Outro cliente', affectedCustomers: [secondaryClientId] })
  });
  assert.equal(customerMismatch.statusCode, 201);

  const invalidDates = await app.inject({
    method: 'POST',
    url: `/api/v1/tenants/${tenantId}/maintenance`,
    headers: adminHeaders,
    payload: createSchedule({ startsAt: endsAt, endsAt: startsAt })
  });
  assert.equal(invalidDates.statusCode, 400);

  const list = await app.inject({
    method: 'GET',
    url: `/api/v1/tenants/${tenantId}/maintenance?limit=10`,
    headers: adminHeaders
  });
  assert.equal(list.statusCode, 200);
  assert.equal(list.json().data.total, 4);

  const updated = await app.inject({
    method: 'PUT',
    url: `/api/v1/tenants/${tenantId}/maintenance/${maintenanceOneId}`,
    headers: adminHeaders,
    payload: createSchedule({ title: 'Manutenção atualizada' })
  });
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.json().data.maintenance.title, 'Manutenção atualizada');

  const clientList = await app.inject({
    method: 'GET',
    url: '/api/v1/client/maintenance',
    headers: clientHeaders
  });
  assert.equal(clientList.statusCode, 200);
  assert.deepEqual(clientList.json().data.maintenance.map((item: { title: string }) => item.title).sort(), [
    'Manutenção atualizada',
    'Plano Fibra 600'
  ]);

  const crossTenant = await app.inject({
    method: 'GET',
    url: `/api/v1/tenants/${tenantId}/maintenance`,
    headers: otherTenantHeaders
  });
  assert.equal(crossTenant.statusCode, 403);

  const deleted = await app.inject({
    method: 'DELETE',
    url: `/api/v1/tenants/${tenantId}/maintenance/${maintenanceFourId}`,
    headers: adminHeaders
  });
  assert.equal(deleted.statusCode, 200);
  assert.deepEqual(calls.maintenanceAudits, [
    'MAINTENANCE_CREATED',
    'MAINTENANCE_CREATED',
    'MAINTENANCE_CREATED',
    'MAINTENANCE_CREATED',
    'MAINTENANCE_UPDATED',
    'MAINTENANCE_DELETED'
  ]);

  configuration.features.maintenance = false;
  const disabled = await app.inject({
    method: 'GET',
    url: '/api/v1/client/maintenance',
    headers: clientHeaders
  });
  assert.equal(disabled.statusCode, 403);
  assert.equal(disabled.json().error.code, 'FEATURE_DISABLED');
});

test('live chat persists tenant-scoped client and staff messages and controls conversation status', async (t) => {
  const { database, calls, configuration } = createFixture();
  const publishedChatStatuses: Array<{ tenantId: string; conversationId: string; status: 'open' | 'closed' }> = [];
  const app = buildApp({
    database,
    jwtSecret,
    logger: false,
    publishChatConversationStatus: async (activeTenantId, conversationId, status) => {
      publishedChatStatuses.push({ tenantId: activeTenantId, conversationId, status });
    }
  });
  t.after(() => app.close());
  await app.ready();

  const signToken = (userId: string, role: UserRole, activeTenantId: string) => app.jwt.sign({
    sub: userId,
    role,
    tenantId: activeTenantId,
    sid: `session-${userId}`
  }, { expiresIn: 60 });
  const adminHeaders = { authorization: `Bearer ${signToken(adminId, UserRole.TENANT_ADMIN, tenantId)}` };
  const clientHeaders = { authorization: `Bearer ${signToken(clientId, UserRole.CLIENT, tenantId)}` };
  const otherTenantHeaders = { authorization: `Bearer ${signToken(otherAdminId, UserRole.TENANT_ADMIN, otherTenantId)}` };

  const emptyHistory = await app.inject({
    method: 'GET',
    url: '/api/v1/client/chat/messages',
    headers: clientHeaders
  });
  assert.equal(emptyHistory.statusCode, 200);
  assert.equal(emptyHistory.json().data.conversation, null);
  assert.deepEqual(emptyHistory.json().data.messages, []);

  const clientContext = await app.inject({
    method: 'GET',
    url: '/api/v1/chat/socket-context',
    headers: clientHeaders
  });
  assert.equal(clientContext.statusCode, 200);
  assert.equal(clientContext.json().data.context.conversationId, null);

  const firstMessage = await app.inject({
    method: 'POST',
    url: '/api/v1/client/chat/messages',
    headers: clientHeaders,
    payload: { body: 'Olá, preciso de ajuda.' }
  });
  assert.equal(firstMessage.statusCode, 201);
  assert.equal(firstMessage.json().data.message.senderRole, UserRole.CLIENT);
  const conversationId = firstMessage.json().data.conversation.id;

  const adminList = await app.inject({
    method: 'GET',
    url: `/api/v1/tenants/${tenantId}/chat/conversations`,
    headers: adminHeaders
  });
  assert.equal(adminList.statusCode, 200);
  assert.equal(adminList.json().data.total, 1);
  assert.equal('email' in adminList.json().data.items[0].client, false);

  const messages = await app.inject({
    method: 'GET',
    url: `/api/v1/tenants/${tenantId}/chat/conversations/${conversationId}/messages`,
    headers: adminHeaders
  });
  assert.equal(messages.statusCode, 200);
  assert.equal(messages.json().data.messages[0].body, 'Olá, preciso de ajuda.');

  const reply = await app.inject({
    method: 'POST',
    url: `/api/v1/tenants/${tenantId}/chat/conversations/${conversationId}/messages`,
    headers: adminHeaders,
    payload: { body: 'Claro, vamos ajudar.' }
  });
  assert.equal(reply.statusCode, 201);
  assert.equal(reply.json().data.message.senderRole, UserRole.TENANT_ADMIN);

  const clientHistory = await app.inject({
    method: 'GET',
    url: '/api/v1/client/chat/messages',
    headers: clientHeaders
  });
  assert.deepEqual(clientHistory.json().data.messages.map((item: ChatMessageRecord) => item.body), [
    'Olá, preciso de ajuda.',
    'Claro, vamos ajudar.'
  ]);

  const closed = await app.inject({
    method: 'PATCH',
    url: `/api/v1/tenants/${tenantId}/chat/conversations/${conversationId}`,
    headers: adminHeaders,
    payload: { status: 'closed' }
  });
  assert.equal(closed.statusCode, 200);
  assert.equal(closed.json().data.conversation.status, 'closed');
  assert.deepEqual(publishedChatStatuses, [{ tenantId, conversationId, status: 'closed' }]);
  const satisfaction = await app.inject({
    method: 'POST',
    url: '/api/v1/client/chat/satisfaction',
    headers: clientHeaders,
    payload: { rating: 5 }
  });
  assert.equal(satisfaction.statusCode, 200);
  assert.equal(satisfaction.json().data.conversation.satisfactionRating, 5);
  const duplicateSatisfaction = await app.inject({
    method: 'POST',
    url: '/api/v1/client/chat/satisfaction',
    headers: clientHeaders,
    payload: { rating: 2 }
  });
  assert.equal(duplicateSatisfaction.statusCode, 200);
  assert.equal(duplicateSatisfaction.json().data.conversation.satisfactionRating, 5);
  const invalidSatisfaction = await app.inject({
    method: 'POST',
    url: '/api/v1/client/chat/satisfaction',
    headers: clientHeaders,
    payload: { rating: 6 }
  });
  assert.equal(invalidSatisfaction.statusCode, 400);
  const rejectedReply = await app.inject({
    method: 'POST',
    url: `/api/v1/tenants/${tenantId}/chat/conversations/${conversationId}/messages`,
    headers: adminHeaders,
    payload: { body: 'Não deve ser enviada.' }
  });
  assert.equal(rejectedReply.statusCode, 404);

  const reopened = await app.inject({
    method: 'POST',
    url: '/api/v1/client/chat/messages',
    headers: clientHeaders,
    payload: { body: 'Ainda preciso de suporte.' }
  });
  assert.equal(reopened.statusCode, 201);
  assert.equal(reopened.json().data.conversation.status, 'open');
  const ratingWhileOpen = await app.inject({
    method: 'POST',
    url: '/api/v1/client/chat/satisfaction',
    headers: clientHeaders,
    payload: { rating: 4 }
  });
  assert.equal(ratingWhileOpen.statusCode, 409);

  const crossTenant = await app.inject({
    method: 'GET',
    url: `/api/v1/tenants/${tenantId}/chat/conversations`,
    headers: otherTenantHeaders
  });
  assert.equal(crossTenant.statusCode, 403);

  configuration.features.chat = false;
  const featureDisabled = await app.inject({
    method: 'GET',
    url: '/api/v1/client/chat/messages',
    headers: clientHeaders
  });
  assert.equal(featureDisabled.statusCode, 403);
  assert.equal(featureDisabled.json().error.code, 'FEATURE_DISABLED');
  assert.deepEqual(calls.chatAudits, [
    'CHAT_MESSAGE_SENT',
    'CHAT_MESSAGE_SENT',
    'CHAT_CONVERSATION_STATUS_UPDATED',
    'CHAT_SATISFACTION_SUBMITTED',
    'CHAT_MESSAGE_SENT'
  ]);
});
