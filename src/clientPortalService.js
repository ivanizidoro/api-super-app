function getClientOverview(tenant, user) {
  const tickets = Array.isArray(tenant.tickets) ? tenant.tickets : [];
  const openTickets = tickets.filter((ticket) => ticket.status === 'open' || ticket.status === 'in_progress').length;
  const billing = getClientBilling(tenant, user);
  const lastUpdated = tickets.reduce((latest, ticket) => {
    const current = new Date(ticket.updatedAt || ticket.createdAt || Date.now()).getTime();
    return current > latest ? current : latest;
  }, 0);

  return {
    tenantName: tenant.name,
    appName: tenant.app?.name || tenant.name,
    customer: {
      plan: 'Fibra 500 Mbps',
      status: 'Ativa',
      contract: 'Plano Residencial Premium'
    },
    connection: {
      status: 'online',
      signal: '-31 dBm',
      upload: '120 Mbps',
      download: '520 Mbps',
      uptime: '99.97%'
    },
    billing: {
      nextDue: billing.nextDue,
      currentBalance: billing.currentBalance,
      paymentMethod: billing.paymentMethod,
      lastInvoice: billing.invoices.find((invoice) => invoice.status === 'paid')?.dueDate || null
    },
    support: {
      openTickets,
      lastUpdated: lastUpdated ? new Date(lastUpdated).toISOString() : '2026-10-07T09:15:00.000Z'
    },
    maintenance: {
      scheduled: tenant.maintenance?.length || 0,
      active: (tenant.maintenance || []).filter((item) => item.status === 'scheduled').length
    }
  };
}

function getClientStatus(tenant) {
  return {
    tenantId: tenant.id,
    appName: tenant.app?.name || tenant.name,
    status: 'online',
    plan: 'Fibra 500 Mbps',
    syncAt: new Date().toISOString(),
    signal: '-31 dBm',
    uploadSpeed: '120 Mbps',
    downloadSpeed: '520 Mbps',
    uptime: '99.97%',
    ip: '187.18.12.87'
  };
}

function getClientBilling(tenant, user) {
  const allInvoices = Array.isArray(tenant.invoices) ? tenant.invoices : [];
  const canViewAll = user && ['super_admin', 'provider_admin', 'attendant'].includes(user.role);
  const invoices = allInvoices
    .filter((invoice) => canViewAll || invoice.customerId === user?.sub)
    .map((invoice) => {
      const isPastDue = invoice.status === 'pending' && invoice.dueDate < new Date().toISOString().slice(0, 10);
      return {
        ...invoice,
        status: isPastDue ? 'overdue' : invoice.status || 'pending',
        amount: Number(invoice.amount || 0)
      };
    })
    .sort((a, b) => new Date(b.dueDate) - new Date(a.dueDate));

  const outstandingInvoices = invoices.filter((invoice) => invoice.status === 'pending' || invoice.status === 'overdue');
  const currentBalance = outstandingInvoices.reduce((sum, invoice) => sum + invoice.amount, 0);
  const nextDueInvoice = invoices
    .filter((invoice) => invoice.status === 'pending' || invoice.status === 'overdue')
    .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate))[0];

  return {
    tenantId: tenant.id,
    accountStatus: invoices.some((invoice) => invoice.status === 'overdue') ? 'overdue' : 'regular',
    currentBalance: Number(currentBalance.toFixed(2)),
    nextDue: nextDueInvoice ? nextDueInvoice.dueDate : null,
    paymentMethod: 'PIX',
    pixKey: 'netvip@pix.com.br',
    invoices: invoices.map((invoice) => ({
      id: invoice.id,
      description: invoice.description || '',
      dueDate: invoice.dueDate,
      status: invoice.status,
      amount: invoice.amount,
      paidAt: invoice.paidAt || null
    }))
  };
}

function normalizeTicket(ticket) {
  return {
    id: ticket.id,
    tenantId: ticket.tenantId || null,
    title: ticket.title,
    category: ticket.category || 'internet',
    priority: ticket.priority || 'medium',
    status: ticket.status || 'open',
    description: ticket.description || '',
    createdBy: ticket.createdBy || null,
    createdAt: ticket.createdAt || new Date().toISOString(),
    updatedAt: ticket.updatedAt || ticket.createdAt || new Date().toISOString(),
    comments: Array.isArray(ticket.comments) ? ticket.comments : []
  };
}

function getClientTickets(tenant, user) {
  const tickets = Array.isArray(tenant.tickets) ? tenant.tickets : [];
  const clientTickets = user?.role === 'client'
    ? tickets.filter((ticket) => ticket.createdBy === user.sub)
    : tickets;

  return {
    tenantId: tenant.id,
    tickets: clientTickets
      .map(normalizeTicket)
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
  };
}

module.exports = {
  getClientOverview,
  getClientStatus,
  getClientBilling,
  getClientTickets
};
