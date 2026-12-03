const state = {
  token: '',
  tenantId: 'tenant-1',
  userRole: '',
  activeSection: 'dashboard'
};

const navButtons = document.querySelectorAll('.nav-btn');
const loginForm = document.getElementById('login-form');
const dashboardSummary = document.getElementById('dashboard-summary');
const tenantList = document.getElementById('tenant-list');
const featureFlagList = document.getElementById('feature-flag-list');
const bannerList = document.getElementById('banner-list');
const maintenanceList = document.getElementById('maintenance-list');
const notificationList = document.getElementById('notification-list');
const userList = document.getElementById('user-list');
const appConfigForm = document.getElementById('app-config-form');
const bannerForm = document.getElementById('banner-form');
const maintenanceForm = document.getElementById('maintenance-form');
const notificationForm = document.getElementById('notification-form');
const userForm = document.getElementById('user-form');
const chatBox = document.getElementById('chat-box');
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-message');
const clientOverview = document.getElementById('client-overview');
const clientStatus = document.getElementById('client-status');
const clientBilling = document.getElementById('client-billing');
const billingInvoiceForm = document.getElementById('billing-invoice-form');
const clientTickets = document.getElementById('client-tickets');
const ticketSummary = document.getElementById('ticket-summary');
const ticketAdminList = document.getElementById('ticket-admin-list');
const ticketSearch = document.getElementById('ticket-search');
const ticketStatusFilter = document.getElementById('ticket-status-filter');
const ticketForm = document.getElementById('ticket-form');

function setActiveSection(section) {
  state.activeSection = section;
  const panels = document.querySelectorAll('.panel');
  panels.forEach(function(panel) {
    const isTarget = panel.id === section + '-section';
    const isLogin = panel.id === 'login-section';
    panel.classList.toggle('hidden', !isTarget && !isLogin);
  });

  navButtons.forEach(function(button) {
    button.classList.toggle('active', button.dataset.section === section);
  });
}

function authHeaders() {
  return {
    Authorization: 'Bearer ' + state.token,
    'x-tenant-id': state.tenantId
  };
}

async function apiRequest(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
      ...(options.headers || {})
    }
  });

  const body = await response.json().catch(function() {
    return {};
  });
  if (!response.ok) {
    throw new Error(body.message || body.error || 'Request failed');
  }

  return body;
}

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function(character) {
    return {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[character];
  });
}

function renderStats(stats) {
  const items = [
    ['Usuários ativos', stats.activeUsers],
    ['Hoje', stats.activeToday],
    ['Android', stats.androidUsers],
    ['iOS', stats.iosUsers],
    ['Versão', stats.currentVersion],
    ['Notificações', stats.notificationsSent],
    ['Chats em espera', stats.chatsWaiting],
    ['Chats em atendimento', stats.chatsInProgress],
    ['ERP', stats.erpStatus],
    ['API', stats.apiStatus]
  ];

  dashboardSummary.innerHTML = items
    .map(function(item) {
      const label = item[0];
      const value = item[1];
      return `
        <div class="stat-card">
          <h3>${label}</h3>
          <strong>${value}</strong>
        </div>
      `;
    })
    .join('');
}

function renderTenants(tenants) {
  tenantList.innerHTML = tenants
    .map(function(tenant) {
      return `
        <div class="feature-card">
          <div>
            <strong>${tenant.name}</strong><br />
            <small>${tenant.slug}</small>
          </div>
          <span class="badge ${(tenant.status === 'active' ? 'enabled' : 'disabled')}">${tenant.status}</span>
        </div>
      `;
    })
    .join('');
}

function renderFlags(flags) {
  featureFlagList.innerHTML = flags
    .map(function(flag) {
      return `
        <div class="feature-card">
          <div>
            <strong>${flag.name}</strong><br />
            <small>${flag.key}</small>
          </div>
          <div style="display:flex; gap:8px; align-items:center;">
            <span class="badge ${(flag.status === 'enabled' ? 'enabled' : 'disabled')}">${flag.status}</span>
            <button class="toggle-flag" data-key="${flag.key}" data-status="${flag.status}">
              ${(flag.status === 'enabled' ? 'Desabilitar' : 'Habilitar')}
            </button>
          </div>
        </div>
      `;
    })
    .join('');

  featureFlagList.querySelectorAll('.toggle-flag').forEach(function(button) {
    button.addEventListener('click', async function() {
      const key = button.dataset.key;
      try {
        await apiRequest('/api/feature-flags/' + key + '/toggle', { method: 'POST' });
        await loadFeatureFlags();
      } catch (error) {
        alert(error.message);
      }
    });
  });
}

function renderBanners(banners) {
  bannerList.innerHTML = banners.length
    ? banners
        .map(function(banner) {
          return `
            <div class="banner-card">
              <h3>${banner.title}</h3>
              <p>${banner.description}</p>
              <span class="badge ${(banner.status === 'active' ? 'enabled' : 'disabled')}">${banner.status}</span>
            </div>
          `;
        })
        .join('')
    : '<div class="banner-card"><p>Nenhum banner configurado.</p></div>';
}

function renderMaintenance(items) {
  maintenanceList.innerHTML = items.length
    ? items
        .map(function(item) {
          return `
            <div class="banner-card">
              <h3>${item.title}</h3>
              <p>${item.description}</p>
              <span class="badge ${(item.status === 'scheduled' || item.status === 'published' ? 'enabled' : 'disabled')}">${item.status}</span>
            </div>
          `;
        })
        .join('')
    : '<div class="banner-card"><p>Nenhuma manutenção agendada.</p></div>';
}

function renderNotifications(items) {
  notificationList.innerHTML = items.length
    ? items
        .map(function(item) {
          return `
            <div class="banner-card">
              <h3>${item.title}</h3>
              <p>${item.message}</p>
              <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:8px;">
                <span class="badge ${(item.status === 'active' ? 'enabled' : 'disabled')}">${item.status}</span>
                <small>${item.type}</small>
              </div>
            </div>
          `;
        })
        .join('')
    : '<div class="banner-card"><p>Nenhuma notificação cadastrada.</p></div>';
}

function renderUsers(users) {
  const customerSelect = billingInvoiceForm.querySelector('[name="customerId"]');
  const clients = users.filter(function(user) {
    return user.role === 'client';
  });
  customerSelect.innerHTML = clients
    .map(function(user) {
      return '<option value="' + escapeHtml(user.id) + '">' + escapeHtml(user.name) + ' (' + escapeHtml(user.email) + ')</option>';
    })
    .join('');

  userList.innerHTML = users.length
    ? users
        .map(function(user) {
          return `
            <div class="banner-card">
              <h3>${user.name}</h3>
              <p>${user.email}</p>
              <span class="badge ${(user.active ? 'enabled' : 'disabled')}">${user.role}</span>
            </div>
          `;
        })
        .join('')
    : '<div class="banner-card"><p>Nenhum usuário cadastrado.</p></div>';
}

function populateAppConfig(config) {
  if (!config || !config.app) return;
  const form = appConfigForm;
  form.querySelector('[name="appName"]').value = config.app.name || '';
  form.querySelector('[name="providerName"]').value = config.tenant && config.tenant.name ? config.tenant.name : '';
  form.querySelector('[name="supportEmail"]').value = config.app.supportEmail || '';
  form.querySelector('[name="privacyUrl"]').value = config.app.privacyUrl || '';
  form.querySelector('[name="termsUrl"]').value = config.app.termsUrl || '';
  form.querySelector('[name="primaryColor"]').value = config.branding && config.branding.primaryColor ? config.branding.primaryColor : '#0066FF';
}

function renderClientOverview(overview) {
  const rows = [
    ['Cliente', overview.customer && overview.customer.plan ? overview.customer.plan : 'Plano'],
    ['Status', overview.customer && overview.customer.status ? overview.customer.status : 'Ativo'],
    ['Contrato', overview.customer && overview.customer.contract ? overview.customer.contract : 'Residencial'],
    ['Conexão', overview.connection && overview.connection.status ? overview.connection.status : 'online'],
    ['Velocidade', (overview.connection && overview.connection.download ? overview.connection.download : '0 Mbps') + ' / ' + (overview.connection && overview.connection.upload ? overview.connection.upload : '0 Mbps')],
    ['Próxima fatura', overview.billing && overview.billing.nextDue ? overview.billing.nextDue : '-'],
    ['Suporte', overview.support && overview.support.openTickets ? overview.support.openTickets : 0]
  ];

  clientOverview.innerHTML = rows
    .map(function(row) {
      return '<div class="mini-stat"><strong>' + row[0] + '</strong><span>' + row[1] + '</span></div>';
    })
    .join('');
}

function renderClientStatus(status) {
  clientStatus.innerHTML = `
    <div class="mini-stat"><strong>Conexão</strong><span>${status.status}</span></div>
    <div class="mini-stat"><strong>Plano</strong><span>${status.plan}</span></div>
    <div class="mini-stat"><strong>Download</strong><span>${status.downloadSpeed}</span></div>
    <div class="mini-stat"><strong>Upload</strong><span>${status.uploadSpeed}</span></div>
    <div class="mini-stat"><strong>IP</strong><span>${status.ip}</span></div>
    <div class="mini-stat"><strong>Uptime</strong><span>${status.uptime}</span></div>
  `;
}

function renderClientBilling(billing) {
  const canManageBilling = ['super_admin', 'provider_admin', 'attendant'].includes(state.userRole);
  billingInvoiceForm.classList.toggle('hidden', !canManageBilling);
  const invoiceHtml = (billing.invoices || [])
    .map(function(invoice) {
      const statusLabel = invoice.status === 'paid'
        ? 'Paga'
        : invoice.status === 'overdue'
          ? 'Vencida'
          : 'Pendente';
      const statusAction = canManageBilling && invoice.status !== 'paid'
        ? '<button class="invoice-status-button" data-id="' + escapeHtml(invoice.id) + '" data-status="paid">Registrar baixa (demo)</button>'
        : canManageBilling && invoice.status === 'paid'
          ? '<button class="invoice-status-button" data-id="' + escapeHtml(invoice.id) + '" data-status="pending">Reabrir</button>'
          : '';
      return `
        <div class="list-row">
          <div>
            <strong>${escapeHtml(invoice.description || invoice.id)}</strong>
            <small>${escapeHtml(invoice.dueDate)} · ${escapeHtml(invoice.id)}</small>
          </div>
          <div class="row-meta">
            <span class="badge ${(invoice.status === 'paid' ? 'enabled' : 'disabled')}">${statusLabel}</span>
            <strong>R$ ${Number(invoice.amount).toFixed(2)}</strong>
            ${statusAction}
          </div>
        </div>
      `;
    })
    .join('');

  clientBilling.innerHTML = `
    <div class="mini-stat"><strong>Saldo atual</strong><span>R$ ${Number(billing.currentBalance || 0).toFixed(2)}</span></div>
    <div class="mini-stat"><strong>Próximo vencimento</strong><span>${escapeHtml(billing.nextDue || '-')}</span></div>
    <div class="mini-stat"><strong>Situação</strong><span>${billing.accountStatus === 'overdue' ? 'Com fatura vencida' : 'Em dia'}</span></div>
    <div class="mini-stat"><strong>Pagamento</strong><span>${billing.paymentMethod || '-'}</span></div>
    <div class="mini-stat"><strong>PIX</strong><span>${billing.pixKey || '-'}</span></div>
    <div class="invoice-list">${invoiceHtml || '<div class="mini-stat">Nenhuma fatura cadastrada.</div>'}</div>
  `;

  clientBilling.querySelectorAll('.invoice-status-button').forEach(function(button) {
    button.addEventListener('click', async function() {
      try {
        await apiRequest('/api/invoices/' + encodeURIComponent(button.dataset.id) + '/status', {
          method: 'PATCH',
          body: JSON.stringify({ status: button.dataset.status })
        });
        await loadClientPortal();
      } catch (error) {
        alert(error.message);
      }
    });
  });
}

function renderTicketSummary(summary) {
  const total = summary && summary.total ? summary.total : 0;
  const resolvedRate = summary && typeof summary.resolvedRate !== 'undefined' ? summary.resolvedRate : 0;
  const stats = [
    ['Total', total],
    ['Abertos', summary && summary.open ? summary.open : 0],
    ['Em andamento', summary && summary.inProgress ? summary.inProgress : 0],
    ['Resolvidos', summary && summary.resolved ? summary.resolved : 0],
    ['Fechados', summary && summary.closed ? summary.closed : 0],
    ['Tempo de resposta', summary && summary.firstResponseHours ? summary.firstResponseHours + 'h' : '0h'],
    ['SLA em risco', summary && summary.slaRisk ? summary.slaRisk : 0],
    ['Taxa de resolução', resolvedRate + '%']
  ];

  ticketSummary.innerHTML = stats
    .map(function(item) {
      return '<div class="mini-stat"><strong>' + item[0] + '</strong><span>' + item[1] + '</span></div>';
    })
    .join('');
}

function getTicketStatusLabel(status) {
  return status === 'open'
    ? 'Aberto'
    : status === 'in_progress'
      ? 'Em andamento'
      : status === 'resolved'
        ? 'Resolvido'
        : status === 'closed'
          ? 'Fechado'
          : status;
}

function filterTickets(tickets) {
  const query = (ticketSearch && ticketSearch.value ? ticketSearch.value.trim().toLowerCase() : '');
  const status = (ticketStatusFilter && ticketStatusFilter.value) || 'all';

  return (tickets || []).filter(function(ticket) {
    const matchesQuery = !query || [ticket.title, ticket.category, ticket.id].join(' ').toLowerCase().includes(query);
    const matchesStatus = status === 'all' || ticket.status === status;
    return matchesQuery && matchesStatus;
  });
}

function renderClientTickets(ticketData) {
  const tickets = Array.isArray(ticketData && ticketData.tickets) ? filterTickets(ticketData.tickets) : [];
  clientTickets.innerHTML = tickets.length
    ? tickets
        .map(function(ticket) {
          const statusLabel = getTicketStatusLabel(ticket.status);
          const comments = Array.isArray(ticket.comments) ? ticket.comments : [];
          return `
            <div class="list-row">
              <div>
                <strong>${ticket.title}</strong>
                <small>${ticket.id} • ${ticket.category || 'internet'}</small>
              </div>
              <div class="row-meta">
                <span class="badge ${(ticket.status === 'open' || ticket.status === 'in_progress' ? 'enabled' : 'disabled')}">${statusLabel}</span>
                <small>${new Date(ticket.updatedAt || ticket.createdAt).toLocaleDateString('pt-BR')}</small>
              </div>
            </div>
            ${(comments.length ? '<div class="ticket-detail">' + comments.map(function(comment) { return '<div class="mini-stat"><small>' + new Date(comment.createdAt).toLocaleString('pt-BR') + '</small><div>' + comment.text + '</div></div>'; }).join('') + '</div>' : '')}
          `;
        })
        .join('')
    : '<div class="banner-card"><p>Nenhum ticket encontrado.</p></div>';

  if (Array.isArray(ticketData && ticketData.tickets)) {
    const filteredAdminTickets = filterTickets(ticketData.tickets);
    ticketAdminList.innerHTML = filteredAdminTickets.length
      ? filteredAdminTickets
          .map(function(ticket) {
            const statusLabel = getTicketStatusLabel(ticket.status);
            const comments = Array.isArray(ticket.comments) ? ticket.comments : [];
            return `
              <div class="banner-card">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:12px;">
                  <div>
                    <h3>${ticket.title}</h3>
                    <small>${ticket.id} • ${ticket.category || 'internet'} • ${ticket.priority || 'medium'}</small>
                  </div>
                  <span class="badge ${(ticket.status === 'open' || ticket.status === 'in_progress' ? 'enabled' : 'disabled')}">${statusLabel}</span>
                </div>
                <p>${ticket.description || 'Sem descrição.'}</p>
                <div class="ticket-detail">
                  ${(comments.length ? comments.map(function(comment) { return '<div class="mini-stat"><small>' + new Date(comment.createdAt).toLocaleString('pt-BR') + '</small><div>' + comment.text + '</div></div>'; }).join('') : '<div class="mini-stat"><small>Nenhum comentário ainda.</small></div>')}
                </div>
                <div style="display:flex; gap:8px; margin-top:10px; flex-wrap:wrap;">
                  <button class="toggle-ticket-status" data-id="${ticket.id}" data-status="open">Aberto</button>
                  <button class="toggle-ticket-status" data-id="${ticket.id}" data-status="in_progress">Em andamento</button>
                  <button class="toggle-ticket-status" data-id="${ticket.id}" data-status="resolved">Resolvido</button>
                  <button class="toggle-ticket-status" data-id="${ticket.id}" data-status="closed">Fechado</button>
                </div>
                <div style="margin-top:12px; display:flex; gap:10px; align-items:flex-end;">
                  <textarea data-comment-id="${ticket.id}" rows="2" placeholder="Adicionar comentário..."></textarea>
                  <button class="send-ticket-comment" data-id="${ticket.id}">Enviar</button>
                </div>
              </div>
            `;
          })
          .join('')
      : '<div class="banner-card"><p>Nenhum ticket para gestão.</p></div>';

    ticketAdminList.querySelectorAll('.toggle-ticket-status').forEach(function(button) {
      button.addEventListener('click', async function() {
        const id = button.dataset.id;
        const status = button.dataset.status;
        try {
          await apiRequest('/api/tickets/' + id + '/status', {
            method: 'PATCH',
            body: JSON.stringify({ status })
          });
          await loadClientPortal();
        } catch (error) {
          alert(error.message);
        }
      });
    });

    ticketAdminList.querySelectorAll('.send-ticket-comment').forEach(function(button) {
      button.addEventListener('click', async function() {
        const id = button.dataset.id;
        const textarea = ticketAdminList.querySelector('[data-comment-id="' + id + '"]');
        const text = textarea ? textarea.value.trim() : '';
        if (!text) {
          alert('Digite um comentário antes de enviar.');
          return;
        }

        try {
          await apiRequest('/api/tickets/' + id + '/comments', {
            method: 'POST',
            body: JSON.stringify({ text })
          });
          textarea.value = '';
          await loadClientPortal();
        } catch (error) {
          alert(error.message);
        }
      });
    });
  }
}

function appendChatMessage(message) {
  const sender = message.from === 'client-app' ? 'Cliente' : 'Atendente';
  const node = document.createElement('div');
  node.className = 'chat-message';
  node.innerHTML = '<small>' + sender + ' • ' + new Date(message.createdAt).toLocaleTimeString() + '</small><div>' + message.text + '</div>';
  chatBox.appendChild(node);
  chatBox.scrollTop = chatBox.scrollHeight;
}

async function loadDashboard() {
  const dashboard = await apiRequest('/api/dashboard');
  renderStats(dashboard.stats);
}

async function loadTenants() {
  const data = await apiRequest('/api/tenants');
  renderTenants(data.tenants);
}

async function loadFeatureFlags() {
  const data = await apiRequest('/api/feature-flags');
  renderFlags(data.featureFlags);
}

async function loadBanners() {
  const data = await apiRequest('/api/banners');
  renderBanners(data.banners);
}

async function loadMaintenance() {
  const data = await apiRequest('/api/maintenance');
  renderMaintenance(data.maintenance);
}

async function loadNotifications() {
  const data = await apiRequest('/api/notifications');
  renderNotifications(data.notifications || []);
}

async function loadUsers() {
  const data = await apiRequest('/api/users');
  renderUsers(data.users);
}

async function loadAppConfig() {
  const data = await apiRequest('/api/app-config');
  populateAppConfig(data);
}

async function loadChatHistory() {
  const data = await apiRequest('/api/chat/history');
  chatBox.innerHTML = '';
  data.messages.forEach(function(message) {
    appendChatMessage(message);
  });
}

async function loadClientPortal() {
  const [overview, status, billing, tickets] = await Promise.all([
    apiRequest('/api/client/overview'),
    apiRequest('/api/client/status'),
    apiRequest('/api/client/billing'),
    apiRequest('/api/client/tickets')
  ]);

  renderClientOverview(overview.overview);
  renderClientStatus(status.status);
  renderClientBilling(billing.billing);
  renderClientTickets(tickets);
}

async function loadTicketSummary() {
  const data = await apiRequest('/api/tickets/summary');
  renderTicketSummary(data.summary || {});
}

async function loadTenantTickets() {
  const [ticketsData, summaryData] = await Promise.all([
    apiRequest('/api/tickets'),
    apiRequest('/api/tickets/summary')
  ]);

  renderClientTickets({ tickets: ticketsData.tickets || [] });
  renderTicketSummary(summaryData.summary || {});
}

async function hydrate() {
  try {
    await loadDashboard();
    await loadTenants();
    await loadAppConfig();
    await loadFeatureFlags();
    await loadBanners();
    await loadMaintenance();
    await loadNotifications();
    await loadUsers();
    await loadChatHistory();
    await loadClientPortal();
    await loadTenantTickets();
  } catch (error) {
    console.error(error);
    alert(error.message);
  }
}

loginForm.addEventListener('submit', async function(event) {
  event.preventDefault();
  const formData = new FormData(loginForm);
  const payload = {
    email: formData.get('email'),
    password: formData.get('password')
  };
  state.tenantId = formData.get('tenantId') || state.tenantId;

  try {
    const result = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(async function(response) {
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || body.error || 'Login failed');
      return body;
    });

    state.token = result.token;
    state.userRole = result.user.role;
    document.getElementById('login-section').classList.add('hidden');
    setActiveSection('dashboard');
    await hydrate();

    const socket = io();
    socket.emit('joinTenant', state.tenantId);
    socket.on('chat:message', function(message) {
      if (message.tenantId === state.tenantId) {
        appendChatMessage(message);
      }
    });
  } catch (error) {
    alert(error.message);
  }
});

appConfigForm.addEventListener('submit', async function(event) {
  event.preventDefault();
  const formData = new FormData(appConfigForm);
  const payload = {
    tenantName: formData.get('providerName') || '',
    branding: {
      primaryColor: formData.get('primaryColor') || '#0066FF'
    },
    app: {
      name: formData.get('appName') || '',
      supportEmail: formData.get('supportEmail') || '',
      privacyUrl: formData.get('privacyUrl') || '',
      termsUrl: formData.get('termsUrl') || ''
    }
  };

  try {
    await apiRequest('/api/app-config', {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    alert('Configuração salva com sucesso.');
    await hydrate();
  } catch (error) {
    alert(error.message);
  }
});

bannerForm.addEventListener('submit', async function(event) {
  event.preventDefault();
  const formData = new FormData(bannerForm);
  const payload = {
    title: formData.get('title'),
    description: formData.get('description') || '',
    image: formData.get('image') || '',
    buttonText: formData.get('buttonText') || 'Saiba mais',
    action: formData.get('action') || '/plans',
    order: Number(formData.get('order') || 0),
    status: formData.get('status') || 'active'
  };

  try {
    await apiRequest('/api/banners', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    bannerForm.reset();
    await loadBanners();
  } catch (error) {
    alert(error.message);
  }
});

maintenanceForm.addEventListener('submit', async function(event) {
  event.preventDefault();
  const formData = new FormData(maintenanceForm);
  const payload = {
    title: formData.get('title'),
    description: formData.get('description') || '',
    startAt: new Date(formData.get('startAt')).toISOString(),
    endAt: new Date(formData.get('endAt')).toISOString(),
    status: formData.get('status') || 'scheduled'
  };

  try {
    await apiRequest('/api/maintenance', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    maintenanceForm.reset();
    await loadMaintenance();
  } catch (error) {
    alert(error.message);
  }
});

notificationForm.addEventListener('submit', async function(event) {
  event.preventDefault();
  const formData = new FormData(notificationForm);
  const payload = {
    title: formData.get('title'),
    message: formData.get('message') || '',
    type: formData.get('type') || 'information',
    status: formData.get('status') || 'active',
    expiresAt: formData.get('expiresAt') ? new Date(formData.get('expiresAt')).toISOString() : undefined
  };

  try {
    await apiRequest('/api/notifications', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    notificationForm.reset();
    await loadNotifications();
  } catch (error) {
    alert(error.message);
  }
});

userForm.addEventListener('submit', async function(event) {
  event.preventDefault();
  const formData = new FormData(userForm);
  const payload = {
    name: formData.get('name'),
    email: formData.get('email'),
    password: formData.get('password'),
    role: formData.get('role') || 'client'
  };

  try {
    await apiRequest('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    userForm.reset();
    await loadUsers();
  } catch (error) {
    alert(error.message);
  }
});

chatForm.addEventListener('submit', async function(event) {
  event.preventDefault();
  const message = chatInput.value.trim();
  if (!message) return;

  try {
    await apiRequest('/api/chat/messages', {
      method: 'POST',
      body: JSON.stringify({ text: message, to: 'support' })
    });
    chatInput.value = '';
  } catch (error) {
    alert(error.message);
  }
});

ticketForm.addEventListener('submit', async function(event) {
  event.preventDefault();
  const formData = new FormData(ticketForm);
  const payload = {
    title: formData.get('title'),
    category: formData.get('category') || 'internet',
    priority: formData.get('priority') || 'medium',
    description: formData.get('description') || ''
  };

  try {
    await apiRequest('/api/client/tickets', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    ticketForm.reset();
    await loadClientPortal();
    await loadTenantTickets();
  } catch (error) {
    alert(error.message);
  }
});

billingInvoiceForm.addEventListener('submit', async function(event) {
  event.preventDefault();
  const formData = new FormData(billingInvoiceForm);
  const payload = {
    customerId: formData.get('customerId'),
    dueDate: formData.get('dueDate'),
    amount: Number(formData.get('amount')),
    description: formData.get('description')
  };

  try {
    await apiRequest('/api/invoices', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    billingInvoiceForm.reset();
    await loadClientPortal();
    alert('Fatura de demonstração criada. Nenhuma cobrança real foi processada.');
  } catch (error) {
    alert(error.message);
  }
});

ticketSearch.addEventListener('input', function() {
  void loadTenantTickets();
});

ticketStatusFilter.addEventListener('change', function() {
  void loadTenantTickets();
});

navButtons.forEach(function(button) {
  button.addEventListener('click', function() {
    setActiveSection(button.dataset.section);
  });
});

setActiveSection('dashboard');
