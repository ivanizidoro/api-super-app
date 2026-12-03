const { requestSgpForTenant } = require('./sgpIntegration');

const SGP_ENDPOINTS = {
  client: '/api/ura/consultacliente/',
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
  if (!user?.sgpCustomerId || !user?.sgpContractId) {
    throw new SgpClientError(409, 'SGP_CLIENT_MAPPING_REQUIRED', 'O provedor ainda não vinculou esta conta a um cliente e contrato do SGP.');
  }
  return {
    customerId: String(user.sgpCustomerId),
    contractId: String(user.sgpContractId)
  };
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
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (value && typeof value === 'object') {
    return String(value.nome || value.descricao || value.name || value.descricao_plano || '—');
  }
  return '—';
}

async function getSgpContract(tenant, user) {
  const { contractId } = requireSgpMapping(user);
  const result = await requestSgpForTenant(tenant, SGP_ENDPOINTS.client, { contrato: contractId });
  const contract = (Array.isArray(result.contratos) ? result.contratos : [])
    .find((item) => String(item.contratoId) === contractId);
  if (!contract) {
    throw new SgpClientError(502, 'SGP_CONTRACT_NOT_FOUND', 'O SGP não retornou o contrato vinculado a esta conta.');
  }
  return {
    tenantId: tenant.id,
    status: 'unknown',
    contractStatus: normalizeLabel(contract.contratoStatusDisplay || contract.contratoStatus),
    contractId,
    plan: normalizeLabel(contract.planointernet || contract.servico_plano),
    connectionType: normalizeLabel(contract.servico_tipo_conexao),
    syncAt: new Date().toISOString(),
    signal: '—',
    uploadSpeed: '—',
    downloadSpeed: '—',
    uptime: '—',
    ip: '—'
  };
}

async function getSgpBilling(tenant, user) {
  const { customerId, contractId } = requireSgpMapping(user);
  const result = await requestSgpForTenant(tenant, SGP_ENDPOINTS.invoices, {
    cliente: customerId,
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
      paidAt: normalizeDate(item.data_pagamento)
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
  const { customerId, contractId } = requireSgpMapping(user);
  const result = await requestSgpForTenant(tenant, SGP_ENDPOINTS.tickets, {
    cliente: customerId,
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
  const result = await requestSgpForTenant(tenant, SGP_ENDPOINTS.createTicket, {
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

module.exports = {
  SgpClientError,
  createSgpTicket,
  getSgpBilling,
  getSgpContract,
  getSgpTickets
};
