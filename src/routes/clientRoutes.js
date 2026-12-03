const { getClientOverview, getClientStatus, getClientBilling, getClientTickets } = require('../clientPortalService');
const { createSgpTicket, getSgpBilling, getSgpContract, getSgpTickets, SgpClientError } = require('../sgpClientService');

function isSgpEnabled(tenant) {
  return tenant.featureFlags?.some((flag) => flag.key === 'integrations' && flag.status === 'enabled')
    && Boolean(tenant.integrations?.sgp);
}

function sendSgpError(res, error, operation) {
  if (!(error instanceof SgpClientError)) {
    console.error(`SGP ${operation} failed`, error);
  }
  return res.status(error.status || 502).json({
    error: error.code || 'SGP_API_ERROR',
    message: error.message || 'Não foi possível consultar o SGP.'
  });
}

function registerClientRoutes(app, { tenantStore, requireAuth, requireTenantAccess, requireFeature, requireRole, persistStore, makeId }) {
  app.get('/api/client/overview', requireAuth, requireTenantAccess, (req, res) => {
    res.json({ overview: getClientOverview(req.tenant, req.user) });
  });

  app.get('/api/client/status', requireAuth, requireTenantAccess, async (req, res) => {
    if (req.user.role === 'client' && isSgpEnabled(req.tenant)) {
      try {
        if (req.tenant.integrations.sgp.status !== 'connected') {
          throw new SgpClientError(503, 'SGP_NOT_CONNECTED', 'A integração SGP está configurada, mas ainda não foi validada pelo administrador.');
        }
        const user = tenantStore.users.find((item) => item.id === req.user.sub && item.tenantId === req.tenant.id);
        return res.json({ status: await getSgpContract(req.tenant, user) });
      } catch (error) {
        return sendSgpError(res, error, 'contract lookup');
      }
    }
    res.json({ status: getClientStatus(req.tenant) });
  });

  app.get('/api/client/notifications', requireAuth, requireTenantAccess, requireFeature('notifications'), (req, res) => {
    const now = Date.now();
    const notifications = (tenantStore.notifications || [])
      .filter((notification) => {
        const startsAt = new Date(notification.startAt || 0).getTime();
        const expiresAt = notification.expiresAt ? new Date(notification.expiresAt).getTime() : Number.POSITIVE_INFINITY;
        return notification.tenantId === req.tenant.id
          && notification.status === 'active'
          && (!notification.targetUserId || notification.targetUserId === req.user.sub)
          && startsAt <= now
          && expiresAt >= now;
      })
      .map((notification) => ({
        id: notification.id,
        type: notification.type,
        title: notification.title,
        message: notification.message,
        createdAt: notification.startAt,
        read: Array.isArray(notification.readBy) && notification.readBy.includes(req.user.sub)
      }))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    res.json({ notifications });
  });

  app.patch('/api/client/notifications/:id/read', requireAuth, requireTenantAccess, requireFeature('notifications'), (req, res) => {
    const notification = (tenantStore.notifications || []).find((item) => (
      item.id === req.params.id
      && item.tenantId === req.tenant.id
      && (!item.targetUserId || item.targetUserId === req.user.sub)
    ));
    if (!notification || notification.status !== 'active') {
      return res.status(404).json({ error: 'Notification not found' });
    }

    if (!Array.isArray(notification.readBy)) notification.readBy = [];
    if (!notification.readBy.includes(req.user.sub)) notification.readBy.push(req.user.sub);
    persistStore();
    res.json({ notificationId: notification.id, read: true });
  });

  app.get('/api/client/billing', requireAuth, requireTenantAccess, requireFeature('billing'), async (req, res) => {
    if (req.user.role === 'client' && isSgpEnabled(req.tenant)) {
      try {
        if (req.tenant.integrations.sgp.status !== 'connected') {
          throw new SgpClientError(503, 'SGP_NOT_CONNECTED', 'A integração SGP está configurada, mas ainda não foi validada pelo administrador.');
        }
        const user = tenantStore.users.find((item) => item.id === req.user.sub && item.tenantId === req.tenant.id);
        return res.json({ billing: await getSgpBilling(req.tenant, user) });
      } catch (error) {
        return sendSgpError(res, error, 'billing lookup');
      }
    }
    res.json({ billing: getClientBilling(req.tenant, req.user) });
  });

  app.post('/api/invoices', requireAuth, requireTenantAccess, requireFeature('billing'), requireRole(['super_admin', 'provider_admin', 'attendant']), (req, res) => {
    const { customerId, description, dueDate, amount } = req.body || {};
    const parsedAmount = Number(amount);
    const customer = tenantStore.users.find((user) => user.id === customerId && user.tenantId === req.tenant.id && user.role === 'client');

    if (!customer) {
      return res.status(400).json({ error: 'Bad Request', message: 'A valid client from this tenant is required.' });
    }

    if (!description || !description.trim()) {
      return res.status(400).json({ error: 'Bad Request', message: 'Invoice description is required.' });
    }

    const parsedDueDate = typeof dueDate === 'string' ? new Date(dueDate + 'T00:00:00.000Z') : null;
    if (
      !dueDate
      || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)
      || !parsedDueDate
      || Number.isNaN(parsedDueDate.getTime())
      || parsedDueDate.toISOString().slice(0, 10) !== dueDate
    ) {
      return res.status(400).json({ error: 'Bad Request', message: 'A valid due date is required.' });
    }

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ error: 'Bad Request', message: 'Invoice amount must be greater than zero.' });
    }

    if (!Array.isArray(req.tenant.invoices)) {
      req.tenant.invoices = [];
    }

    const invoice = {
      id: makeId('invoice'),
      customerId,
      description: description.trim(),
      dueDate,
      status: 'pending',
      amount: Number(parsedAmount.toFixed(2)),
      createdAt: new Date().toISOString()
    };

    req.tenant.invoices.push(invoice);
    persistStore();
    res.status(201).json({ invoice });
  });

  app.patch('/api/invoices/:id/status', requireAuth, requireTenantAccess, requireFeature('billing'), requireRole(['super_admin', 'provider_admin', 'attendant']), (req, res) => {
    const { status } = req.body || {};
    if (!['paid', 'pending'].includes(status)) {
      return res.status(400).json({ error: 'Bad Request', message: 'Invoice status must be paid or pending.' });
    }

    const invoice = (req.tenant.invoices || []).find((item) => item.id === req.params.id);
    if (!invoice) {
      return res.status(404).json({ error: 'Invoice not found' });
    }

    invoice.status = status;
    invoice.paidAt = status === 'paid' ? new Date().toISOString() : null;
    persistStore();
    res.json({ invoice });
  });

  app.get('/api/client/tickets', requireAuth, requireTenantAccess, requireFeature('support'), async (req, res) => {
    if (req.user.role === 'client' && isSgpEnabled(req.tenant)) {
      try {
        if (req.tenant.integrations.sgp.status !== 'connected') {
          throw new SgpClientError(503, 'SGP_NOT_CONNECTED', 'A integração SGP está configurada, mas ainda não foi validada pelo administrador.');
        }
        const user = tenantStore.users.find((item) => item.id === req.user.sub && item.tenantId === req.tenant.id);
        return res.json({ tenantId: req.tenant.id, tickets: await getSgpTickets(req.tenant, user) });
      } catch (error) {
        return sendSgpError(res, error, 'ticket lookup');
      }
    }
    res.json(getClientTickets(req.tenant, req.user));
  });

  app.post('/api/client/tickets', requireAuth, requireTenantAccess, requireFeature('support'), async (req, res) => {
    const { title, category = 'internet', priority = 'medium', description = '' } = req.body || {};

    if (!title || !title.trim()) {
      return res.status(400).json({ error: 'Bad Request', message: 'Ticket title is required.' });
    }

    if (req.user.role === 'client' && isSgpEnabled(req.tenant)) {
      try {
        if (req.tenant.integrations.sgp.status !== 'connected') {
          throw new SgpClientError(503, 'SGP_NOT_CONNECTED', 'A integração SGP está configurada, mas ainda não foi validada pelo administrador.');
        }
        const user = tenantStore.users.find((item) => item.id === req.user.sub && item.tenantId === req.tenant.id);
        const ticket = await createSgpTicket(req.tenant, user, { title: title.trim(), description: description.trim(), priority });
        return res.status(201).json({ ticket });
      } catch (error) {
        return sendSgpError(res, error, 'ticket creation');
      }
    }

    const ticket = {
      id: makeId('ticket'),
      tenantId: req.tenant.id,
      title: title.trim(),
      category,
      priority,
      status: 'open',
      description: description.trim(),
      createdBy: req.user.sub,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    if (!Array.isArray(req.tenant.tickets)) {
      req.tenant.tickets = [];
    }

    req.tenant.tickets.unshift(ticket);
    persistStore();
    res.status(201).json({ ticket });
  });
}

module.exports = { registerClientRoutes };
