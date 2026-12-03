const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const DATA_DIR = path.join(__dirname, '..', 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const DB_PATH = path.join(DATA_DIR, 'saas.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS app_state (
    id TEXT PRIMARY KEY,
    state_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

function buildDemoInvoices() {
  return [
    {
      id: 'INV-2026-09',
      customerId: 'user-client',
      description: 'Plano Fibra 500 Mbps - Setembro/2026',
      dueDate: '2026-09-15',
      status: 'paid',
      amount: 149.9,
      paidAt: '2026-09-14T13:30:00.000Z'
    },
    {
      id: 'INV-2026-10',
      customerId: 'user-client',
      description: 'Plano Fibra 500 Mbps - Outubro/2026',
      dueDate: '2026-10-15',
      status: 'pending',
      amount: 149.9
    }
  ];
}

function ensureTenantInvoices(store) {
  let changed = false;
  store.tenants.forEach((tenant) => {
    if (!Array.isArray(tenant.invoices)) {
      tenant.invoices = tenant.id === 'tenant-1' ? buildDemoInvoices() : [];
      changed = true;
    }
  });
  return changed;
}

function ensureTenantNotifications(store) {
  let changed = false;
  store.tenants.forEach((tenant) => {
    if (!Array.isArray(tenant.featureFlags)) {
      tenant.featureFlags = [];
      changed = true;
    }

    if (!tenant.featureFlags.some((feature) => feature.key === 'notifications')) {
      tenant.featureFlags.push({ key: 'notifications', name: 'Notificações', status: 'enabled', icon: 'bell', order: 11 });
      changed = true;
    }
    if (!tenant.featureFlags.some((feature) => feature.key === 'integrations')) {
      tenant.featureFlags.push({ key: 'integrations', name: 'Integrações ERP', status: 'enabled', icon: 'plug', order: 12 });
      changed = true;
    }
  });

  if (Array.isArray(store.notifications)) {
    store.notifications.forEach((notification) => {
      if (!Array.isArray(notification.readBy)) {
        notification.readBy = [];
        changed = true;
      }
    });
  }
  return changed;
}

function buildInitialStore() {
  return {
    tenants: [
      {
        id: 'tenant-1',
        slug: 'netvip',
        name: 'Net Vip',
        status: 'active',
        branding: {
          primaryColor: '#0066FF',
          secondaryColor: '#111827',
          backgroundColor: '#F8FAFC',
          logo: 'https://placehold.co/160x40/0066FF/white?text=Net+Vip',
          appName: 'Minha Net',
          mode: 'light'
        },
        app: {
          name: 'Minha Net',
          description: 'Portal do cliente para visão geral, pagamentos e suporte.',
          supportEmail: 'suporte@netvip.com.br',
          privacyUrl: 'https://netvip.com.br/privacy',
          termsUrl: 'https://netvip.com.br/terms'
        },
        featureFlags: [
          { key: 'billing', name: 'Financeiro', status: 'enabled', icon: 'banknote', order: 1 },
          { key: 'invoices', name: 'Faturas', status: 'enabled', icon: 'receipt', order: 2 },
          { key: 'pix', name: 'PIX', status: 'enabled', icon: 'credit-card', order: 3 },
          { key: 'connection', name: 'Minha conexão', status: 'enabled', icon: 'wifi', order: 4 },
          { key: 'plan', name: 'Meu plano', status: 'enabled', icon: 'chart', order: 5 },
          { key: 'support', name: 'Chamados', status: 'enabled', icon: 'ticket', order: 6 },
          { key: 'chat', name: 'Chat', status: 'enabled', icon: 'message-square', order: 7 },
          { key: 'unlock', name: 'Desbloqueio', status: 'enabled', icon: 'unlock', order: 8 },
          { key: 'speedtest', name: 'Teste de velocidade', status: 'disabled', icon: 'gauge', order: 9 },
          { key: 'referral', name: 'Indique um amigo', status: 'disabled', icon: 'users', order: 10 },
          { key: 'notifications', name: 'Notificações', status: 'enabled', icon: 'bell', order: 11 },
          { key: 'integrations', name: 'Integrações ERP', status: 'enabled', icon: 'plug', order: 12 }
        ],
        menu: [
          { label: 'Início', key: 'home', enabled: true, order: 1 },
          { label: 'Minha conexão', key: 'connection', enabled: true, order: 2 },
          { label: 'Financeiro', key: 'finance', enabled: true, order: 3 },
          { label: 'Faturas', key: 'invoices', enabled: true, order: 4 },
          { label: 'Meu plano', key: 'plan', enabled: true, order: 5 },
          { label: 'Chamados', key: 'support', enabled: true, order: 6 },
          { label: 'Notificações', key: 'notifications', enabled: true, order: 7 },
          { label: 'Chat', key: 'chat', enabled: true, order: 8 }
        ],
        banners: [
          {
            id: 'banner-1',
            title: 'Upgrade de fibra',
            description: 'Aproveite agora a nova linha de fibra 1 Gbps.',
            image: 'https://placehold.co/900x220/0f172a/ffffff?text=Fibra+1Gbps',
            buttonText: 'Saiba mais',
            action: '/plans',
            startAt: '2026-01-01T00:00:00.000Z',
            endAt: '2026-12-31T00:00:00.000Z',
            status: 'active',
            order: 1
          }
        ],
        maintenance: [
          {
            id: 'maintenance-1',
            title: 'Manutenção de infraestrutura',
            description: 'Ajuste em roteadores e enlaces da região sul.',
            startAt: '2026-10-08T00:00:00.000Z',
            endAt: '2026-10-09T02:00:00.000Z',
            status: 'scheduled',
            affectedAreas: ['Zona Sul'],
            affectedPlans: ['Fibra 500Mbps'],
            affectedCustomers: []
          }
        ],
        invoices: buildDemoInvoices(),
        tickets: [
          {
            id: 'ticket-1001',
            tenantId: 'tenant-1',
            title: 'Instabilidade no Wi‑Fi',
            category: 'internet',
            priority: 'high',
            status: 'open',
            description: 'O roteador está com quedas frequentes no fim da tarde.',
            createdBy: 'user-client',
            createdAt: '2026-10-07T08:45:00.000Z',
            updatedAt: '2026-10-07T08:45:00.000Z',
            comments: [
              {
                id: 'comment-1',
                author: 'user-client',
                text: 'A queda acontece principalmente à noite.',
                createdAt: '2026-10-07T09:00:00.000Z'
              }
            ]
          },
          {
            id: 'ticket-1002',
            tenantId: 'tenant-1',
            title: 'Pagamento pendente',
            category: 'billing',
            priority: 'medium',
            status: 'in_progress',
            description: 'Solicitei confirmação do boleto e do status do pagamento atual.',
            createdBy: 'user-client',
            createdAt: '2026-10-05T12:00:00.000Z',
            updatedAt: '2026-10-06T16:30:00.000Z',
            comments: [
              {
                id: 'comment-2',
                author: 'user-provider-admin',
                text: 'Vamos revisar a fatura e confirmar o recebimento do PIX.',
                createdAt: '2026-10-06T16:30:00.000Z'
              }
            ]
          },
          {
            id: 'ticket-1003',
            tenantId: 'tenant-1',
            title: 'Mudança de plano',
            category: 'plan',
            priority: 'low',
            status: 'resolved',
            description: 'Cliente deseja migrar para o plano de 1 Gbps.',
            createdBy: 'user-client',
            createdAt: '2026-09-30T10:15:00.000Z',
            updatedAt: '2026-10-02T09:10:00.000Z',
            comments: [
              {
                id: 'comment-3',
                author: 'user-provider-admin',
                text: 'Plano foi revisado e a migração foi aprovada.',
                createdAt: '2026-10-02T09:10:00.000Z'
              }
            ]
          }
        ],
        home: {
          components: [
            { key: 'greeting', title: 'Saudação', enabled: true, order: 1 },
            { key: 'connection-status', title: 'Status da conexão', enabled: true, order: 2 },
            { key: 'invoice', title: 'Fatura', enabled: true, order: 3 },
            { key: 'shortcuts', title: 'Atalhos', enabled: true, order: 4 },
            { key: 'banner', title: 'Banner', enabled: true, order: 5 },
            { key: 'chat', title: 'Chat', enabled: true, order: 6 }
          ]
        }
      },
      {
        id: 'tenant-2',
        slug: 'provedor-abc',
        name: 'Provedor ABC',
        status: 'active',
        branding: {
          primaryColor: '#7C3AED',
          secondaryColor: '#312E81',
          backgroundColor: '#F5F3FF',
          logo: 'https://placehold.co/160x40/7C3AED/white?text=ABC',
          appName: 'ABC Internet',
          mode: 'dark'
        },
        app: {
          name: 'ABC Internet',
          description: 'Experiência de cliente para internet residencial e corporativa.',
          supportEmail: 'suporte@provedorabc.com.br',
          privacyUrl: 'https://provedorabc.com.br/privacy',
          termsUrl: 'https://provedorabc.com.br/terms'
        },
        featureFlags: [
          { key: 'billing', name: 'Financeiro', status: 'enabled', icon: 'banknote', order: 1 },
          { key: 'invoices', name: 'Faturas', status: 'enabled', icon: 'receipt', order: 2 },
          { key: 'pix', name: 'PIX', status: 'enabled', icon: 'credit-card', order: 3 },
          { key: 'connection', name: 'Minha conexão', status: 'enabled', icon: 'wifi', order: 4 },
          { key: 'plan', name: 'Meu plano', status: 'enabled', icon: 'chart', order: 5 },
          { key: 'support', name: 'Chamados', status: 'enabled', icon: 'ticket', order: 6 },
          { key: 'chat', name: 'Chat', status: 'enabled', icon: 'message-square', order: 7 },
          { key: 'unlock', name: 'Desbloqueio', status: 'disabled', icon: 'unlock', order: 8 }
        ],
        menu: [
          { label: 'Início', key: 'home', enabled: true, order: 1 },
          { label: 'Minha conexão', key: 'connection', enabled: true, order: 2 },
          { label: 'Financeiro', key: 'finance', enabled: true, order: 3 },
          { label: 'Notificações', key: 'notifications', enabled: true, order: 4 },
          { label: 'Chat', key: 'chat', enabled: true, order: 5 }
        ],
        banners: [],
        maintenance: [],
        invoices: [],
        tickets: [],
        home: { components: [] }
      }
    ],
    users: [
      {
        id: 'user-super-admin',
        name: 'Super Admin',
        email: 'super@saas.local',
        password: 'admin123',
        role: 'super_admin',
        tenantId: null,
        active: true
      },
      {
        id: 'user-provider-admin',
        name: 'Net Vip Admin',
        email: 'admin@netvip.local',
        password: 'admin123',
        role: 'provider_admin',
        tenantId: 'tenant-1',
        active: true
      },
      {
        id: 'user-attendant',
        name: 'Atendente Net Vip',
        email: 'atendente@netvip.local',
        password: 'admin123',
        role: 'attendant',
        tenantId: 'tenant-1',
        active: true
      },
      {
        id: 'user-client',
        name: 'Cliente Net Vip',
        email: 'cliente@netvip.local',
        password: 'admin123',
        role: 'client',
        tenantId: 'tenant-1',
        active: true
      }
    ],
    notifications: [
      {
        id: 'notif-1',
        tenantId: 'tenant-1',
        type: 'information',
        title: 'Atualização de firmware',
        message: 'O firmware da rede foi atualizado com melhorias de estabilidade.',
        status: 'active',
        startAt: '2026-10-07T00:00:00.000Z',
        expiresAt: '2026-10-14T00:00:00.000Z'
      }
    ],
    chats: [
      {
        id: 'chat-1',
        tenantId: 'tenant-1',
        from: 'user-client',
        to: 'user-attendant',
        text: 'Bom dia, preciso de suporte com minha conexão.',
        createdAt: new Date().toISOString(),
        status: 'delivered'
      }
    ]
  };
}

function persistState(state) {
  if (!state) {
    return;
  }

  global.__APP_STORE__ = state;
  const serialized = JSON.stringify(state, null, 2);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STORE_PATH, serialized, 'utf8');
  db.prepare(
    'INSERT INTO app_state (id, state_json, updated_at) VALUES (@id, @state_json, @updated_at) ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at'
  ).run({
    id: 'current',
    state_json: serialized,
    updated_at: new Date().toISOString()
  });
}

function loadStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true });

  const row = db.prepare('SELECT state_json FROM app_state WHERE id = ?').get('current');
  if (row) {
    try {
      const parsed = JSON.parse(row.state_json);
      if (parsed && Array.isArray(parsed.tenants) && Array.isArray(parsed.users)) {
        const migratedInvoices = ensureTenantInvoices(parsed);
        const migratedNotifications = ensureTenantNotifications(parsed);
        const migrated = migratedInvoices || migratedNotifications;
        global.__APP_STORE__ = parsed;
        if (migrated) {
          persistState(parsed);
        } else {
          fs.writeFileSync(STORE_PATH, JSON.stringify(parsed, null, 2), 'utf8');
        }
        return parsed;
      }
    } catch (error) {
      // ignore and fall through to seed below
    }
  }

  if (fs.existsSync(STORE_PATH)) {
    try {
      const fileState = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
      if (fileState && Array.isArray(fileState.tenants) && Array.isArray(fileState.users)) {
        ensureTenantInvoices(fileState);
        ensureTenantNotifications(fileState);
        global.__APP_STORE__ = fileState;
        persistState(fileState);
        return fileState;
      }
    } catch (error) {
      // ignore and fall through to seed below
    }
  }

  const seed = buildInitialStore();
  global.__APP_STORE__ = seed;
  persistState(seed);
  return seed;
}

function persistStore(state = global.__APP_STORE__) {
  persistState(state);
}

module.exports = {
  buildInitialStore,
  loadStore,
  persistStore
};
