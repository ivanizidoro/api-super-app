const {
  decryptSecret,
  encryptSecret,
  getSgpIntegration,
  isEncryptionKeyConfigured,
  testSgpConnection
} = require('../sgpIntegration');

function registerTenantRoutes(app, {
  tenantStore,
  io,
  persistStore,
  requireAuth,
  requireTenantAccess,
  requireRole,
  requireFeature,
  makeId,
  normalizeSlug
}) {
  app.get('/api/tenants', requireAuth, requireRole(['super_admin']), (req, res) => {
    res.json({ tenants: tenantStore.tenants });
  });

  app.post('/api/tenants', requireAuth, requireRole(['super_admin']), (req, res) => {
    const { name, slug, status = 'active' } = req.body || {};
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Bad Request', message: 'Tenant name is required.' });
    }

    const tenantSlug = slug || normalizeSlug(name);
    const exists = tenantStore.tenants.some((tenant) => tenant.slug === tenantSlug || tenant.name.toLowerCase() === name.trim().toLowerCase());
    if (exists) {
      return res.status(409).json({ error: 'Conflict', message: 'A tenant with this name or slug already exists.' });
    }

    const tenant = {
      id: makeId('tenant'),
      slug: tenantSlug,
      name: name.trim(),
      status,
      branding: {
        primaryColor: '#0066FF',
        secondaryColor: '#111827',
        backgroundColor: '#F8FAFC',
        logo: 'https://placehold.co/160x40/0066FF/white?text=' + encodeURIComponent(name.trim().slice(0, 10)),
        appName: name.trim(),
        mode: 'light'
      },
      app: {
        name: name.trim(),
        description: 'Novo provedor cadastrado no SaaS.',
        supportEmail: 'suporte@' + tenantSlug + '.com.br',
        privacyUrl: 'https://example.com/privacy',
        termsUrl: 'https://example.com/terms'
      },
      featureFlags: [
        { key: 'billing', name: 'Financeiro', status: 'enabled', icon: 'banknote', order: 1 },
        { key: 'invoices', name: 'Faturas', status: 'enabled', icon: 'receipt', order: 2 },
        { key: 'pix', name: 'PIX', status: 'enabled', icon: 'credit-card', order: 3 },
        { key: 'connection', name: 'Minha conexão', status: 'enabled', icon: 'wifi', order: 4 },
        { key: 'plan', name: 'Meu plano', status: 'enabled', icon: 'chart', order: 5 },
        { key: 'support', name: 'Chamados', status: 'enabled', icon: 'ticket', order: 6 },
        { key: 'chat', name: 'Chat', status: 'enabled', icon: 'message-square', order: 7 },
        { key: 'notifications', name: 'Notificações', status: 'enabled', icon: 'bell', order: 8 },
        { key: 'integrations', name: 'Integrações ERP', status: 'enabled', icon: 'plug', order: 9 }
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
      home: { components: [] }
    };

    tenantStore.tenants.push(tenant);
    persistStore();
    res.status(201).json({ tenant });
  });

  app.get('/api/app-config', requireAuth, requireTenantAccess, (req, res) => {
    res.json({
      tenant: req.tenant,
      branding: req.tenant.branding,
      app: req.tenant.app,
      menu: req.tenant.menu,
      home: req.tenant.home,
      featureFlags: req.tenant.featureFlags
    });
  });

  app.put('/api/app-config', requireAuth, requireTenantAccess, requireRole(['super_admin', 'provider_admin']), (req, res) => {
    const { branding, app, menu, home, tenantName } = req.body || {};

    if (tenantName) req.tenant.name = tenantName;
    if (branding) req.tenant.branding = { ...req.tenant.branding, ...branding };
    if (app) req.tenant.app = { ...req.tenant.app, ...app };
    if (menu) req.tenant.menu = menu;
    if (home) req.tenant.home = home;

    persistStore();

    res.json({
      tenant: req.tenant,
      branding: req.tenant.branding,
      app: req.tenant.app,
      menu: req.tenant.menu,
      home: req.tenant.home,
      featureFlags: req.tenant.featureFlags
    });
  });

  app.get('/api/integrations/sgp', requireAuth, requireTenantAccess, requireFeature('integrations'), requireRole(['super_admin', 'provider_admin']), (req, res) => {
    res.json({ integration: getSgpIntegration(req.tenant) });
  });

  app.put('/api/integrations/sgp', requireAuth, requireTenantAccess, requireFeature('integrations'), requireRole(['super_admin', 'provider_admin']), (req, res) => {
    const { app: appName, token } = req.body || {};
    if (typeof appName !== 'string' || !appName.trim() || appName.trim().length > 100) {
      return res.status(400).json({ error: 'Bad Request', message: 'Informe o nome do App SGP (até 100 caracteres).' });
    }

    const existing = req.tenant.integrations?.sgp;
    let encryptedToken = existing?.encryptedToken;
    if (typeof token === 'string' && token.trim()) {
      if (token.length > 1000) {
        return res.status(400).json({ error: 'Bad Request', message: 'Token SGP inválido.' });
      }
      if (!isEncryptionKeyConfigured()) {
        return res.status(503).json({ error: 'INTEGRATION_KEY_MISSING', message: 'Configure INTEGRATION_ENCRYPTION_KEY no ambiente da API antes de salvar credenciais.' });
      }
      encryptedToken = encryptSecret(token.trim());
    }
    if (!encryptedToken) {
      return res.status(400).json({ error: 'Bad Request', message: 'Informe o token SGP para configurar a integração.' });
    }

    if (!req.tenant.integrations) req.tenant.integrations = {};
    req.tenant.integrations.sgp = {
      app: appName.trim(),
      encryptedToken,
      status: 'configured',
      lastCheckedAt: null
    };
    persistStore();
    res.json({ integration: getSgpIntegration(req.tenant) });
  });

  app.post('/api/integrations/sgp/test', requireAuth, requireTenantAccess, requireFeature('integrations'), requireRole(['super_admin', 'provider_admin']), async (req, res) => {
    const integration = req.tenant.integrations?.sgp;
    if (!integration?.encryptedToken || !integration.app) {
      return res.status(400).json({ error: 'SGP_NOT_CONFIGURED', message: 'Configure as credenciais do SGP antes de testar.' });
    }
    if (!isEncryptionKeyConfigured()) {
      return res.status(503).json({ error: 'INTEGRATION_KEY_MISSING', message: 'INTEGRATION_ENCRYPTION_KEY não está configurada no ambiente da API.' });
    }

    let token;
    try {
      token = decryptSecret(integration.encryptedToken);
    } catch (error) {
      console.error('Could not decrypt SGP credentials for tenant', req.tenant.id, error);
      return res.status(503).json({ error: 'INTEGRATION_CREDENTIALS_UNAVAILABLE', message: 'Não foi possível descriptografar as credenciais. Confirme se a chave de criptografia não foi alterada.' });
    }

    try {
      await testSgpConnection({ app: integration.app, token });
      integration.status = 'connected';
      integration.lastCheckedAt = new Date().toISOString();
      persistStore();
      res.json({ integration: getSgpIntegration(req.tenant) });
    } catch (error) {
      integration.status = 'error';
      integration.lastCheckedAt = new Date().toISOString();
      persistStore();
      console.error('SGP connection test failed for tenant', req.tenant.id, error);
      res.status(502).json({
        error: 'SGP_CONNECTION_FAILED',
        message: error instanceof Error ? error.message : 'Não foi possível conectar à API SGP.'
      });
    }
  });

  app.get('/api/dashboard', requireAuth, requireTenantAccess, (req, res) => {
    const tenant = req.tenant;
    const stats = {
      activeUsers: 3421,
      activeToday: 1843,
      androidUsers: 2120,
      iosUsers: 1301,
      currentVersion: '1.5.0',
      notificationsSent: 12432,
      chatsWaiting: 14,
      chatsInProgress: 8,
      chatsFinished: 153,
      erpStatus: 'CONNECTED',
      apiStatus: 'ONLINE',
      pushStatus: 'ONLINE',
      tenant: tenant.name
    };

    res.json({ stats, tenant });
  });

  app.get('/api/feature-flags', requireAuth, requireTenantAccess, (req, res) => {
    res.json({ featureFlags: req.tenant.featureFlags });
  });

  app.put('/api/feature-flags/:key', requireAuth, requireTenantAccess, requireRole(['super_admin', 'provider_admin']), (req, res) => {
    const { key } = req.params;
    const { status, name, description, icon, order } = req.body || {};
    const feature = req.tenant.featureFlags.find((item) => item.key === key);

    if (!feature) {
      return res.status(404).json({ error: 'Feature not found' });
    }

    if (typeof status !== 'undefined') feature.status = status;
    if (name) feature.name = name;
    if (description) feature.description = description;
    if (icon) feature.icon = icon;
    if (typeof order !== 'undefined') feature.order = Number(order);

    persistStore();
    res.json({ feature });
  });

  app.post('/api/feature-flags/:key/toggle', requireAuth, requireTenantAccess, requireRole(['super_admin', 'provider_admin']), (req, res) => {
    const { key } = req.params;
    const feature = req.tenant.featureFlags.find((item) => item.key === key);

    if (!feature) {
      return res.status(404).json({ error: 'Feature not found' });
    }

    feature.status = feature.status === 'enabled' ? 'disabled' : 'enabled';
    persistStore();
    res.json({ feature });
  });

  app.get('/api/banners', requireAuth, requireTenantAccess, (req, res) => {
    res.json({ banners: req.tenant.banners || [] });
  });

  app.post('/api/banners', requireAuth, requireTenantAccess, requireRole(['super_admin', 'provider_admin']), (req, res) => {
    const payload = req.body || {};
    const banner = {
      id: makeId('banner'),
      tenantId: req.tenant.id,
      title: payload.title || 'Novo banner',
      description: payload.description || '',
      image: payload.image || 'https://placehold.co/900x220/1f2937/ffffff?text=Banner',
      buttonText: payload.buttonText || 'Saiba mais',
      action: payload.action || '/',
      startAt: payload.startAt || new Date().toISOString(),
      endAt: payload.endAt || new Date(Date.now() + 86400000).toISOString(),
      order: Number(payload.order || 0),
      status: payload.status || 'active'
    };

    req.tenant.banners.push(banner);
    persistStore();
    res.status(201).json({ banner });
  });

  app.put('/api/banners/:id', requireAuth, requireTenantAccess, requireRole(['super_admin', 'provider_admin']), (req, res) => {
    const banner = (req.tenant.banners || []).find((item) => item.id === req.params.id);
    if (!banner) return res.status(404).json({ error: 'Banner not found' });

    Object.assign(banner, req.body || {});
    persistStore();
    res.json({ banner });
  });

  app.delete('/api/banners/:id', requireAuth, requireTenantAccess, requireRole(['super_admin', 'provider_admin']), (req, res) => {
    const index = (req.tenant.banners || []).findIndex((item) => item.id === req.params.id);
    if (index === -1) return res.status(404).json({ error: 'Banner not found' });

    const [removed] = req.tenant.banners.splice(index, 1);
    persistStore();
    res.json({ removed });
  });

  app.get('/api/maintenance', requireAuth, requireTenantAccess, (req, res) => {
    res.json({ maintenance: req.tenant.maintenance || [] });
  });

  app.post('/api/maintenance', requireAuth, requireTenantAccess, requireRole(['super_admin', 'provider_admin']), (req, res) => {
    const payload = req.body || {};
    const item = {
      id: makeId('maintenance'),
      tenantId: req.tenant.id,
      title: payload.title || 'Nova manutenção',
      description: payload.description || '',
      startAt: payload.startAt || new Date().toISOString(),
      endAt: payload.endAt || new Date(Date.now() + 3600000).toISOString(),
      status: payload.status || 'scheduled',
      affectedAreas: payload.affectedAreas || [],
      affectedPlans: payload.affectedPlans || [],
      affectedCustomers: payload.affectedCustomers || []
    };

    req.tenant.maintenance.push(item);
    persistStore();
    res.status(201).json({ maintenance: item });
  });

  app.put('/api/maintenance/:id', requireAuth, requireTenantAccess, requireRole(['super_admin', 'provider_admin']), (req, res) => {
    const item = (req.tenant.maintenance || []).find((entry) => entry.id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Maintenance not found' });

    Object.assign(item, req.body || {});
    persistStore();
    res.json({ maintenance: item });
  });

  app.delete('/api/maintenance/:id', requireAuth, requireTenantAccess, requireRole(['super_admin', 'provider_admin']), (req, res) => {
    const index = (req.tenant.maintenance || []).findIndex((item) => item.id === req.params.id);
    if (index === -1) return res.status(404).json({ error: 'Maintenance not found' });

    const [removed] = req.tenant.maintenance.splice(index, 1);
    persistStore();
    res.json({ removed });
  });

  app.get('/api/notifications', requireAuth, requireTenantAccess, requireFeature('notifications'), (req, res) => {
    res.json({ notifications: tenantStore.notifications.filter((item) => item.tenantId === req.tenant.id) });
  });

  app.post('/api/notifications', requireAuth, requireTenantAccess, requireFeature('notifications'), requireRole(['super_admin', 'provider_admin']), (req, res) => {
    const payload = req.body || {};
    const { title, message, type = 'information', status = 'active', expiresAt, targetUserId = null } = payload;

    if (typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ error: 'Bad Request', message: 'Title is required.' });
    }

    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'Bad Request', message: 'Notification message is required.' });
    }

    if (!['information', 'warning', 'alert'].includes(type)) {
      return res.status(400).json({ error: 'Bad Request', message: 'Invalid notification type.' });
    }

    if (!['active', 'inactive'].includes(status)) {
      return res.status(400).json({ error: 'Bad Request', message: 'Invalid notification status.' });
    }

    if (targetUserId) {
      const targetUser = tenantStore.users.find((user) => user.id === targetUserId && user.tenantId === req.tenant.id && user.role === 'client');
      if (!targetUser) {
        return res.status(400).json({ error: 'Bad Request', message: 'Target must be a client belonging to this tenant.' });
      }
    }

    const expiration = expiresAt ? new Date(expiresAt) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    if (Number.isNaN(expiration.getTime())) {
      return res.status(400).json({ error: 'Bad Request', message: 'Invalid notification expiration date.' });
    }
    if (expiration.getTime() <= Date.now()) {
      return res.status(400).json({ error: 'Bad Request', message: 'Notification expiration must be in the future.' });
    }

    const notification = {
      id: makeId('notif'),
      tenantId: req.tenant.id,
      type,
      title: title.trim(),
      message: message.trim(),
      status,
      startAt: new Date().toISOString(),
      expiresAt: expiration.toISOString(),
      targetUserId,
      readBy: []
    };

    tenantStore.notifications.push(notification);
    persistStore();
    res.status(201).json({ notification });
  });

  app.put('/api/notifications/:id', requireAuth, requireTenantAccess, requireFeature('notifications'), requireRole(['super_admin', 'provider_admin']), (req, res) => {
    const notification = (tenantStore.notifications || []).find((item) => item.id === req.params.id && item.tenantId === req.tenant.id);
    if (!notification) return res.status(404).json({ error: 'Notification not found' });

    const payload = req.body || {};
    const { title, message, type, status, expiresAt, targetUserId } = payload;
    if (title !== undefined && (typeof title !== 'string' || !title.trim())) {
      return res.status(400).json({ error: 'Bad Request', message: 'Title is required.' });
    }
    if (message !== undefined && (typeof message !== 'string' || !message.trim())) {
      return res.status(400).json({ error: 'Bad Request', message: 'Notification message is required.' });
    }
    if (type !== undefined && !['information', 'warning', 'alert'].includes(type)) {
      return res.status(400).json({ error: 'Bad Request', message: 'Invalid notification type.' });
    }
    if (status !== undefined && !['active', 'inactive'].includes(status)) {
      return res.status(400).json({ error: 'Bad Request', message: 'Invalid notification status.' });
    }
    if (targetUserId !== undefined && targetUserId !== null) {
      const targetUser = tenantStore.users.find((user) => user.id === targetUserId && user.tenantId === req.tenant.id && user.role === 'client');
      if (!targetUser) {
        return res.status(400).json({ error: 'Bad Request', message: 'Target must be a client belonging to this tenant.' });
      }
    }
    if (expiresAt !== undefined) {
      const expiration = new Date(expiresAt);
      if (Number.isNaN(expiration.getTime()) || expiration.getTime() <= Date.now()) {
        return res.status(400).json({ error: 'Bad Request', message: 'Notification expiration must be a valid future date.' });
      }
      notification.expiresAt = expiration.toISOString();
    }
    if (title !== undefined) notification.title = title.trim();
    if (message !== undefined) notification.message = message.trim();
    if (type !== undefined) notification.type = type;
    if (status !== undefined) notification.status = status;
    if (targetUserId !== undefined) notification.targetUserId = targetUserId;
    persistStore();
    res.json({ notification });
  });

  app.delete('/api/notifications/:id', requireAuth, requireTenantAccess, requireFeature('notifications'), requireRole(['super_admin', 'provider_admin']), (req, res) => {
    const index = (tenantStore.notifications || []).findIndex((item) => item.id === req.params.id && item.tenantId === req.tenant.id);
    if (index === -1) return res.status(404).json({ error: 'Notification not found' });

    const [removed] = tenantStore.notifications.splice(index, 1);
    persistStore();
    res.json({ removed });
  });

  app.get('/api/tickets', requireAuth, requireTenantAccess, (req, res) => {
    const tickets = (req.tenant.tickets || [])
      .slice()
      .sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt))
      .map((ticket) => ({
        ...ticket,
        comments: Array.isArray(ticket.comments) ? ticket.comments : []
      }));

    res.json({ tickets });
  });

  app.get('/api/tickets/summary', requireAuth, requireTenantAccess, (req, res) => {
    const tickets = req.tenant.tickets || [];
    const open = tickets.filter((ticket) => ticket.status === 'open').length;
    const inProgress = tickets.filter((ticket) => ticket.status === 'in_progress').length;
    const resolved = tickets.filter((ticket) => ticket.status === 'resolved').length;
    const closed = tickets.filter((ticket) => ticket.status === 'closed').length;

    const responseTimes = tickets
      .map((ticket) => {
        const createdAt = new Date(ticket.createdAt || Date.now()).getTime();
        const firstComment = Array.isArray(ticket.comments) && ticket.comments.length
          ? new Date(ticket.comments[0].createdAt || ticket.createdAt || Date.now()).getTime()
          : createdAt;
        return Math.max(0, (firstComment - createdAt) / (1000 * 60 * 60));
      })
      .filter((value) => Number.isFinite(value));

    const resolutionTimes = tickets
      .filter((ticket) => ticket.status === 'resolved' || ticket.status === 'closed')
      .map((ticket) => {
        const createdAt = new Date(ticket.createdAt || Date.now()).getTime();
        const updatedAt = new Date(ticket.updatedAt || ticket.createdAt || Date.now()).getTime();
        return Math.max(0, (updatedAt - createdAt) / (1000 * 60 * 60));
      })
      .filter((value) => Number.isFinite(value));

    const slaRisk = tickets.filter((ticket) => {
      if (!['open', 'in_progress'].includes(ticket.status)) return false;
      const createdAt = new Date(ticket.createdAt || Date.now()).getTime();
      const ageHours = (Date.now() - createdAt) / (1000 * 60 * 60);
      return ageHours > 24;
    }).length;

    const firstResponseHours = responseTimes.length ? Number((responseTimes.reduce((sum, value) => sum + value, 0) / responseTimes.length).toFixed(1)) : 0;
    const avgResolutionHours = resolutionTimes.length ? Number((resolutionTimes.reduce((sum, value) => sum + value, 0) / resolutionTimes.length).toFixed(1)) : 0;
    const resolvedRate = tickets.length ? Number(((resolved / tickets.length) * 100).toFixed(1)) : 0;

    const summary = {
      total: tickets.length,
      open,
      inProgress,
      resolved,
      closed,
      firstResponseHours,
      avgResolutionHours,
      resolvedRate,
      slaRisk
    };

    res.json({ summary });
  });

  app.get('/api/tickets/:id', requireAuth, requireTenantAccess, (req, res) => {
    const ticket = (req.tenant.tickets || []).find((item) => item.id === req.params.id);
    if (!ticket) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    res.json({ ticket: { ...ticket, comments: Array.isArray(ticket.comments) ? ticket.comments : [] } });
  });

  app.post('/api/tickets', requireAuth, requireTenantAccess, requireRole(['super_admin', 'provider_admin', 'attendant']), (req, res) => {
    const { title, category = 'internet', priority = 'medium', description = '', status = 'open' } = req.body || {};

    if (!title || !title.trim()) {
      return res.status(400).json({ error: 'Bad Request', message: 'Title is required.' });
    }

    const ticket = {
      id: makeId('ticket'),
      tenantId: req.tenant.id,
      title: title.trim(),
      category,
      priority,
      status,
      description: description.trim(),
      createdBy: req.user.sub,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      comments: []
    };

    if (!Array.isArray(req.tenant.tickets)) {
      req.tenant.tickets = [];
    }

    req.tenant.tickets.unshift(ticket);
    persistStore();
    res.status(201).json({ ticket });
  });

  app.patch('/api/tickets/:id/status', requireAuth, requireTenantAccess, requireRole(['super_admin', 'provider_admin', 'attendant']), (req, res) => {
    const { status } = req.body || {};
    const validStatuses = ['open', 'in_progress', 'resolved', 'closed'];
    const ticket = (req.tenant.tickets || []).find((item) => item.id === req.params.id);

    if (!ticket) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: 'Bad Request', message: 'Invalid ticket status.' });
    }

    ticket.status = status;
    ticket.updatedAt = new Date().toISOString();
    persistStore();

    res.json({ ticket });
  });

  app.post('/api/tickets/:id/comments', requireAuth, requireTenantAccess, requireRole(['super_admin', 'provider_admin', 'attendant', 'client']), (req, res) => {
    const { text } = req.body || {};
    const ticket = (req.tenant.tickets || []).find((item) => item.id === req.params.id);

    if (!ticket) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    if (!text || !text.trim()) {
      return res.status(400).json({ error: 'Bad Request', message: 'Comment text is required.' });
    }

    if (!Array.isArray(ticket.comments)) {
      ticket.comments = [];
    }

    const comment = {
      id: makeId('comment'),
      author: req.user.sub,
      text: text.trim(),
      createdAt: new Date().toISOString()
    };

    ticket.comments.push(comment);
    ticket.updatedAt = new Date().toISOString();
    persistStore();

    res.status(201).json({ comment, ticket });
  });

  app.get('/api/home', requireAuth, requireTenantAccess, (req, res) => {
    res.json({ home: req.tenant.home || { components: [] } });
  });

  app.put('/api/home', requireAuth, requireTenantAccess, requireRole(['super_admin', 'provider_admin']), (req, res) => {
    req.tenant.home = req.body || { components: [] };
    persistStore();
    res.json({ home: req.tenant.home });
  });

  app.get('/api/chat/history', requireAuth, requireTenantAccess, requireFeature('chat'), (req, res) => {
    const messages = tenantStore.chats
      .filter((message) => message.tenantId === req.tenant.id)
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

    res.json({ messages });
  });

  app.post('/api/chat/messages', requireAuth, requireTenantAccess, requireFeature('chat'), (req, res) => {
    const { text, to = 'support' } = req.body || {};
    if (!text || !text.trim()) {
      return res.status(400).json({ error: 'Bad Request', message: 'Message text is required.' });
    }

    const message = {
      id: `chat-${Date.now()}`,
      tenantId: req.tenant.id,
      from: req.user.sub,
      to,
      text: text.trim(),
      createdAt: new Date().toISOString(),
      status: 'sent'
    };

    tenantStore.chats.push(message);
    persistStore();
    io.to(req.tenant.id).emit('chat:message', message);

    res.status(201).json({ message });
  });

  app.get('/api/profile', requireAuth, (req, res) => {
    const user = tenantStore.users.find((item) => item.id === req.user.sub);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role, tenantId: user.tenantId } });
  });

  app.get('/api/users', requireAuth, requireTenantAccess, (req, res) => {
    const users = tenantStore.users.filter((user) => {
      if (req.user.role === 'super_admin') {
        return user.tenantId === req.tenant.id || user.role === 'super_admin';
      }
      return user.tenantId === req.tenant.id;
    });

    res.json({ users: users.map(({ password, ...user }) => user) });
  });

  app.post('/api/users', requireAuth, requireTenantAccess, requireRole(['super_admin', 'provider_admin']), (req, res) => {
    const { name, email, password, role = 'client' } = req.body || {};

    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Bad Request', message: 'Name, email and password are required.' });
    }

    if (tenantStore.users.some((user) => user.email.toLowerCase() === email.toLowerCase())) {
      return res.status(409).json({ error: 'Conflict', message: 'A user with this email already exists.' });
    }

    const userRole = ['provider_admin', 'attendant', 'client'].includes(role) ? role : 'client';
    const user = {
      id: makeId('user'),
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password,
      role: userRole,
      tenantId: req.tenant.id,
      active: true
    };

    tenantStore.users.push(user);
    persistStore();
    res.status(201).json({ user: { ...user, password: undefined } });
  });

  app.patch('/api/users/:id/sgp-mapping', requireAuth, requireTenantAccess, requireFeature('integrations'), requireRole(['super_admin', 'provider_admin']), (req, res) => {
    const user = tenantStore.users.find((item) => item.id === req.params.id && item.tenantId === req.tenant.id && item.role === 'client');
    if (!user) return res.status(404).json({ error: 'Client not found' });

    const { sgpCustomerId, sgpContractId } = req.body || {};
    const customerId = sgpCustomerId === '' || sgpCustomerId === null ? null : String(sgpCustomerId || '');
    const contractId = sgpContractId === '' || sgpContractId === null ? null : String(sgpContractId || '');
    if ((customerId === null) !== (contractId === null)) {
      return res.status(400).json({ error: 'Bad Request', message: 'Informe o ID do cliente e do contrato juntos, ou deixe ambos vazios para remover o vínculo.' });
    }
    if (customerId !== null && (!/^\d{1,20}$/.test(customerId) || !/^\d{1,20}$/.test(contractId))) {
      return res.status(400).json({ error: 'Bad Request', message: 'Os IDs do SGP devem conter apenas números.' });
    }

    user.sgpCustomerId = customerId;
    user.sgpContractId = contractId;
    persistStore();
    const { password, ...safeUser } = user;
    res.json({ user: safeUser });
  });
}

module.exports = { registerTenantRoutes };
