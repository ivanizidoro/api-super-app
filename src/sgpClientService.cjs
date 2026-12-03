function createSgpClientService(requestSgpForTenant, requestSgpCentralForTenant, server, centralCredentials) {

const SGP_ENDPOINTS = {
  client: '/api/ura/consultacliente/',
  radiusLogins: '/ws/radius/radacct/list/all/',
  invoices: '/api/central/titulos/',
  tickets: '/api/central/chamado/list/',
  createTicket: '/api/central/chamado/'
};

class SgpClientError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function requireSgpMapping(user) {
  if (!user?.sgpContractId) {
    throw new SgpClientError(409, 'SGP_CLIENT_MAPPING_REQUIRED', 'O provedor ainda não vinculou esta conta a um contrato do SGP.');
  }
  return {
    customerId: user.sgpCustomerId ? String(user.sgpCustomerId) : null,
    contractId: String(user.sgpContractId)
  };
}

function requireCentralCredentials(user) {
  const credentials = user?.sgpCentralCredentials;
  if (!credentials?.cpfcnpj || !credentials.password) {
    throw new SgpClientError(401, 'SGP_CENTRAL_LOGIN_REQUIRED', 'Entre novamente com suas credenciais da Central do SGP.');
  }
  return credentials;
}

function requestSgpCentral(tenant, path, fields) {
  const credentials = requireCentralCredentials({ sgpCentralCredentials: centralCredentials });
  return requestSgpCentralForTenant(tenant, path, fields, credentials);
}

function normalizeSgpLink(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value, server);
    if (
      url.protocol !== 'https:'
      || (url.hostname !== 'sgp.net.br' && !url.hostname.endsWith('.sgp.net.br'))
    ) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function parseAmount(value) {
  if (value === undefined || value === null || value === '') {
    throw new SgpClientError(502, 'SGP_INVOICE_AMOUNT_INVALID', 'O SGP retornou uma fatura sem valor válido.');
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new SgpClientError(502, 'SGP_INVOICE_AMOUNT_INVALID', 'O SGP retornou uma fatura sem valor numérico válido.');
    }
    return value;
  }
  const text = String(value || '').trim().replace(/[^\d,.-]/g, '');
  const normalized = text.includes(',')
    ? text.replace(/\./g, '').replace(',', '.')
    : text;
  const amount = Number(normalized);
  if (!Number.isFinite(amount)) {
    throw new SgpClientError(502, 'SGP_INVOICE_AMOUNT_INVALID', 'O SGP retornou uma fatura sem valor numérico válido.');
  }
  return amount;
}

function parseOptionalAmount(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value).trim().replace(/[^\d,.-]/g, '');
  const normalized = text.includes(',')
    ? text.replace(/\./g, '').replace(',', '.')
    : text;
  const amount = Number(normalized);
  return Number.isFinite(amount) ? amount : null;
}

function normalizeDate(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const brazilian = value.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}:\d{2}:\d{2}))?/);
  if (brazilian) return `${brazilian[3]}-${brazilian[2]}-${brazilian[1]}T${brazilian[4] || '00:00:00'}`;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function normalizeStatus(statusId, label, dueDate) {
  const normalizedId = Number(statusId);
  const normalizedLabel = String(label || '').toLowerCase();
  if (normalizedId === 2 || normalizedLabel.includes('pago') || normalizedLabel.includes('liquidado')) return 'paid';
  if (normalizedId === 3 || normalizedLabel.includes('cancel')) return 'cancelled';
  return dueDate && dueDate < new Date().toISOString().slice(0, 10) ? 'overdue' : 'pending';
}

function normalizeLabel(value) {
  let label = value;
  if (value && typeof value === 'object') {
    label = value.nome || value.descricao || value.name || value.descricao_plano;
  }
  const normalized = typeof label === 'string' || typeof label === 'number'
    ? String(label).trim()
    : '';
  return !normalized || /^(?:[-–—]|n\/a|na|null|undefined)$/i.test(normalized)
    ? '—'
    : normalized;
}

function firstAvailableLabel(...values) {
  return values.map(normalizeLabel).find((label) => label !== '—') || '—';
}

function normalizeAddressPart(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    value = value.nome || value.name || value.descricao || value.logradouro || value.rua;
  }
  const part = typeof value === 'string' || typeof value === 'number'
    ? String(value).trim()
    : '';
  return !part || /^(?:[-–—]|n\/a|na|null|undefined)$/i.test(part) ? '' : part;
}

function firstAvailableAddressPart(...values) {
  return values.map(normalizeAddressPart).find(Boolean) || '';
}

function formatInstallationAddress(contract, service) {
  const addressSources = [
    service?.endereco,
    service,
    contract,
    contract.servico,
    contract.endereco,
    contract.endereco_servico,
    contract.servico_endereco,
    contract.endereco_instalacao
  ].filter((value) => value && typeof value === 'object' && !Array.isArray(value));
  const part = (...keys) => firstAvailableAddressPart(
    ...addressSources.flatMap((source) => keys.map((key) => source[key]))
  );
  const street = part(
    'servico_rua',
    'rua',
    'logradouro',
    'endereco_logradouro',
    'servico_logradouro',
    'logradouro_servico',
    'endereco',
    'servico_endereco',
    'endereco_instalacao'
  );
  const number = part('servico_numero', 'numero', 'endereco_numero', 'numero_endereco');
  const neighborhood = part('servico_bairro', 'bairro', 'bairro_nome', 'endereco_bairro');
  const city = part(
    'servico_cidade',
    'cidade',
    'endereco_cidade',
    'servico_municipio',
    'municipio',
    'cidade_nome',
    'nome_cidade',
    'localidade'
  );
  if (!street && !neighborhood && !city) return null;
  const streetAddress = [street, number].filter(Boolean).join(', ');
  return [streetAddress, neighborhood, city].filter(Boolean).join(' · ') || null;
}

async function getSgpContract(tenant, user) {
  const { contractId } = requireSgpMapping(user);
  const result = await requestSgpForTenant(tenant, SGP_ENDPOINTS.client, { contrato: contractId });
  const contracts = [
    ...(Array.isArray(result?.contratos) ? result.contratos : []),
    ...(Array.isArray(result?.clientes)
      ? result.clientes.flatMap((client) => Array.isArray(client.contratos) ? client.contratos : [])
      : [])
  ];
  const contract = contracts.find((item) => String(item.contratoId ?? item.contrato) === contractId);
  if (!contract) {
    throw new SgpClientError(502, 'SGP_CONTRACT_NOT_FOUND', 'O SGP não retornou o contrato vinculado a esta conta.');
  }
  const services = Array.isArray(contract.servicos) ? contract.servicos : [];
  const service = services.find((item) => formatInstallationAddress(contract, item)) || services[0];
  return {
    tenantId: tenant.id,
    status: 'unknown',
    contractStatus: normalizeLabel(contract.contratoStatusDisplay || contract.contratoStatus || contract.status),
    contractId,
    plan: firstAvailableLabel(contract.planointernet, contract.servico_plano, service?.plano),
    planPrice: parseOptionalAmount(contract.planointernet_valor),
    installationAddress: formatInstallationAddress(contract, service),
    connectionType: normalizeLabel(contract.servico_tipo_conexao || service?.tipo),
    pppoeLogin: typeof (contract.servico_login || service?.login) === 'string'
      ? contract.servico_login || service.login
      : null,
    syncAt: new Date().toISOString(),
    signal: '—',
    uploadSpeed: '—',
    downloadSpeed: '—',
    uptime: '—',
    ip: '—'
  };
}

async function getSgpPppoeStatus(tenant, username) {
  const login = typeof username === 'string' ? username.trim() : '';
  if (!login) {
    return { status: 'unknown', statusMessage: 'O contrato não possui um login PPPoE cadastrado.', ip: '—' };
  }

  const result = await requestSgpForTenant(tenant, SGP_ENDPOINTS.radiusLogins, {
    username: login,
    offset: '0',
    limit: '10'
  });
  if (!result || !Array.isArray(result.result)) {
    throw new SgpClientError(502, 'SGP_RADIUS_RESPONSE_INVALID', 'O SGP retornou o status PPPoE em um formato inesperado.');
  }

  const session = result.result.find((item) => item
    && typeof item === 'object'
    && typeof item.pppoe_login === 'string'
    && item.pppoe_login.toLowerCase() === login.toLowerCase());
  if (!session) {
    return { status: 'unknown', statusMessage: 'O SGP não encontrou uma sessão para o login PPPoE deste contrato.', ip: '—' };
  }
  if (typeof session.online !== 'boolean') {
    throw new SgpClientError(502, 'SGP_RADIUS_STATUS_INVALID', 'O SGP não retornou um estado online/offline válido para a sessão PPPoE.');
  }

  return {
    status: session.online ? 'online' : 'offline',
    statusMessage: null,
    ip: typeof session.ip === 'string' && session.ip.trim() ? session.ip : '—'
  };
}

async function getSgpBilling(tenant, user) {
  const { contractId } = requireSgpMapping(user);
  const result = await requestSgpCentral(tenant, SGP_ENDPOINTS.invoices, {
    contrato: contractId,
    offset: '0',
    limit: '250'
  });
  if (!result || !Array.isArray(result.faturas)) {
    throw new SgpClientError(502, 'SGP_BILLING_RESPONSE_INVALID', 'A resposta de faturas do SGP está em formato inesperado.');
  }

  const invoices = result.faturas.map((item) => {
    const dueDate = normalizeDate(item.vencimento_atualizado || item.vencimento);
    if (!item.id || !dueDate) {
      throw new SgpClientError(502, 'SGP_BILLING_ITEM_INVALID', 'O SGP retornou uma fatura sem identificador ou vencimento válido.');
    }
    return {
      id: String(item.id),
      description: item.numero_documento ? `Fatura ${item.numero_documento}` : 'Fatura SGP',
      dueDate: dueDate.slice(0, 10),
      status: normalizeStatus(item.statusid, item.status, dueDate.slice(0, 10)),
      amount: parseAmount(item.valorcorrigido ?? item.valor),
      paidAt: normalizeDate(item.data_pagamento),
      link: normalizeSgpLink(item.link),
      linhaDigitavel: typeof item.linhadigitavel === 'string' ? item.linhadigitavel : '',
      pixCode: typeof item.codigopix === 'string' ? item.codigopix : ''
    };
  });

  const outstanding = invoices.filter((invoice) => ['pending', 'overdue'].includes(invoice.status));
  const nextInvoice = outstanding.slice().sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  return {
    tenantId: tenant.id,
    accountStatus: invoices.some((invoice) => invoice.status === 'overdue') ? 'overdue' : 'regular',
    currentBalance: Number(outstanding.reduce((total, invoice) => total + invoice.amount, 0).toFixed(2)),
    nextDue: nextInvoice?.dueDate || null,
    paymentMethod: 'SGP',
    pixKey: '',
    invoices: invoices.sort((a, b) => b.dueDate.localeCompare(a.dueDate))
  };
}

function normalizeSgpTicket(ticket) {
  const createdAt = normalizeDate(ticket.oc_data_cadastro || ticket.os_data_cadastro);
  if (!ticket.os_id && !ticket.oc_protocolo) {
    throw new SgpClientError(502, 'SGP_TICKET_ITEM_INVALID', 'O SGP retornou um chamado sem identificador.');
  }
  if (!createdAt) {
    throw new SgpClientError(502, 'SGP_TICKET_ITEM_INVALID', 'O SGP retornou um chamado sem data de abertura válida.');
  }
  return {
    id: String(ticket.os_id || ticket.oc_protocolo),
    title: ticket.oc_tipo_descricao || `Chamado ${ticket.oc_protocolo || ticket.os_id}`,
    category: ticket.oc_tipo_descricao || 'suporte',
    priority: 'medium',
    status: ticket.os_status_descricao || ticket.oc_status_descricao || 'open',
    description: ticket.os_conteudo || ticket.oc_conteudo || '',
    updatedAt: createdAt,
    comments: []
  };
}

async function getSgpTickets(tenant, user) {
  const { contractId } = requireSgpMapping(user);
  const result = await requestSgpCentral(tenant, SGP_ENDPOINTS.tickets, {
    contrato: contractId
  });
  if (!Array.isArray(result)) {
    throw new SgpClientError(502, 'SGP_TICKET_RESPONSE_INVALID', 'A resposta de chamados do SGP está em formato inesperado.');
  }
  return result.map(normalizeSgpTicket).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

async function createSgpTicket(tenant, user, { title, description, priority }) {
  const { contractId } = requireSgpMapping(user);
  const priorityMap = { low: '1', medium: '2', high: '3' };
  const result = await requestSgpCentral(tenant, SGP_ENDPOINTS.createTicket, {
    contrato: contractId,
    conteudo: `${title}\n\n${description}`.trim(),
    os_prioridade: priorityMap[priority] || '2'
  });
  const ticket = Array.isArray(result) ? result[0] : result;
  if (!ticket || (!ticket.os_id && !ticket.os_protocolo && !ticket.protocolo)) {
    throw new SgpClientError(502, 'SGP_TICKET_CREATE_RESPONSE_INVALID', 'O SGP não confirmou a criação do chamado.');
  }
  return {
    id: String(ticket.os_id || ticket.os_protocolo || ticket.protocolo),
    title,
    category: 'internet',
    priority,
    status: 'open',
    description,
    updatedAt: new Date().toISOString(),
    comments: []
  };
}

  return {
    SgpClientError,
    createSgpTicket,
    getSgpBilling,
    getSgpContract,
    getSgpPppoeStatus,
    getSgpTickets
  };
}

module.exports = { createSgpClientService };
