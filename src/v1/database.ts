import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient, TenantStatus, UserRole } from '../../generated/prisma/client.js';
import type {
  AuthRepository,
  AuthSessionRecord,
  AuthSessionSummary,
  AuthUser,
  RefreshTokenRecord
} from './authService.js';

class RefreshRotationAbortedError extends Error {}

function isPrismaErrorCode(error: unknown, code: string): boolean {
  return error !== null && typeof error === 'object'
    && 'code' in error && error.code === code;
}

async function enqueueNotificationPushDeliveries(
  transaction: Prisma.TransactionClient,
  notification: {
    id: string;
    tenantId: string;
    targetUserId: string | null;
    startsAt: Date;
  },
  destination = 'notifications'
) {
  const recipients = await transaction.user.findMany({
    where: {
      tenantId: notification.tenantId,
      role: UserRole.CLIENT,
      active: true,
      ...(notification.targetUserId ? { id: notification.targetUserId } : {})
    },
    select: { id: true }
  });
  if (!recipients.length) return;

  await transaction.pushDelivery.createMany({
    data: recipients.map(({ id }) => ({
      tenantId: notification.tenantId,
      userId: id,
      notificationId: notification.id,
      destination,
      nextAttemptAt: notification.startsAt
    })),
    skipDuplicates: true
  });
}

export type TenantContext = {
  id: string;
  name: string;
  status: TenantStatus;
};

export type TenantSummary = {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  createdAt: Date;
};

export type PublicProvider = {
  id: string;
  name: string;
  slug: string;
};

export type TenantAdminUser = {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  role: UserRole;
  active: boolean;
  createdAt: Date;
};

export type TenantClient = {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  role: 'CLIENT';
  active: boolean;
  erpCustomerId: string | null;
  erpContractId: string | null;
  erpContractIds: string[];
  createdAt: Date;
};

export type ClientErpContract = {
  contractId: string;
  isPrimary: boolean;
};

export type NotificationRecord = {
  id: string;
  tenantId: string;
  title: string;
  message: string;
  type: 'information' | 'warning' | 'alert';
  status: 'draft' | 'active' | 'inactive';
  startsAt: Date;
  expiresAt: Date | null;
  targetUserId: string | null;
  targetUser: { id: string; name: string } | null;
  createdAt: Date;
  updatedAt: Date;
};

export type PushDeliveryCandidate = {
  id: string;
  tenantId: string;
  userId: string;
  destination: string;
  title: string;
  message: string;
  tokens: string[];
};

export type ClientNotificationRecord = {
  id: string;
  type: 'information' | 'warning' | 'alert';
  title: string;
  message: string;
  createdAt: Date;
  read: boolean;
};

export type MaintenanceScheduleRecord = {
  id: string;
  tenantId: string;
  title: string;
  description: string;
  startsAt: Date;
  endsAt: Date;
  status: 'scheduled' | 'active' | 'completed' | 'cancelled';
  affectedAreas: string[];
  affectedPlans: string[];
  affectedCustomers: string[];
  createdAt: Date;
  updatedAt: Date;
};

export type ChatMessageRecord = {
  id: string;
  conversationId: string;
  tenantId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  body: string;
  createdAt: Date;
};

export type ChatConversationRecord = {
  id: string;
  tenantId: string;
  clientId: string;
  client: { id: string; name: string };
  status: 'open' | 'closed';
  satisfactionRating: number | null;
  createdAt: Date;
  updatedAt: Date;
  latestMessage: ChatMessageRecord | null;
};

export type PageInput = {
  limit: number;
  offset: number;
};

export type AppConfigInput = {
  branding: {
    name: string;
    logoUrl: string | null;
    primaryColor: string;
    secondaryColor: string;
    backgroundColor: string;
    theme: 'light' | 'dark' | 'system';
  };
  app: {
    name: string;
    description: string;
    supportEmail: string | null;
    privacyUrl: string | null;
    termsUrl: string | null;
  };
  login?: LoginConfiguration;
  home: Prisma.InputJsonValue;
  menu: Prisma.InputJsonValue;
  version: {
    minimumVersion: string;
    latestVersion: string;
    forceUpdate: boolean;
    maintenanceMode: boolean;
    maintenanceMessage: string | null;
  };
};

export type LoginConfiguration = {
  title: string;
  subtitle: string;
  cpfLabel: string;
  passwordLabel: string;
  buttonText: string;
  helpText: string;
  backgroundImageUrl: string | null;
};

const DEFAULT_LOGIN_CONFIGURATION: LoginConfiguration = {
  title: 'Sua conexão,\nno seu controle.',
  subtitle: '',
  cpfLabel: 'CPF ou CNPJ da Central do SGP',
  passwordLabel: 'Senha da Central',
  buttonText: 'Entrar na minha conta',
  helpText: '',
  backgroundImageUrl: null
};

export type AppBannerInput = {
  title: string;
  description: string | null;
  imageUrl: string;
  buttonText: string | null;
  actionUrl: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
  sortOrder: number;
  enabled: boolean;
};

export type AppBannerRecord = AppBannerInput & {
  id: string;
  createdAt: Date;
  updatedAt: Date;
};

export type ErpIntegrationRecord = {
  id: string;
  provider: string;
  credentialsEncrypted: Prisma.JsonValue | null;
  settings: Prisma.JsonValue;
  status: string;
  lastCheckedAt: Date | null;
};

export type RemoteAppConfiguration = {
  tenant: { id: string; slug: string };
  branding: AppConfigInput['branding'];
  app: AppConfigInput['app'];
  login: LoginConfiguration;
  features: Record<string, boolean>;
  home: Prisma.JsonValue;
  menu: Prisma.JsonValue;
  banners: AppBannerRecord[];
  maintenance: { enabled: boolean; message: string | null };
  version: AppConfigInput['version'];
  chat: { enabled: boolean };
  notifications: { enabled: boolean };
};

function isJsonObject(value: Prisma.JsonValue | undefined): value is Prisma.JsonObject {
  return value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readLoginConfiguration(settings: Prisma.JsonValue | undefined): LoginConfiguration {
  const settingsObject = isJsonObject(settings) ? settings : {};
  const login = isJsonObject(settingsObject.login) ? settingsObject.login : {};
  return {
    title: typeof login.title === 'string' ? login.title : DEFAULT_LOGIN_CONFIGURATION.title,
    subtitle: typeof login.subtitle === 'string' ? login.subtitle : DEFAULT_LOGIN_CONFIGURATION.subtitle,
    cpfLabel: typeof login.cpfLabel === 'string' ? login.cpfLabel : DEFAULT_LOGIN_CONFIGURATION.cpfLabel,
    passwordLabel: typeof login.passwordLabel === 'string' ? login.passwordLabel : DEFAULT_LOGIN_CONFIGURATION.passwordLabel,
    buttonText: typeof login.buttonText === 'string' ? login.buttonText : DEFAULT_LOGIN_CONFIGURATION.buttonText,
    helpText: typeof login.helpText === 'string' ? login.helpText : DEFAULT_LOGIN_CONFIGURATION.helpText,
    backgroundImageUrl: typeof login.backgroundImageUrl === 'string' ? login.backgroundImageUrl : null
  };
}

export const APP_FEATURES = [
  { key: 'billing', name: 'Faturamento', description: 'Consulta de faturas e pagamentos.' },
  { key: 'connection', name: 'Minha conexão', description: 'Status de conexão do cliente.' },
  { key: 'plans', name: 'Meu plano', description: 'Visualização do plano contratado.' },
  { key: 'tickets', name: 'Chamados', description: 'Abertura e acompanhamento de chamados.' },
  { key: 'maintenance', name: 'Manutenções', description: 'Avisos de manutenção programada.' },
  { key: 'chat', name: 'Atendimento via chat', description: 'Conversa com a equipe do provedor.' },
  { key: 'notifications', name: 'Notificações', description: 'Avisos e comunicações do provedor.' },
  { key: 'integrations', name: 'Integrações ERP', description: 'Conexão aos serviços operacionais do ERP.' }
] as const;

type ChatMessageWithSender = {
  id: string;
  tenantId: string;
  conversationId: string;
  senderId: string;
  body: string;
  createdAt: Date;
  sender: { name: string; role: UserRole };
};

type ChatConversationWithDetails = {
  id: string;
  tenantId: string;
  clientId: string;
  status: string;
  satisfactionRating: number | null;
  createdAt: Date;
  updatedAt: Date;
  client: { id: string; name: string };
  messages: ChatMessageWithSender[];
};

function mapChatMessage(message: ChatMessageWithSender): ChatMessageRecord {
  return {
    id: message.id,
    tenantId: message.tenantId,
    conversationId: message.conversationId,
    senderId: message.senderId,
    senderName: message.sender.name,
    senderRole: message.sender.role,
    body: message.body,
    createdAt: message.createdAt
  };
}

function mapChatConversation(conversation: ChatConversationWithDetails): ChatConversationRecord {
  return {
    id: conversation.id,
    tenantId: conversation.tenantId,
    clientId: conversation.clientId,
    client: conversation.client,
    status: conversation.status as ChatConversationRecord['status'],
    satisfactionRating: conversation.satisfactionRating,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
    latestMessage: conversation.messages[0] ? mapChatMessage(conversation.messages[0]) : null
  };
}

const DEFAULT_HOME_COMPONENTS = [
  { key: 'greeting', title: 'Saudação', icon: 'hand-wave', enabled: true, order: 0 },
  { key: 'connection', title: 'Status da conexão', icon: 'wifi', enabled: true, order: 1 },
  { key: 'plan', title: 'Meu plano', icon: 'package', enabled: true, order: 2 },
  { key: 'invoice', title: 'Fatura', icon: 'receipt', enabled: true, order: 3 },
  { key: 'shortcuts', title: 'Atalhos', icon: 'grid', enabled: true, order: 4 },
  { key: 'banner', title: 'Banners', icon: 'image', enabled: true, order: 5 },
  { key: 'maintenance', title: 'Manutenções', icon: 'wrench', enabled: true, order: 6 },
  { key: 'support', title: 'Suporte', icon: 'headset', enabled: true, order: 7 },
  { key: 'chat', title: 'Chat', icon: 'message-circle', enabled: true, order: 8 },
  { key: 'notifications', title: 'Notificações', icon: 'bell', enabled: true, order: 9 },
  { key: 'tickets', title: 'Chamados', icon: 'clipboard', enabled: true, order: 10 }
];

const DEFAULT_APP_MENU = [
  { key: 'home', title: 'Início', icon: 'home', route: '/home', enabled: true, order: 0 },
  { key: 'connection', title: 'Minha conexão', icon: 'wifi', route: '/connection', enabled: true, order: 1 },
  { key: 'billing', title: 'Financeiro', icon: 'receipt', route: '/billing', enabled: true, order: 2 },
  { key: 'plan', title: 'Meu plano', icon: 'package', route: '/plan', enabled: true, order: 3 },
  { key: 'tickets', title: 'Chamados', icon: 'clipboard', route: '/tickets', enabled: true, order: 4 },
  { key: 'support', title: 'Atendimento', icon: 'headset', route: '/support', enabled: true, order: 5 },
  { key: 'notifications', title: 'Notificações', icon: 'bell', route: '/notifications', enabled: true, order: 6 },
  { key: 'settings', title: 'Configurações', icon: 'settings', route: '/settings', enabled: true, order: 7 }
];

const HOME_FEATURES: Record<string, string> = {
  connection: 'connection',
  plan: 'plans',
  invoice: 'billing',
  maintenance: 'maintenance',
  chat: 'chat',
  notifications: 'notifications',
  tickets: 'tickets',
  support: 'chat'
};

const MENU_FEATURES: Record<string, string> = {
  connection: 'connection',
  billing: 'billing',
  plan: 'plans',
  tickets: 'tickets',
  support: 'chat',
  notifications: 'notifications'
};

function applyFeatureGates(
  items: Prisma.JsonValue,
  featureMap: Record<string, string>,
  features: Record<string, boolean>
): Prisma.JsonValue {
  if (!Array.isArray(items)) return items;
  return items.map((item) => {
    if (item === null || Array.isArray(item) || typeof item !== 'object' || typeof item.key !== 'string') {
      return item;
    }
    const featureKey = featureMap[item.key];
    if (!featureKey) return item;
    return { ...item, enabled: item.enabled === true && features[featureKey] === true };
  });
}

export interface ApiDatabase extends AuthRepository {
  findTenantById(id: string): Promise<TenantContext | null>;
  findActiveTenantBySlug(slug: string): Promise<TenantContext | null>;
  upsertSgpClientIdentity(input: {
    tenantId: string;
    name: string;
    email: string;
    passwordHash: string;
    contractIds: string[];
    centralCredentialsEncrypted: Prisma.InputJsonValue;
  }): Promise<AuthUser | null>;
  getClientSgpCentralCredentials(tenantId: string, clientId: string): Promise<unknown>;
  registerClientPushToken(input: {
    tenantId: string;
    clientId: string;
    token: string;
    platform: 'ios' | 'android';
  }): Promise<void>;
  deleteClientPushToken(input: { tenantId: string; clientId: string; token: string }): Promise<boolean>;
  createPaymentReminderNotification(input: {
    tenantId: string;
    clientId: string;
    contractId: string;
    invoiceId: string;
    dueDate: Date;
    title: string;
    message: string;
    expiresAt: Date;
  }): Promise<boolean>;
  claimPendingPushDeliveries(input: {
    now: Date;
    leaseUntil: Date;
    limit: number;
  }): Promise<PushDeliveryCandidate[]>;
  finishPushDelivery(input: {
    deliveryId: string;
    result: 'sent' | 'retry' | 'skipped';
    error?: string;
    now: Date;
  }): Promise<void>;
  listTenants(page: PageInput): Promise<{ items: TenantSummary[]; total: number }>;
  listPublicProviders(): Promise<PublicProvider[]>;
  createTenantWithAdmin(input: {
    name: string;
    slug: string;
    adminName: string;
    adminEmail: string;
    adminPasswordHash: string;
    actorId: string;
  }): Promise<TenantSummary>;
  updateTenantStatus(input: {
    tenantId: string;
    status: TenantStatus;
    actorId: string;
  }): Promise<TenantSummary | null>;
  listTenantAdminUsers(tenantId: string, page: PageInput): Promise<{ items: TenantAdminUser[]; total: number }>;
  createTenantAdminUser(input: {
    tenantId: string;
    name: string;
    email: string;
    passwordHash: string;
    role: UserRole;
    actorId: string;
  }): Promise<TenantAdminUser>;
  updateTenantAdminUser(input: {
    tenantId: string;
    userId: string;
    name?: string;
    role?: UserRole;
    active?: boolean;
    actorId: string;
  }): Promise<TenantAdminUser | null>;
  listTenantClients(tenantId: string, page: PageInput): Promise<{ items: TenantClient[]; total: number }>;
  createTenantClient(input: {
    tenantId: string;
    name: string;
    email: string;
    passwordHash: string;
    erpCustomerId: string;
    erpContractId: string;
    actorId: string;
  }): Promise<TenantClient | null>;
  updateTenantClientMapping(input: {
    tenantId: string;
    clientId: string;
    erpCustomerId: string;
    erpContractId: string;
    actorId: string;
  }): Promise<TenantClient | null>;
  listTenantClientContracts(tenantId: string, clientId: string): Promise<ClientErpContract[] | null>;
  addTenantClientContract(input: {
    tenantId: string;
    clientId: string;
    contractId: string;
    actorId: string;
  }): Promise<ClientErpContract[] | null>;
  removeTenantClientContract(input: {
    tenantId: string;
    clientId: string;
    contractId: string;
    actorId: string;
  }): Promise<{ contracts: ClientErpContract[]; deleted: boolean; primary: boolean } | null>;
  updateTenantClientStatus(input: {
    tenantId: string;
    clientId: string;
    active: boolean;
    actorId: string;
  }): Promise<TenantClient | null>;
  findTenantClient(tenantId: string, clientId: string): Promise<TenantClient | null>;
  recordClientDataAccess(input: {
    tenantId: string;
    clientId: string;
    requestId: string;
    operation: string;
  }): Promise<void>;
  listTenantNotifications(tenantId: string, page: PageInput): Promise<{ items: NotificationRecord[]; total: number }>;
  createTenantNotification(input: {
    tenantId: string;
    actorId: string;
    title: string;
    message: string;
    type: NotificationRecord['type'];
    status: NotificationRecord['status'];
    startsAt: Date;
    expiresAt: Date | null;
    targetUserId: string | null;
  }): Promise<NotificationRecord | null>;
  updateTenantNotificationStatus(input: {
    tenantId: string;
    notificationId: string;
    actorId: string;
    status: NotificationRecord['status'];
  }): Promise<NotificationRecord | null>;
  deleteTenantNotification(input: {
    tenantId: string;
    notificationId: string;
    actorId: string;
  }): Promise<boolean>;
  listClientNotifications(tenantId: string, userId: string): Promise<ClientNotificationRecord[]>;
  markClientNotificationRead(input: {
    tenantId: string;
    notificationId: string;
    userId: string;
  }): Promise<boolean>;
  listTenantMaintenance(tenantId: string, page: PageInput): Promise<{ items: MaintenanceScheduleRecord[]; total: number }>;
  createTenantMaintenance(input: {
    tenantId: string;
    actorId: string;
    schedule: Omit<MaintenanceScheduleRecord, 'id' | 'tenantId' | 'createdAt' | 'updatedAt'>;
  }): Promise<MaintenanceScheduleRecord | null>;
  updateTenantMaintenance(input: {
    tenantId: string;
    scheduleId: string;
    actorId: string;
    schedule: Omit<MaintenanceScheduleRecord, 'id' | 'tenantId' | 'createdAt' | 'updatedAt'>;
  }): Promise<MaintenanceScheduleRecord | null>;
  deleteTenantMaintenance(input: {
    tenantId: string;
    scheduleId: string;
    actorId: string;
  }): Promise<boolean>;
  listClientMaintenance(tenantId: string, userId: string, erpCustomerId: string | null): Promise<MaintenanceScheduleRecord[]>;
  getClientChatHistory(tenantId: string, clientId: string, page: PageInput): Promise<{
    conversation: ChatConversationRecord | null;
    messages: ChatMessageRecord[];
  }>;
  listTenantChatConversations(tenantId: string, page: PageInput): Promise<{
    items: ChatConversationRecord[];
    total: number;
  }>;
  findTenantChatConversation(tenantId: string, conversationId: string): Promise<ChatConversationRecord | null>;
  listTenantChatMessages(tenantId: string, conversationId: string, page: PageInput): Promise<ChatMessageRecord[]>;
  createClientChatMessage(input: {
    tenantId: string;
    clientId: string;
    body: string;
  }): Promise<{ conversation: ChatConversationRecord; message: ChatMessageRecord }>;
  createStaffChatMessage(input: {
    tenantId: string;
    conversationId: string;
    senderId: string;
    body: string;
  }): Promise<{ conversation: ChatConversationRecord; message: ChatMessageRecord } | null>;
  updateChatConversationStatus(input: {
    tenantId: string;
    conversationId: string;
    actorId: string;
    status: 'open' | 'closed';
  }): Promise<ChatConversationRecord | null>;
  submitClientChatSatisfaction(input: {
    tenantId: string;
    clientId: string;
    rating: number;
  }): Promise<ChatConversationRecord | null>;
  getPublicAppConfiguration(tenantSlug: string): Promise<RemoteAppConfiguration | null>;
  getTenantAppConfiguration(tenantId: string): Promise<RemoteAppConfiguration | null>;
  updateTenantAppConfiguration(input: {
    tenantId: string;
    actorId: string;
    config: AppConfigInput;
  }): Promise<RemoteAppConfiguration | null>;
  updateTenantFeature(input: {
    tenantId: string;
    actorId: string;
    key: string;
    enabled: boolean;
  }): Promise<{ key: string; enabled: boolean }>;
  listTenantBanners(tenantId: string): Promise<AppBannerRecord[]>;
  createTenantBanner(input: {
    tenantId: string;
    actorId: string;
    banner: AppBannerInput;
  }): Promise<AppBannerRecord>;
  updateTenantBanner(input: {
    tenantId: string;
    bannerId: string;
    actorId: string;
    banner: AppBannerInput;
  }): Promise<AppBannerRecord | null>;
  deleteTenantBanner(input: {
    tenantId: string;
    bannerId: string;
    actorId: string;
  }): Promise<boolean>;
  getTenantErpIntegration(tenantId: string, provider: string): Promise<ErpIntegrationRecord | null>;
  saveTenantErpIntegration(input: {
    tenantId: string;
    actorId: string;
    provider: string;
    credentialsEncrypted: Prisma.InputJsonValue;
    settings: Prisma.InputJsonValue;
  }): Promise<ErpIntegrationRecord | null>;
  recordTenantErpIntegrationTest(input: {
    tenantId: string;
    actorId: string;
    provider: string;
    connected: boolean;
    errorCode?: string;
  }): Promise<ErpIntegrationRecord | null>;
  checkConnection(): Promise<void>;
  disconnect(): Promise<void>;
}

function createPrismaClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL must be configured before starting the v1 API.');
  }

  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString,
      max: 10,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 5000
    })
  });
}

function toRemoteAppConfiguration(
  tenant: {
    id: string;
    slug: string;
    name: string;
    branding: {
      name: string;
      logoUrl: string | null;
      primaryColor: string;
      secondaryColor: string;
      backgroundColor: string;
      theme: string;
    } | null;
    appConfig: {
      appName: string;
      description: string | null;
      supportEmail: string | null;
      privacyUrl: string | null;
      termsUrl: string | null;
      minimumVersion: string;
      latestVersion: string;
      forceUpdate: boolean;
      maintenanceMode: boolean;
      maintenanceMessage: string | null;
      home: Prisma.JsonValue;
      menu: Prisma.JsonValue;
    } | null;
    settings: { appConfig: Prisma.JsonValue } | null;
    features: Array<{ key: string; enabled: boolean }>;
    banners: AppBannerRecord[];
  },
  publicOutput: boolean
): RemoteAppConfiguration {
  const appConfig = tenant.appConfig;
  const features = Object.fromEntries(APP_FEATURES.map(({ key }) => [key, false]));
  for (const feature of tenant.features) {
    if (Object.hasOwn(features, feature.key)) features[feature.key] = feature.enabled;
  }

  return {
    tenant: { id: tenant.id, slug: tenant.slug },
    branding: {
      name: tenant.branding?.name || tenant.name,
      logoUrl: tenant.branding?.logoUrl ?? null,
      primaryColor: tenant.branding?.primaryColor ?? '#0066FF',
      secondaryColor: tenant.branding?.secondaryColor ?? '#111827',
      backgroundColor: tenant.branding?.backgroundColor ?? '#F8FAFC',
      theme: tenant.branding?.theme === 'dark' || tenant.branding?.theme === 'system' ? tenant.branding.theme : 'light'
    },
    app: {
      name: appConfig?.appName || tenant.name,
      description: appConfig?.description ?? '',
      supportEmail: appConfig?.supportEmail ?? null,
      privacyUrl: appConfig?.privacyUrl ?? null,
      termsUrl: appConfig?.termsUrl ?? null
    },
    login: readLoginConfiguration(tenant.settings?.appConfig),
    features,
    home: publicOutput
      ? applyFeatureGates(appConfig?.home ?? DEFAULT_HOME_COMPONENTS, HOME_FEATURES, features)
      : appConfig?.home ?? DEFAULT_HOME_COMPONENTS,
    menu: publicOutput
      ? applyFeatureGates(appConfig?.menu ?? DEFAULT_APP_MENU, MENU_FEATURES, features)
      : appConfig?.menu ?? DEFAULT_APP_MENU,
    banners: tenant.banners,
    maintenance: {
      enabled: appConfig?.maintenanceMode ?? false,
      message: appConfig?.maintenanceMessage ?? null
    },
    version: {
      minimumVersion: appConfig?.minimumVersion ?? '1.0.0',
      latestVersion: appConfig?.latestVersion ?? '1.0.0',
      forceUpdate: appConfig?.forceUpdate ?? false,
      maintenanceMode: appConfig?.maintenanceMode ?? false,
      maintenanceMessage: appConfig?.maintenanceMessage ?? null
    },
    chat: { enabled: features.chat },
    notifications: { enabled: features.notifications }
  };
}

export function createDatabase(client = createPrismaClient()): ApiDatabase {
  async function loadTenantAppConfiguration(tenantId: string, publicOnly: boolean) {
    const now = new Date();
    const tenant = await client.tenant.findFirst({
      where: { id: tenantId, status: TenantStatus.ACTIVE },
      select: {
        id: true,
        slug: true,
        name: true,
        branding: {
          select: {
            name: true,
            logoUrl: true,
            primaryColor: true,
            secondaryColor: true,
            backgroundColor: true,
            theme: true
          }
        },
        appConfig: {
          select: {
            appName: true,
            description: true,
            supportEmail: true,
            privacyUrl: true,
            termsUrl: true,
            minimumVersion: true,
            latestVersion: true,
            forceUpdate: true,
            maintenanceMode: true,
            maintenanceMessage: true,
            home: true,
            menu: true
          }
        },
        settings: { select: { appConfig: true } },
        features: { select: { key: true, enabled: true } },
        banners: {
          ...(publicOnly ? {
            where: {
              enabled: true,
              AND: [
                { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
                { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }
              ]
            }
          } : {}),
          select: {
            id: true,
            title: true,
            description: true,
            imageUrl: true,
            buttonText: true,
            actionUrl: true,
            startsAt: true,
            endsAt: true,
            sortOrder: true,
            enabled: true,
            createdAt: true,
            updatedAt: true
          },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
          take: 50
        }
      }
    });
    if (!tenant) return null;
    return toRemoteAppConfiguration(tenant, publicOnly);
  }

  return {
    async findUserForAuth(email, tenantSlug) {
      const users = await client.user.findMany({
        where: {
          email,
          ...(tenantSlug ? { tenant: { is: { slug: tenantSlug } } } : {})
        },
        select: {
          id: true,
          email: true,
          name: true,
          passwordHash: true,
          role: true,
          tenantId: true,
          active: true,
          tenant: { select: { status: true } }
        },
        take: 2
      });
      if (users.length !== 1) return null;
      const user = users[0];
      if (!user) return null;
      return {
        ...user,
        tenantStatus: user.tenant?.status ?? null
      };
    },
    async createAuthSession({ userId, tenantId, refreshTokenHash, refreshTokenExpiresAt }) {
      return client.$transaction(async (transaction) => {
        const now = new Date();
        await transaction.refreshToken.deleteMany({
          where: { expiresAt: { lt: now } }
        });
        await transaction.authSession.deleteMany({
          where: { expiresAt: { lt: now } }
        });
        const session = await transaction.authSession.create({
          data: {
            userId,
            tenantId,
            expiresAt: refreshTokenExpiresAt
          },
          select: { id: true }
        });
        await transaction.refreshToken.create({
          data: {
            sessionId: session.id,
            tokenHash: refreshTokenHash,
            expiresAt: refreshTokenExpiresAt
          }
        });
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId: userId,
            action: 'LOGIN',
            resource: 'AUTH_SESSION',
            resourceId: session.id
          }
        });
        return session;
      });
    },
    async findActiveSession(sessionId, userId) {
      const session = await client.authSession.findFirst({
        where: {
          id: sessionId,
          userId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          user: { active: true }
        },
        select: {
          id: true,
          userId: true,
          tenantId: true,
          revokedAt: true,
          user: {
            select: {
              id: true,
              email: true,
              name: true,
              role: true,
              tenantId: true,
              active: true,
              tenant: { select: { status: true } }
            }
          }
        }
      });
      if (!session) return null;
      return {
        id: session.id,
        userId: session.userId,
        tenantId: session.tenantId,
        revokedAt: session.revokedAt,
        user: {
          id: session.user.id,
          email: session.user.email,
          name: session.user.name,
          role: session.user.role,
          tenantId: session.user.tenantId,
          active: session.user.active,
          tenantStatus: session.user.tenant?.status ?? null
        }
      };
    },
    async findRefreshToken(tokenHash) {
      const token = await client.refreshToken.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          sessionId: true,
          expiresAt: true,
          usedAt: true,
          revokedAt: true,
          session: {
            select: {
              id: true,
              userId: true,
              tenantId: true,
              revokedAt: true,
              user: {
                select: {
                  id: true,
                  email: true,
                  name: true,
                  role: true,
                  tenantId: true,
                  active: true,
                  tenant: { select: { status: true } }
                }
              }
            }
          }
        }
      });
      if (!token) return null;
      const session: AuthSessionRecord = {
        id: token.session.id,
        userId: token.session.userId,
        tenantId: token.session.tenantId,
        revokedAt: token.session.revokedAt,
        user: {
          id: token.session.user.id,
          email: token.session.user.email,
          name: token.session.user.name,
          role: token.session.user.role,
          tenantId: token.session.user.tenantId,
          active: token.session.user.active,
          tenantStatus: token.session.user.tenant?.status ?? null
        }
      };
      return {
        id: token.id,
        sessionId: token.sessionId,
        expiresAt: token.expiresAt,
        usedAt: token.usedAt,
        revokedAt: token.revokedAt,
        session
      };
    },
    async rotateRefreshToken({ tokenId, sessionId, refreshTokenHash, refreshTokenExpiresAt }) {
      const now = new Date();
      return client.$transaction(async (transaction) => {
        await transaction.refreshToken.deleteMany({
          where: { expiresAt: { lt: now } }
        });
        const token = await transaction.refreshToken.findUnique({
          where: { id: tokenId },
          select: {
            id: true,
            sessionId: true,
            usedAt: true,
            revokedAt: true,
            session: { select: { userId: true, tenantId: true } }
          }
        });
        if (!token || token.sessionId !== sessionId) return 'invalid';

        if (token.usedAt || token.revokedAt) {
          await transaction.authSession.updateMany({
            where: { id: sessionId, revokedAt: null },
            data: { revokedAt: now }
          });
          await transaction.refreshToken.updateMany({
            where: { sessionId, revokedAt: null },
            data: { revokedAt: now }
          });
          await transaction.auditLog.create({
            data: {
              tenantId: token.session.tenantId,
              actorId: token.session.userId,
              action: 'REFRESH_TOKEN_REUSE_DETECTED',
              resource: 'AUTH_SESSION',
              resourceId: sessionId,
              metadata: { reason: 'Previously consumed or revoked refresh token' }
            }
          });
          return 'reused';
        }

        const consumedToken = await transaction.refreshToken.updateMany({
          where: { id: tokenId, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now }
        });
        if (consumedToken.count !== 1) return 'invalid';

        const updatedSession = await transaction.authSession.updateMany({
          where: { id: sessionId, revokedAt: null, expiresAt: { gt: now } },
          data: { expiresAt: refreshTokenExpiresAt }
        });
        if (updatedSession.count !== 1) throw new RefreshRotationAbortedError();

        await transaction.refreshToken.create({
          data: { sessionId, tokenHash: refreshTokenHash, expiresAt: refreshTokenExpiresAt }
        });
        await transaction.auditLog.create({
          data: {
            action: 'AUTH_TOKEN_REFRESHED',
            tenantId: token.session.tenantId,
            actorId: token.session.userId,
            resource: 'AUTH_SESSION',
            resourceId: sessionId
          }
        });
        return 'rotated';
      }).catch((error: unknown) => {
        if (error instanceof RefreshRotationAbortedError) return 'invalid';
        throw error;
      });
    },
    async revokeSession(sessionId, userId) {
      const now = new Date();
      return client.$transaction(async (transaction) => {
        const session = await transaction.authSession.findFirst({
          where: { id: sessionId, userId, revokedAt: null },
          select: { tenantId: true }
        });
        if (!session) return false;
        const revoked = await transaction.authSession.updateMany({
          where: { id: sessionId, userId, revokedAt: null },
          data: { revokedAt: now }
        });
        if (!revoked.count) return false;
        await transaction.refreshToken.updateMany({
          where: { sessionId, revokedAt: null },
          data: { revokedAt: now }
        });
        await transaction.auditLog.create({
          data: {
            action: 'LOGOUT',
            tenantId: session.tenantId,
            resource: 'AUTH_SESSION',
            resourceId: sessionId,
            actorId: userId
          }
        });
        return true;
      });
    },
    async revokeAllSessions(userId) {
      const now = new Date();
      await client.$transaction(async (transaction) => {
        const user = await transaction.user.findUnique({
          where: { id: userId },
          select: { tenantId: true }
        });
        const revokedSessions = await transaction.authSession.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: now }
        });
        await transaction.refreshToken.updateMany({
          where: { session: { userId }, revokedAt: null },
          data: { revokedAt: now }
        });
        if (revokedSessions.count) {
          await transaction.auditLog.create({
            data: {
              action: 'ALL_SESSIONS_REVOKED',
              tenantId: user?.tenantId ?? null,
              resource: 'AUTH_SESSION',
              actorId: userId,
              metadata: { count: revokedSessions.count }
            }
          });
        }
      });
    },
    async listActiveSessions(userId) {
      return client.authSession.findMany({
        where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true, createdAt: true, expiresAt: true },
        orderBy: { createdAt: 'desc' },
        take: 100
      });
    },
    findTenantById(id) {
      return client.tenant.findUnique({
        where: { id },
        select: { id: true, name: true, status: true }
      });
    },
    findActiveTenantBySlug(slug) {
      return client.tenant.findFirst({
        where: { slug, status: TenantStatus.ACTIVE },
        select: { id: true, name: true, status: true }
      });
    },
    async upsertSgpClientIdentity({
      tenantId,
      name,
      email,
      passwordHash,
      contractIds,
      centralCredentialsEncrypted
    }) {
      return client.$transaction(async (transaction) => {
        const tenant = await transaction.tenant.findUnique({
          where: { id: tenantId },
          select: { id: true, status: true }
        });
        if (!tenant || tenant.status !== TenantStatus.ACTIVE) return null;

        const existing = await transaction.user.findUnique({
          where: { tenantId_email: { tenantId, email } },
          select: { id: true, role: true, active: true, erpContractId: true }
        });
        if (existing && (existing.role !== UserRole.CLIENT || !existing.active)) return null;
        const primaryContractId = existing?.erpContractId && contractIds.includes(existing.erpContractId)
          ? existing.erpContractId
          : contractIds[0];
        if (!primaryContractId) return null;

        const user = existing
          ? await transaction.user.update({
            where: { id: existing.id },
            data: {
              name,
              erpContractId: primaryContractId,
              sgpCentralCredentials: centralCredentialsEncrypted
            },
            select: {
              id: true,
              tenantId: true,
              name: true,
              email: true,
              passwordHash: true,
              role: true,
              active: true,
              tenant: { select: { status: true } }
            }
          })
          : await transaction.user.create({
            data: {
              tenantId,
              name,
              email,
              passwordHash,
              role: UserRole.CLIENT,
              erpContractId: primaryContractId,
              sgpCentralCredentials: centralCredentialsEncrypted
            },
            select: {
              id: true,
              tenantId: true,
              name: true,
              email: true,
              passwordHash: true,
              role: true,
              active: true,
              tenant: { select: { status: true } }
            }
          });

        await transaction.clientErpContract.deleteMany({ where: { tenantId, clientId: user.id } });
        const additionalContracts = contractIds
          .filter((contractId) => contractId !== primaryContractId)
          .map((contractId) => ({ tenantId, clientId: user.id, contractId }));
        if (additionalContracts.length) {
          await transaction.clientErpContract.createMany({ data: additionalContracts });
        }
        if (!existing) {
          await transaction.auditLog.create({
            data: {
              tenantId,
              action: 'CLIENT_SGP_AUTHENTICATED',
              resource: 'USER',
              resourceId: user.id,
              metadata: { contractCount: contractIds.length }
            }
          });
        }
        if (!user.tenantId || user.role !== UserRole.CLIENT) {
          throw new Error('SGP client identity was not assigned to a tenant.');
        }
        return {
          ...user,
          tenantId: user.tenantId,
          tenantStatus: user.tenant?.status ?? null
        };
      });
    },
    async listTenants({ limit, offset }) {
      const [items, total] = await client.$transaction([
        client.tenant.findMany({
          select: { id: true, name: true, slug: true, status: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: limit,
          skip: offset
        }),
        client.tenant.count()
      ]);
      return { items, total };
    },
    async listPublicProviders() {
      const tenants = await client.tenant.findMany({
        where: { status: TenantStatus.ACTIVE },
        select: {
          id: true,
          name: true,
          slug: true,
          branding: { select: { name: true } }
        },
        orderBy: { name: 'asc' }
      });
      return tenants.map((tenant) => ({
        id: tenant.id,
        name: tenant.branding?.name || tenant.name,
        slug: tenant.slug
      }));
    },
    async createTenantWithAdmin({ name, slug, adminName, adminEmail, adminPasswordHash, actorId }) {
      return client.$transaction(async (transaction) => {
        const tenant = await transaction.tenant.create({
          data: {
            name,
            slug,
            users: {
              create: {
                name: adminName,
                email: adminEmail,
                passwordHash: adminPasswordHash,
                role: 'TENANT_ADMIN'
              }
            }
          },
          select: { id: true, name: true, slug: true, status: true, createdAt: true }
        });
        await transaction.auditLog.create({
          data: {
            tenantId: tenant.id,
            actorId,
            action: 'TENANT_CREATED',
            resource: 'TENANT',
            resourceId: tenant.id
          }
        });
        return tenant;
      });
    },
    async updateTenantStatus({ tenantId, status, actorId }) {
      return client.$transaction(async (transaction) => {
        const tenant = await transaction.tenant.findUnique({
          where: { id: tenantId },
          select: { id: true, name: true, slug: true, status: true, createdAt: true }
        });
        if (!tenant) return null;
        const updated = await transaction.tenant.update({
          where: { id: tenantId },
          data: { status },
          select: { id: true, name: true, slug: true, status: true, createdAt: true }
        });
        if (tenant.status !== status) {
          await transaction.auditLog.create({
            data: {
              tenantId,
              actorId,
              action: 'TENANT_STATUS_UPDATED',
              resource: 'TENANT',
              resourceId: tenantId,
              metadata: { previousStatus: tenant.status, status }
            }
          });
        }
        return updated;
      });
    },
    async listTenantAdminUsers(tenantId, { limit, offset }) {
      const [items, total] = await client.$transaction([
        client.user.findMany({
          where: { tenantId, role: { not: 'CLIENT' } },
          select: {
            id: true,
            tenantId: true,
            name: true,
            email: true,
            role: true,
            active: true,
            createdAt: true
          },
          orderBy: { createdAt: 'desc' },
          take: limit,
          skip: offset
        }),
        client.user.count({ where: { tenantId, role: { not: 'CLIENT' } } })
      ]);
      return {
        items: items.map((item) => {
          if (!item.tenantId) throw new Error('Tenant user query returned a user without a tenant.');
          return { ...item, tenantId: item.tenantId };
        }),
        total
      };
    },
    async createTenantAdminUser({ tenantId, name, email, passwordHash, role, actorId }) {
      return client.$transaction(async (transaction) => {
        const user = await transaction.user.create({
          data: { tenantId, name, email, passwordHash, role },
          select: {
            id: true,
            tenantId: true,
            name: true,
            email: true,
            role: true,
            active: true,
            createdAt: true
          }
        });
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId,
            action: 'USER_CREATED',
            resource: 'USER',
            resourceId: user.id,
            metadata: { role: user.role }
          }
        });
        if (!user.tenantId) throw new Error('Created tenant user was not assigned to a tenant.');
        return { ...user, tenantId: user.tenantId };
      });
    },
    async updateTenantAdminUser({ tenantId, userId, actorId, ...changes }) {
      return client.$transaction(async (transaction) => {
        const existing = await transaction.user.findFirst({
          where: {
            id: userId,
            tenantId,
            role: { notIn: ['CLIENT', 'TENANT_ADMIN', 'SUPER_ADMIN'] }
          },
          select: { id: true, role: true, active: true }
        });
        if (!existing) return null;

        const user = await transaction.user.update({
          where: { id: userId },
          data: changes,
          select: {
            id: true,
            tenantId: true,
            name: true,
            email: true,
            role: true,
            active: true,
            createdAt: true
          }
        });
        if (changes.active === false || (changes.role && changes.role !== existing.role)) {
          const now = new Date();
          await transaction.authSession.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: now }
          });
          await transaction.refreshToken.updateMany({
            where: { session: { userId }, revokedAt: null },
            data: { revokedAt: now }
          });
        }
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId,
            action: 'USER_UPDATED',
            resource: 'USER',
            resourceId: userId,
            metadata: {
              ...(changes.name ? { nameChanged: true } : {}),
              ...(changes.role ? { role: changes.role } : {}),
              ...(changes.active !== undefined ? { active: changes.active } : {})
            }
          }
        });
        if (!user.tenantId) throw new Error('Updated tenant user was not assigned to a tenant.');
        return { ...user, tenantId: user.tenantId };
      });
    },
    async listTenantClients(tenantId, { limit, offset }) {
      const where = { tenantId, role: UserRole.CLIENT };
      const [items, total] = await client.$transaction([
        client.user.findMany({
          where,
          select: {
            id: true,
            tenantId: true,
            name: true,
            email: true,
            role: true,
            active: true,
            erpCustomerId: true,
            erpContractId: true,
            additionalErpContracts: { select: { contractId: true }, orderBy: { createdAt: 'asc' } },
            createdAt: true
          },
          orderBy: { createdAt: 'desc' },
          take: limit,
          skip: offset
        }),
        client.user.count({ where })
      ]);
      return {
        items: items.map((item) => {
          if (!item.tenantId || item.role !== UserRole.CLIENT) {
            throw new Error('Tenant client query returned an invalid user.');
          }
          const { additionalErpContracts, ...clientRecord } = item;
          return {
            ...clientRecord,
            tenantId: item.tenantId,
            role: UserRole.CLIENT,
            erpContractIds: [
              ...(item.erpContractId ? [item.erpContractId] : []),
              ...additionalErpContracts.map((mapping) => mapping.contractId)
                .filter((contractId) => contractId !== item.erpContractId)
            ]
          };
        }),
        total
      };
    },
    async createTenantClient({
      tenantId,
      name,
      email,
      passwordHash,
      erpCustomerId,
      erpContractId,
      actorId
    }) {
      return client.$transaction(async (transaction) => {
        const tenant = await transaction.tenant.findUnique({
          where: { id: tenantId },
          select: { id: true }
        });
        if (!tenant) return null;
        const user = await transaction.user.create({
          data: {
            tenantId,
            name,
            email,
            passwordHash,
            role: UserRole.CLIENT,
            erpCustomerId,
            erpContractId
          },
          select: {
            id: true,
            tenantId: true,
            name: true,
            email: true,
            role: true,
            active: true,
            erpCustomerId: true,
            erpContractId: true,
            createdAt: true
          }
        });
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId,
            action: 'CLIENT_CREATED',
            resource: 'USER',
            resourceId: user.id,
            metadata: { role: user.role, erpMappingConfigured: true }
          }
        });
        if (!user.tenantId || user.role !== UserRole.CLIENT) {
          throw new Error('Created client was not assigned to a tenant.');
        }
        return { ...user, tenantId: user.tenantId, role: UserRole.CLIENT, erpContractIds: [erpContractId] };
      });
    },
    async updateTenantClientMapping({ tenantId, clientId, erpCustomerId, erpContractId, actorId }) {
      return client.$transaction(async (transaction) => {
        const existing = await transaction.user.findFirst({
          where: { id: clientId, tenantId, role: UserRole.CLIENT },
          select: { id: true, erpCustomerId: true, erpContractId: true }
        });
        if (!existing) return null;
        const user = await transaction.user.update({
          where: { id: clientId },
          data: { erpCustomerId, erpContractId },
          select: {
            id: true,
            tenantId: true,
            name: true,
            email: true,
            role: true,
            active: true,
            erpCustomerId: true,
            erpContractId: true,
            additionalErpContracts: { select: { contractId: true }, orderBy: { createdAt: 'asc' } },
            createdAt: true
          }
        });
        await transaction.clientErpContract.deleteMany({
          where: {
            tenantId,
            clientId,
            ...(existing.erpCustomerId !== erpCustomerId ? {} : { contractId: erpContractId })
          }
        });
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId,
            action: 'CLIENT_ERP_MAPPING_UPDATED',
            resource: 'USER',
            resourceId: clientId,
            metadata: {
              customerChanged: existing.erpCustomerId !== erpCustomerId,
              contractChanged: existing.erpContractId !== erpContractId
            }
          }
        });
        if (!user.tenantId || user.role !== UserRole.CLIENT) {
          throw new Error('Updated client was not assigned to a tenant.');
        }
        const { additionalErpContracts, ...clientRecord } = user;
        return {
          ...clientRecord,
          tenantId: user.tenantId,
          role: UserRole.CLIENT,
          erpContractIds: existing.erpCustomerId !== erpCustomerId
            ? [erpContractId]
            : [
              ...(user.erpContractId ? [user.erpContractId] : []),
              ...additionalErpContracts.map((mapping) => mapping.contractId)
                .filter((contractId) => contractId !== user.erpContractId)
            ]
        };
      });
    },
    async listTenantClientContracts(tenantId, clientId) {
      const user = await client.user.findFirst({
        where: { id: clientId, tenantId, role: UserRole.CLIENT },
        select: {
          erpContractId: true,
          additionalErpContracts: {
            select: { contractId: true },
            orderBy: { createdAt: 'asc' }
          }
        }
      });
      if (!user) return null;
      return [
        ...(user.erpContractId ? [{ contractId: user.erpContractId, isPrimary: true }] : []),
        ...user.additionalErpContracts
          .filter((mapping) => mapping.contractId !== user.erpContractId)
          .map((mapping) => ({ contractId: mapping.contractId, isPrimary: false }))
      ];
    },
    async addTenantClientContract({ tenantId, clientId, contractId, actorId }) {
      return client.$transaction(async (transaction) => {
        const user = await transaction.user.findFirst({
          where: { id: clientId, tenantId, role: UserRole.CLIENT },
          select: {
            erpContractId: true,
            additionalErpContracts: {
              select: { contractId: true },
              orderBy: { createdAt: 'asc' }
            }
          }
        });
        if (!user) return null;
        const alreadyLinked = user.erpContractId === contractId
          || user.additionalErpContracts.some((mapping) => mapping.contractId === contractId);
        if (!alreadyLinked) {
          await transaction.clientErpContract.create({
            data: { tenantId, clientId, contractId }
          });
          await transaction.auditLog.create({
            data: {
              tenantId,
              actorId,
              action: 'CLIENT_ERP_CONTRACT_ADDED',
              resource: 'USER',
              resourceId: clientId,
              metadata: { contractId }
            }
          });
        }
        return [
          ...(user.erpContractId ? [{ contractId: user.erpContractId, isPrimary: true }] : []),
          ...user.additionalErpContracts
            .filter((mapping) => mapping.contractId !== user.erpContractId)
            .map((mapping) => ({ contractId: mapping.contractId, isPrimary: false })),
          ...(!alreadyLinked ? [{ contractId, isPrimary: false }] : [])
        ];
      });
    },
    async removeTenantClientContract({ tenantId, clientId, contractId, actorId }) {
      return client.$transaction(async (transaction) => {
        const user = await transaction.user.findFirst({
          where: { id: clientId, tenantId, role: UserRole.CLIENT },
          select: {
            erpContractId: true,
            additionalErpContracts: {
              select: { contractId: true },
              orderBy: { createdAt: 'asc' }
            }
          }
        });
        if (!user) return null;
        if (user.erpContractId === contractId) {
          return {
            contracts: [
              { contractId: user.erpContractId, isPrimary: true },
              ...user.additionalErpContracts
                .filter((mapping) => mapping.contractId !== user.erpContractId)
                .map((mapping) => ({ contractId: mapping.contractId, isPrimary: false }))
            ],
            deleted: false,
            primary: true
          };
        }
        const deletion = await transaction.clientErpContract.deleteMany({
          where: { tenantId, clientId, contractId }
        });
        if (deletion.count > 0) {
          await transaction.auditLog.create({
            data: {
              tenantId,
              actorId,
              action: 'CLIENT_ERP_CONTRACT_REMOVED',
              resource: 'USER',
              resourceId: clientId,
              metadata: { contractId }
            }
          });
        }
        return {
          contracts: [
            ...(user.erpContractId ? [{ contractId: user.erpContractId, isPrimary: true }] : []),
            ...user.additionalErpContracts
              .filter((mapping) => mapping.contractId !== user.erpContractId && mapping.contractId !== contractId)
              .map((mapping) => ({ contractId: mapping.contractId, isPrimary: false }))
          ],
          deleted: deletion.count > 0,
          primary: false
        };
      });
    },
    async updateTenantClientStatus({ tenantId, clientId, active, actorId }) {
      return client.$transaction(async (transaction) => {
        const existing = await transaction.user.findFirst({
          where: { id: clientId, tenantId, role: UserRole.CLIENT },
          select: { id: true, active: true }
        });
        if (!existing) return null;
        const user = await transaction.user.update({
          where: { id: clientId },
          data: { active },
          select: {
            id: true,
            tenantId: true,
            name: true,
            email: true,
            role: true,
            active: true,
            erpCustomerId: true,
            erpContractId: true,
            additionalErpContracts: { select: { contractId: true }, orderBy: { createdAt: 'asc' } },
            createdAt: true
          }
        });
        if (existing.active && !active) {
          const now = new Date();
          await transaction.authSession.updateMany({
            where: { userId: clientId, revokedAt: null },
            data: { revokedAt: now }
          });
          await transaction.refreshToken.updateMany({
            where: { session: { userId: clientId }, revokedAt: null },
            data: { revokedAt: now }
          });
        }
        if (existing.active !== active) {
          await transaction.auditLog.create({
            data: {
              tenantId,
              actorId,
              action: 'CLIENT_STATUS_UPDATED',
              resource: 'USER',
              resourceId: clientId,
              metadata: { active }
            }
          });
        }
        if (!user.tenantId || user.role !== UserRole.CLIENT) {
          throw new Error('Updated client was not assigned to a tenant.');
        }
        const { additionalErpContracts, ...clientRecord } = user;
        return {
          ...clientRecord,
          tenantId: user.tenantId,
          role: UserRole.CLIENT,
          erpContractIds: [
            ...(user.erpContractId ? [user.erpContractId] : []),
            ...additionalErpContracts.map((mapping) => mapping.contractId)
              .filter((contractId) => contractId !== user.erpContractId)
          ]
        };
      });
    },
    async findTenantClient(tenantId, clientId) {
      const user = await client.user.findFirst({
        where: { id: clientId, tenantId, role: UserRole.CLIENT },
        select: {
          id: true,
          tenantId: true,
          name: true,
          email: true,
          role: true,
          active: true,
          erpCustomerId: true,
          erpContractId: true,
          additionalErpContracts: { select: { contractId: true }, orderBy: { createdAt: 'asc' } },
          createdAt: true
        }
      });
      if (!user) return null;
      if (!user.tenantId || user.role !== UserRole.CLIENT) {
        throw new Error('Tenant client query returned an invalid user.');
      }
      const { additionalErpContracts, ...clientRecord } = user;
      return {
        ...clientRecord,
        tenantId: user.tenantId,
        role: UserRole.CLIENT,
        erpContractIds: [
          ...(user.erpContractId ? [user.erpContractId] : []),
          ...additionalErpContracts.map((mapping) => mapping.contractId)
            .filter((contractId) => contractId !== user.erpContractId)
        ]
      };
    },
    async getClientSgpCentralCredentials(tenantId, clientId) {
      const user = await client.user.findFirst({
        where: { id: clientId, tenantId, role: UserRole.CLIENT },
        select: { sgpCentralCredentials: true }
      });
      return user?.sgpCentralCredentials ?? null;
    },
    async registerClientPushToken({ tenantId, clientId, token, platform }) {
      await client.clientPushToken.upsert({
        where: { token },
        create: { tenantId, userId: clientId, token, platform },
        update: { tenantId, userId: clientId, platform }
      });
    },
    async deleteClientPushToken({ tenantId, clientId, token }) {
      const result = await client.clientPushToken.deleteMany({
        where: { tenantId, userId: clientId, token }
      });
      return result.count > 0;
    },
    async recordClientDataAccess({ tenantId, clientId, requestId, operation }) {
      await client.auditLog.create({
        data: {
          tenantId,
          actorId: clientId,
          action: 'CLIENT_DATA_ACCESSED',
          resource: 'ERP_CLIENT_DATA',
          requestId,
          metadata: { operation }
        }
      });
    },
    async listTenantNotifications(tenantId, { limit, offset }) {
      const where = { tenantId };
      const [items, total] = await client.$transaction([
        client.notification.findMany({
          where,
          select: {
            id: true,
            tenantId: true,
            title: true,
            message: true,
            type: true,
            status: true,
            startsAt: true,
            expiresAt: true,
            targetUserId: true,
            targetUser: { select: { id: true, name: true } },
            createdAt: true,
            updatedAt: true
          },
          orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
          take: limit,
          skip: offset
        }),
        client.notification.count({ where })
      ]);
      return {
        items: items.map((item) => ({
          ...item,
          type: item.type as NotificationRecord['type'],
          status: item.status as NotificationRecord['status']
        })),
        total
      };
    },
    async createTenantNotification({
      tenantId,
      actorId,
      title,
      message,
      type,
      status,
      startsAt,
      expiresAt,
      targetUserId
    }) {
      return client.$transaction(async (transaction) => {
        const tenant = await transaction.tenant.findUnique({
          where: { id: tenantId },
          select: { id: true }
        });
        if (!tenant) return null;
        if (targetUserId) {
          const target = await transaction.user.findFirst({
            where: { id: targetUserId, tenantId, role: UserRole.CLIENT, active: true },
            select: { id: true }
          });
          if (!target) return null;
        }
        const notification = await transaction.notification.create({
          data: {
            tenantId,
            title,
            message,
            type,
            status,
            startsAt,
            expiresAt,
            targetUserId
          },
          select: {
            id: true,
            tenantId: true,
            title: true,
            message: true,
            type: true,
            status: true,
            startsAt: true,
            expiresAt: true,
            targetUserId: true,
            targetUser: { select: { id: true, name: true } },
            createdAt: true,
            updatedAt: true
          }
        });
        if (status === 'active') {
          await enqueueNotificationPushDeliveries(transaction, notification);
        }
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId,
            action: 'NOTIFICATION_CREATED',
            resource: 'NOTIFICATION',
            resourceId: notification.id,
            metadata: {
              type,
              status,
              targeted: targetUserId !== null,
              startsAt: startsAt.toISOString(),
              expiresAt: expiresAt?.toISOString() ?? null
            }
          }
        });
        return {
          ...notification,
          type: notification.type as NotificationRecord['type'],
          status: notification.status as NotificationRecord['status']
        };
      });
    },
    async createPaymentReminderNotification({
      tenantId,
      clientId,
      contractId,
      invoiceId,
      dueDate,
      title,
      message,
      expiresAt
    }) {
      try {
        await client.$transaction(async (transaction) => {
          const notification = await transaction.notification.create({
            data: {
              tenantId,
              title,
              message,
              type: 'information',
              status: 'active',
              startsAt: new Date(),
              expiresAt,
              targetUserId: clientId
            },
            select: { id: true, tenantId: true, targetUserId: true, startsAt: true }
          });
          await transaction.paymentReminder.create({
            data: {
              tenantId,
              clientId,
              contractId,
              invoiceId,
              dueDate,
              notificationId: notification.id
            }
          });
          await enqueueNotificationPushDeliveries(transaction, notification, 'billing');
          await transaction.auditLog.create({
            data: {
              tenantId,
              action: 'PAYMENT_REMINDER_CREATED',
              resource: 'PAYMENT_REMINDER',
              resourceId: notification.id,
              metadata: { dueDate: dueDate.toISOString().slice(0, 10) }
            }
          });
        });
        return true;
      } catch (error) {
        if (isPrismaErrorCode(error, 'P2002')) return false;
        throw error;
      }
    },
    async updateTenantNotificationStatus({ tenantId, notificationId, actorId, status }) {
      return client.$transaction(async (transaction) => {
        const existing = await transaction.notification.findFirst({
          where: { id: notificationId, tenantId },
          select: { id: true, status: true }
        });
        if (!existing) return null;
        const notification = await transaction.notification.update({
          where: { id: notificationId },
          data: { status },
          select: {
            id: true,
            tenantId: true,
            title: true,
            message: true,
            type: true,
            status: true,
            startsAt: true,
            expiresAt: true,
            targetUserId: true,
            targetUser: { select: { id: true, name: true } },
            createdAt: true,
            updatedAt: true
          }
        });
        if (status === 'active' && existing.status !== 'active') {
          await enqueueNotificationPushDeliveries(transaction, notification);
        }
        if (existing.status !== status) {
          await transaction.auditLog.create({
            data: {
              tenantId,
              actorId,
              action: 'NOTIFICATION_STATUS_UPDATED',
              resource: 'NOTIFICATION',
              resourceId: notificationId,
              metadata: { previousStatus: existing.status, status }
            }
          });
        }
        return {
          ...notification,
          type: notification.type as NotificationRecord['type'],
          status: notification.status as NotificationRecord['status']
        };
      });
    },
    async claimPendingPushDeliveries({ now, leaseUntil, limit }) {
      const deliverableWhere = {
        notification: {
          is: {
            status: 'active',
            startsAt: { lte: now },
            OR: [{ expiresAt: null }, { expiresAt: { gte: now } }],
            tenant: {
              is: {
                status: TenantStatus.ACTIVE,
                features: { some: { key: 'notifications', enabled: true } }
              }
            }
          }
        },
        user: { is: { active: true, pushTokens: { some: {} } } }
      };
      const eligibleWhere = {
        status: 'PENDING' as const,
        nextAttemptAt: { lte: now },
        OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }],
        ...deliverableWhere
      };
      const pending = await client.pushDelivery.findMany({
        where: eligibleWhere,
        select: { id: true },
        orderBy: [{ nextAttemptAt: 'asc' }, { createdAt: 'asc' }],
        take: limit
      });
      const claimed: PushDeliveryCandidate[] = [];
      for (const { id } of pending) {
        const lease = await client.pushDelivery.updateMany({
          where: {
            id,
            status: 'PENDING',
            nextAttemptAt: { lte: now },
            OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }]
          },
          data: { leaseUntil }
        });
        if (lease.count !== 1) continue;

        const delivery = await client.pushDelivery.findFirst({
          where: { id, status: 'PENDING', ...deliverableWhere },
          select: {
            id: true,
            tenantId: true,
            userId: true,
            destination: true,
            notification: { select: { title: true, message: true } },
            user: { select: { pushTokens: { select: { token: true } } } }
          }
        });
        if (!delivery || !delivery.user.pushTokens.length) {
          await client.pushDelivery.update({
            where: { id },
            data: { status: 'SKIPPED', leaseUntil: null }
          });
          continue;
        }
        claimed.push({
          id: delivery.id,
          tenantId: delivery.tenantId,
          userId: delivery.userId,
          destination: delivery.destination,
          title: delivery.notification.title,
          message: delivery.notification.message,
          tokens: delivery.user.pushTokens.map(({ token }) => token)
        });
      }
      return claimed;
    },
    async finishPushDelivery({ deliveryId, result, error, now }) {
      const delivery = await client.pushDelivery.findUnique({
        where: { id: deliveryId },
        select: { attemptCount: true }
      });
      if (!delivery) throw new Error('The claimed push delivery no longer exists.');
      const attemptCount = delivery.attemptCount + (result === 'skipped' ? 0 : 1);
      const status = result === 'sent'
        ? 'SENT'
        : result === 'skipped'
          ? 'SKIPPED'
          : attemptCount >= 5 ? 'FAILED' : 'PENDING';
      const nextAttemptAt = result === 'retry' && attemptCount < 5
        ? new Date(now.getTime() + Math.min(60, 2 ** attemptCount) * 60 * 1000)
        : now;
      await client.pushDelivery.update({
        where: { id: deliveryId },
        data: {
          status,
          attemptCount,
          nextAttemptAt,
          leaseUntil: null,
          sentAt: result === 'sent' ? now : null,
          lastError: result === 'retry' ? (error || 'Expo Push Service rejected the delivery.').slice(0, 500) : null
        }
      });
    },
    async deleteTenantNotification({ tenantId, notificationId, actorId }) {
      return client.$transaction(async (transaction) => {
        const notification = await transaction.notification.findFirst({
          where: { id: notificationId, tenantId },
          select: { id: true }
        });
        if (!notification) return false;
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId,
            action: 'NOTIFICATION_DELETED',
            resource: 'NOTIFICATION',
            resourceId: notificationId
          }
        });
        await transaction.notification.delete({ where: { id: notificationId } });
        return true;
      });
    },
    async listClientNotifications(tenantId, userId) {
      const now = new Date();
      const notifications = await client.notification.findMany({
        where: {
          tenantId,
          status: 'active',
          startsAt: { lte: now },
          AND: [
            { OR: [{ expiresAt: null }, { expiresAt: { gte: now } }] },
            { OR: [{ targetUserId: null }, { targetUserId: userId }] }
          ]
        },
        select: {
          id: true,
          title: true,
          message: true,
          type: true,
          startsAt: true,
          reads: { where: { userId }, select: { id: true }, take: 1 }
        },
        orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
        take: 100
      });
      return notifications.map((notification) => ({
        id: notification.id,
        title: notification.title,
        message: notification.message,
        type: notification.type as ClientNotificationRecord['type'],
        createdAt: notification.startsAt,
        read: notification.reads.length > 0
      }));
    },
    async markClientNotificationRead({ tenantId, notificationId, userId }) {
      const now = new Date();
      const notification = await client.notification.findFirst({
        where: {
          id: notificationId,
          tenantId,
          status: 'active',
          startsAt: { lte: now },
          OR: [{ expiresAt: null }, { expiresAt: { gte: now } }],
          AND: [{ OR: [{ targetUserId: null }, { targetUserId: userId }] }]
        },
        select: { id: true }
      });
      if (!notification) return false;
      await client.notificationRead.upsert({
        where: { notificationId_userId: { notificationId, userId } },
        create: { notificationId, userId },
        update: {}
      });
      return true;
    },
    async listTenantMaintenance(tenantId, { limit, offset }) {
      const where = { tenantId };
      const [items, total] = await client.$transaction([
        client.maintenanceSchedule.findMany({
          where,
          orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
          take: limit,
          skip: offset
        }),
        client.maintenanceSchedule.count({ where })
      ]);
      return {
        items: items.map((item) => ({
          ...item,
          status: item.status as MaintenanceScheduleRecord['status']
        })),
        total
      };
    },
    async createTenantMaintenance({ tenantId, actorId, schedule }) {
      return client.$transaction(async (transaction) => {
        const tenant = await transaction.tenant.findUnique({
          where: { id: tenantId },
          select: { id: true }
        });
        if (!tenant) return null;
        const created = await transaction.maintenanceSchedule.create({
          data: { tenantId, ...schedule }
        });
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId,
            action: 'MAINTENANCE_CREATED',
            resource: 'MAINTENANCE',
            resourceId: created.id,
            metadata: {
              status: created.status,
              startsAt: created.startsAt.toISOString(),
              endsAt: created.endsAt.toISOString(),
              affectedAreas: created.affectedAreas,
              affectedPlans: created.affectedPlans,
              affectedCustomers: created.affectedCustomers
            }
          }
        });
        return { ...created, status: created.status as MaintenanceScheduleRecord['status'] };
      });
    },
    async updateTenantMaintenance({ tenantId, scheduleId, actorId, schedule }) {
      return client.$transaction(async (transaction) => {
        const existing = await transaction.maintenanceSchedule.findFirst({
          where: { id: scheduleId, tenantId },
          select: { id: true, status: true }
        });
        if (!existing) return null;
        const updated = await transaction.maintenanceSchedule.update({
          where: { id: scheduleId },
          data: schedule
        });
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId,
            action: 'MAINTENANCE_UPDATED',
            resource: 'MAINTENANCE',
            resourceId: scheduleId,
            metadata: {
              previousStatus: existing.status,
              status: updated.status,
              startsAt: updated.startsAt.toISOString(),
              endsAt: updated.endsAt.toISOString()
            }
          }
        });
        return { ...updated, status: updated.status as MaintenanceScheduleRecord['status'] };
      });
    },
    async deleteTenantMaintenance({ tenantId, scheduleId, actorId }) {
      return client.$transaction(async (transaction) => {
        const existing = await transaction.maintenanceSchedule.findFirst({
          where: { id: scheduleId, tenantId },
          select: { id: true }
        });
        if (!existing) return false;
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId,
            action: 'MAINTENANCE_DELETED',
            resource: 'MAINTENANCE',
            resourceId: scheduleId
          }
        });
        await transaction.maintenanceSchedule.delete({ where: { id: scheduleId } });
        return true;
      });
    },
    async listClientMaintenance(tenantId, userId, erpCustomerId) {
      const now = new Date();
      const customerTargets = [userId, ...(erpCustomerId ? [erpCustomerId] : [])];
      const schedules = await client.maintenanceSchedule.findMany({
        where: {
          tenantId,
          status: { in: ['scheduled', 'active'] },
          endsAt: { gte: now },
          OR: [
            { affectedCustomers: { isEmpty: true } },
            { affectedCustomers: { hasSome: customerTargets } }
          ]
        },
        orderBy: [{ startsAt: 'asc' }, { createdAt: 'desc' }],
        take: 100
      });
      return schedules.map((item) => ({
        ...item,
        status: item.status as MaintenanceScheduleRecord['status']
      }));
    },
    async getClientChatHistory(tenantId, clientId, { limit, offset }) {
      const conversation = await client.chatConversation.findUnique({
        where: { tenantId_clientId: { tenantId, clientId } },
        include: {
          client: { select: { id: true, name: true } },
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: { sender: { select: { name: true, role: true } } }
          }
        }
      });
      if (!conversation) return { conversation: null, messages: [] };
      const messages = await client.chatMessage.findMany({
        where: { tenantId, conversationId: conversation.id },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
        include: { sender: { select: { name: true, role: true } } }
      });
      return {
        conversation: mapChatConversation(conversation),
        messages: messages.reverse().map(mapChatMessage)
      };
    },
    async listTenantChatConversations(tenantId, { limit, offset }) {
      const where = { tenantId };
      const [items, total] = await client.$transaction([
        client.chatConversation.findMany({
          where,
          orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
          take: limit,
          skip: offset,
          include: {
            client: { select: { id: true, name: true } },
            messages: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              include: { sender: { select: { name: true, role: true } } }
            }
          }
        }),
        client.chatConversation.count({ where })
      ]);
      return { items: items.map(mapChatConversation), total };
    },
    async findTenantChatConversation(tenantId, conversationId) {
      const conversation = await client.chatConversation.findFirst({
        where: { tenantId, id: conversationId },
        include: {
          client: { select: { id: true, name: true } },
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: { sender: { select: { name: true, role: true } } }
          }
        }
      });
      return conversation ? mapChatConversation(conversation) : null;
    },
    async listTenantChatMessages(tenantId, conversationId, { limit, offset }) {
      const messages = await client.chatMessage.findMany({
        where: { tenantId, conversationId },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
        include: { sender: { select: { name: true, role: true } } }
      });
      return messages.reverse().map(mapChatMessage);
    },
    async createClientChatMessage({ tenantId, clientId, body }) {
      return client.$transaction(async (transaction) => {
        const conversation = await transaction.chatConversation.upsert({
          where: { tenantId_clientId: { tenantId, clientId } },
          create: { tenantId, clientId },
          update: { status: 'open', updatedAt: new Date() }
        });
        const created = await transaction.chatMessage.create({
          data: { tenantId, conversationId: conversation.id, senderId: clientId, body },
          include: { sender: { select: { name: true, role: true } } }
        });
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId: clientId,
            action: 'CHAT_MESSAGE_SENT',
            resource: 'CHAT_CONVERSATION',
            resourceId: conversation.id,
            metadata: { senderRole: UserRole.CLIENT }
          }
        });
        const details = await transaction.chatConversation.findUniqueOrThrow({
          where: { id: conversation.id },
          include: {
            client: { select: { id: true, name: true } },
            messages: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              include: { sender: { select: { name: true, role: true } } }
            }
          }
        });
        return { conversation: mapChatConversation(details), message: mapChatMessage(created) };
      });
    },
    async createStaffChatMessage({ tenantId, conversationId, senderId, body }) {
      return client.$transaction(async (transaction) => {
        const existing = await transaction.chatConversation.findFirst({
          where: { tenantId, id: conversationId, status: 'open' },
          select: { id: true }
        });
        if (!existing) return null;
        const created = await transaction.chatMessage.create({
          data: { tenantId, conversationId, senderId, body },
          include: { sender: { select: { name: true, role: true } } }
        });
        await transaction.chatConversation.update({
          where: { id: conversationId },
          data: { updatedAt: new Date() }
        });
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId: senderId,
            action: 'CHAT_MESSAGE_SENT',
            resource: 'CHAT_CONVERSATION',
            resourceId: conversationId,
            metadata: { senderRole: created.sender.role }
          }
        });
        const details = await transaction.chatConversation.findUniqueOrThrow({
          where: { id: conversationId },
          include: {
            client: { select: { id: true, name: true } },
            messages: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              include: { sender: { select: { name: true, role: true } } }
            }
          }
        });
        return { conversation: mapChatConversation(details), message: mapChatMessage(created) };
      });
    },
    async updateChatConversationStatus({ tenantId, conversationId, actorId, status }) {
      return client.$transaction(async (transaction) => {
        const existing = await transaction.chatConversation.findFirst({
          where: { tenantId, id: conversationId },
          select: { status: true }
        });
        if (!existing) return null;
        const updated = await transaction.chatConversation.update({
          where: { id: conversationId },
          data: { status, updatedAt: new Date() },
          include: {
            client: { select: { id: true, name: true } },
            messages: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              include: { sender: { select: { name: true, role: true } } }
            }
          }
        });
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId,
            action: 'CHAT_CONVERSATION_STATUS_UPDATED',
            resource: 'CHAT_CONVERSATION',
            resourceId: conversationId,
            metadata: { previousStatus: existing.status, status }
          }
        });
        return mapChatConversation(updated);
      });
    },
    async submitClientChatSatisfaction({ tenantId, clientId, rating }) {
      return client.$transaction(async (transaction) => {
        const updated = await transaction.chatConversation.updateMany({
          where: {
            tenantId,
            clientId,
            status: 'closed',
            satisfactionRating: null
          },
          data: { satisfactionRating: rating, updatedAt: new Date() }
        });
        if (updated.count > 0) {
          const conversation = await transaction.chatConversation.findUniqueOrThrow({
            where: { tenantId_clientId: { tenantId, clientId } },
            select: { id: true }
          });
          await transaction.auditLog.create({
            data: {
              tenantId,
              actorId: clientId,
              action: 'CHAT_SATISFACTION_SUBMITTED',
              resource: 'CHAT_CONVERSATION',
              resourceId: conversation.id,
              metadata: { rating }
            }
          });
        }
        const details = await transaction.chatConversation.findUnique({
          where: { tenantId_clientId: { tenantId, clientId } },
          include: {
            client: { select: { id: true, name: true } },
            messages: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              include: { sender: { select: { name: true, role: true } } }
            }
          }
        });
        return details?.status === 'closed' ? mapChatConversation(details) : null;
      });
    },
    async getPublicAppConfiguration(tenantSlug) {
      const tenant = await client.tenant.findFirst({
        where: { slug: tenantSlug, status: TenantStatus.ACTIVE },
        select: { id: true }
      });
      if (!tenant) return null;
      return loadTenantAppConfiguration(tenant.id, true);
    },
    async getTenantAppConfiguration(tenantId) {
      return loadTenantAppConfiguration(tenantId, false);
    },
    async updateTenantAppConfiguration({ tenantId, actorId, config }) {
      return client.$transaction(async (transaction) => {
        const existingSettings = await transaction.tenantSettings.findUnique({
          where: { tenantId },
          select: { appConfig: true }
        });
        const existingConfig = isJsonObject(existingSettings?.appConfig) ? existingSettings.appConfig : {};
        const settingsConfig: Prisma.InputJsonObject = {
          ...existingConfig,
          login: config.login ?? readLoginConfiguration(existingSettings?.appConfig)
        };
        await transaction.tenantSettings.upsert({
          where: { tenantId },
          create: { tenantId, appConfig: settingsConfig },
          update: { appConfig: settingsConfig }
        });
        await transaction.tenantBranding.upsert({
          where: { tenantId },
          create: {
            tenantId,
            name: config.branding.name,
            logoUrl: config.branding.logoUrl,
            primaryColor: config.branding.primaryColor,
            secondaryColor: config.branding.secondaryColor,
            backgroundColor: config.branding.backgroundColor,
            theme: config.branding.theme
          },
          update: {
            name: config.branding.name,
            logoUrl: config.branding.logoUrl,
            primaryColor: config.branding.primaryColor,
            secondaryColor: config.branding.secondaryColor,
            backgroundColor: config.branding.backgroundColor,
            theme: config.branding.theme
          }
        });
        await transaction.appConfiguration.upsert({
          where: { tenantId },
          create: {
            tenantId,
            appName: config.app.name,
            description: config.app.description,
            supportEmail: config.app.supportEmail,
            privacyUrl: config.app.privacyUrl,
            termsUrl: config.app.termsUrl,
            home: config.home,
            menu: config.menu,
            minimumVersion: config.version.minimumVersion,
            latestVersion: config.version.latestVersion,
            forceUpdate: config.version.forceUpdate,
            maintenanceMode: config.version.maintenanceMode,
            maintenanceMessage: config.version.maintenanceMessage
          },
          update: {
            appName: config.app.name,
            description: config.app.description,
            supportEmail: config.app.supportEmail,
            privacyUrl: config.app.privacyUrl,
            termsUrl: config.app.termsUrl,
            home: config.home,
            menu: config.menu,
            minimumVersion: config.version.minimumVersion,
            latestVersion: config.version.latestVersion,
            forceUpdate: config.version.forceUpdate,
            maintenanceMode: config.version.maintenanceMode,
            maintenanceMessage: config.version.maintenanceMessage
          }
        });
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId,
            action: 'APP_CONFIG_UPDATED',
            resource: 'APP_CONFIGURATION',
            resourceId: tenantId,
            metadata: {
              appName: config.app.name,
              minimumVersion: config.version.minimumVersion,
              latestVersion: config.version.latestVersion
            }
          }
        });
        return true;
      }).then(async () => loadTenantAppConfiguration(tenantId, false));
    },
    async updateTenantFeature({ tenantId, actorId, key, enabled }) {
      return client.$transaction(async (transaction) => {
        const feature = await transaction.tenantFeature.upsert({
          where: { tenantId_key: { tenantId, key } },
          create: { tenantId, key, enabled },
          update: { enabled }
        });
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId,
            action: enabled ? 'FEATURE_ENABLED' : 'FEATURE_DISABLED',
            resource: 'TENANT_FEATURE',
            resourceId: feature.id,
            metadata: { key }
          }
        });
        return { key: feature.key, enabled: feature.enabled };
      });
    },
    async listTenantBanners(tenantId) {
      return client.appBanner.findMany({
        where: { tenantId },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
        take: 100
      });
    },
    async createTenantBanner({ tenantId, actorId, banner }) {
      return client.$transaction(async (transaction) => {
        const created = await transaction.appBanner.create({ data: { tenantId, ...banner } });
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId,
            action: 'BANNER_CREATED',
            resource: 'APP_BANNER',
            resourceId: created.id
          }
        });
        return created;
      });
    },
    async updateTenantBanner({ tenantId, bannerId, actorId, banner }) {
      return client.$transaction(async (transaction) => {
        const existing = await transaction.appBanner.findFirst({
          where: { id: bannerId, tenantId },
          select: { id: true }
        });
        if (!existing) return null;
        const updated = await transaction.appBanner.update({
          where: { id: bannerId },
          data: banner
        });
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId,
            action: 'BANNER_UPDATED',
            resource: 'APP_BANNER',
            resourceId: bannerId
          }
        });
        return updated;
      });
    },
    async deleteTenantBanner({ tenantId, bannerId, actorId }) {
      return client.$transaction(async (transaction) => {
        const existing = await transaction.appBanner.findFirst({
          where: { id: bannerId, tenantId },
          select: { id: true }
        });
        if (!existing) return false;
        await transaction.appBanner.delete({ where: { id: bannerId } });
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId,
            action: 'BANNER_DELETED',
            resource: 'APP_BANNER',
            resourceId: bannerId
          }
        });
        return true;
      });
    },
    getTenantErpIntegration(tenantId, provider) {
      return client.erpIntegration.findUnique({
        where: { tenantId_provider: { tenantId, provider } },
        select: {
          id: true,
          provider: true,
          credentialsEncrypted: true,
          settings: true,
          status: true,
          lastCheckedAt: true
        }
      });
    },
    async saveTenantErpIntegration({ tenantId, actorId, provider, credentialsEncrypted, settings }) {
      return client.$transaction(async (transaction) => {
        const tenant = await transaction.tenant.findFirst({
          where: { id: tenantId, status: TenantStatus.ACTIVE },
          select: { id: true }
        });
        if (!tenant) return null;
        const integration = await transaction.erpIntegration.upsert({
          where: { tenantId_provider: { tenantId, provider } },
          create: {
            tenantId,
            provider,
            credentialsEncrypted,
            settings,
            status: 'configured'
          },
          update: {
            credentialsEncrypted,
            settings,
            status: 'configured',
            lastCheckedAt: null
          },
          select: {
            id: true,
            provider: true,
            credentialsEncrypted: true,
            settings: true,
            status: true,
            lastCheckedAt: true
          }
        });
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId,
            action: 'ERP_INTEGRATION_CONFIGURED',
            resource: 'ERP_INTEGRATION',
            resourceId: integration.id,
            metadata: { provider }
          }
        });
        return integration;
      });
    },
    async recordTenantErpIntegrationTest({ tenantId, actorId, provider, connected, errorCode }) {
      return client.$transaction(async (transaction) => {
        const existing = await transaction.erpIntegration.findUnique({
          where: { tenantId_provider: { tenantId, provider } },
          select: { id: true }
        });
        if (!existing) return null;
        const status = connected ? 'connected' : 'error';
        const integration = await transaction.erpIntegration.update({
          where: { id: existing.id },
          data: { status, lastCheckedAt: new Date() },
          select: {
            id: true,
            provider: true,
            credentialsEncrypted: true,
            settings: true,
            status: true,
            lastCheckedAt: true
          }
        });
        await transaction.auditLog.create({
          data: {
            tenantId,
            actorId,
            action: connected ? 'ERP_INTEGRATION_TESTED' : 'ERP_INTEGRATION_TEST_FAILED',
            resource: 'ERP_INTEGRATION',
            resourceId: integration.id,
            metadata: { provider, status, ...(errorCode ? { errorCode } : {}) }
          }
        });
        return integration;
      });
    },
    async checkConnection() {
      await client.$queryRaw`SELECT 1`;
    },
    disconnect() {
      return client.$disconnect();
    }
  };
}
