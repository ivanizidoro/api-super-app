import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import {
  CredentialEncryptionError,
  decryptCredentials,
  decryptSgpCentralCredentials
} from './erp/credentialEncryption.js';
import { getErpAdapter } from './erp/gateway.js';
import { ErpAdapterError, type ErpCustomerService } from './erp/types.js';
import { UserRole } from '../../generated/prisma/client.js';
import type { ClientErpContract } from './database.js';
import './types.js';

type ClientQuery = { contractId?: string };
type ClientRequest = FastifyRequest<{ Querystring: ClientQuery }>;

type ClientContext = {
  tenantId: string;
  clientId: string;
  client: {
    erpCustomerId: string | null;
    erpContractId: string | null;
  };
  contractId: string;
  contracts: ClientErpContract[];
  tenantName: string;
  appName: string;
  features: Record<string, boolean>;
  service: ErpCustomerService;
};

function errorResponse(requestId: string, code: string, message: string) {
  return { success: false, error: { code, message }, requestId };
}

async function getClientContext(
  request: ClientRequest,
  reply: FastifyReply,
  requiredFeature?: string
): Promise<ClientContext | null> {
  if (!await request.server.authenticate(request, reply)) return null;
  if (request.user.role !== UserRole.CLIENT || !request.user.tenantId) {
    reply.code(403).send(errorResponse(request.id, 'CLIENT_ACCESS_REQUIRED', 'This endpoint is available to client accounts only.'));
    return null;
  }

  const tenantId = request.user.tenantId;
  const client = await request.server.database.findTenantClient(tenantId, request.user.sub);
  if (!client) {
    reply.code(404).send(errorResponse(request.id, 'CLIENT_NOT_FOUND', 'The client account was not found.'));
    return null;
  }
  if (!client.erpContractId) {
    reply.code(409).send(errorResponse(request.id, 'ERP_CLIENT_MAPPING_REQUIRED', 'The provider has not linked this account to an ERP contract.'));
    return null;
  }
  const contracts = await request.server.database.listTenantClientContracts(tenantId, client.id);
  const contractId = request.query.contractId || client.erpContractId;
  if (!contracts?.some((contract) => contract.contractId === contractId)) {
    reply.code(404).send(errorResponse(request.id, 'ERP_CONTRACT_NOT_FOUND', 'This contract is not linked to the client account.'));
    return null;
  }

  const configuration = await request.server.database.getTenantAppConfiguration(tenantId);
  if (!configuration) {
    reply.code(404).send(errorResponse(request.id, 'TENANT_NOT_FOUND', 'The tenant configuration was not found.'));
    return null;
  }
  if (requiredFeature && configuration.features[requiredFeature] !== true) {
    reply.code(403).send(errorResponse(request.id, 'FEATURE_DISABLED', 'This feature is not enabled for this provider.'));
    return null;
  }

  const integration = await request.server.database.getTenantErpIntegration(tenantId, 'sgp');
  if (!integration?.credentialsEncrypted || integration.status !== 'connected') {
    reply.code(503).send(errorResponse(request.id, 'ERP_NOT_CONNECTED', 'The provider ERP integration is not connected.'));
    return null;
  }

  let credentials;
  try {
    credentials = decryptCredentials(integration.credentialsEncrypted);
  } catch (error) {
    if (!(error instanceof CredentialEncryptionError)) throw error;
    const statusCode = error.code === 'ERP_ENCRYPTION_KEY_INVALID' ? 503 : 500;
    reply.code(statusCode).send(errorResponse(request.id, error.code, error.message));
    return null;
  }

  let centralCredentials = null;
  const encryptedCentralCredentials = await request.server.database.getClientSgpCentralCredentials(tenantId, client.id);
  if (encryptedCentralCredentials) {
    try {
      centralCredentials = decryptSgpCentralCredentials(encryptedCentralCredentials);
    } catch (error) {
      if (!(error instanceof CredentialEncryptionError)) throw error;
      const statusCode = error.code === 'ERP_ENCRYPTION_KEY_INVALID' ? 503 : 500;
      reply.code(statusCode).send(errorResponse(request.id, error.code, error.message));
      return null;
    }
  }

  return {
    tenantId,
    clientId: client.id,
    client,
    contractId,
    contracts,
    tenantName: configuration.branding.name,
    appName: configuration.app.name,
    features: configuration.features,
    service: getErpAdapter('sgp').createCustomerService(credentials, centralCredentials)
  };
}

async function recordAccess(
  request: ClientRequest,
  context: ClientContext,
  operation: string
) {
  await request.server.database.recordClientDataAccess({
    tenantId: context.tenantId,
    clientId: context.clientId,
    requestId: request.id,
    operation
  });
}

function sendErpError(
  request: ClientRequest,
  reply: FastifyReply,
  service: ErpCustomerService,
  error: unknown
) {
  if (error instanceof service.SgpClientError) {
    request.log.warn({ code: error.code, tenantId: request.user.tenantId }, 'SGP client-data request failed');
    return reply.code(error.status).send(errorResponse(request.id, error.code, error.message));
  }
  if (error instanceof ErpAdapterError) {
    request.log.warn({ code: error.code, tenantId: request.user.tenantId }, 'ERP client-data request failed');
    return reply.code(error.statusCode).send(errorResponse(request.id, error.code, error.message));
  }
  throw error;
}

const ticketBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'description', 'priority'],
  properties: {
    title: { type: 'string', minLength: 3, maxLength: 160 },
    description: { type: 'string', minLength: 3, maxLength: 4000 },
    category: { type: 'string', maxLength: 80 },
    priority: { type: 'string', enum: ['low', 'medium', 'high'] }
  }
} as const;

const clientQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    contractId: { type: 'string', minLength: 1, maxLength: 100 }
  }
} as const;

const clientDataRoutes: FastifyPluginAsync = async (app) => {
  app.get<{ Querystring: ClientQuery }>('/client/contracts', {
    schema: { querystring: clientQuerySchema }
  }, async (request, reply) => {
    const context = await getClientContext(request, reply);
    if (!context) return reply;
    await recordAccess(request, context, 'contracts');
    return {
      success: true,
      data: {
        contracts: context.contracts,
        defaultContractId: context.client.erpContractId
      }
    };
  });

  app.get<{ Querystring: ClientQuery }>('/client/connection', {
    schema: { querystring: clientQuerySchema }
  }, async (request, reply) => {
    const context = await getClientContext(request, reply, 'connection');
    if (!context) return reply;
    await recordAccess(request, context, 'connection');
    try {
      const { tenantId: _tenantId, pppoeLogin, ...contract } = await context.service.getSgpContract(
        { id: context.tenantId },
        { sgpCustomerId: context.client.erpCustomerId, sgpContractId: context.contractId }
      );
      let pppoeStatus;
      if (/telefon|voip|voz|sip/i.test(contract.connectionType)) {
        pppoeStatus = {
          status: 'unknown',
          statusMessage: 'O status online/offline por PPPoE não se aplica a serviços de telefonia.',
          ip: '—'
        };
      } else {
        try {
          pppoeStatus = await context.service.getSgpPppoeStatus({ id: context.tenantId }, pppoeLogin);
        } catch (error) {
          if (!(error instanceof context.service.SgpClientError) && !(error instanceof ErpAdapterError)) throw error;
          request.log.warn({ code: error.code, tenantId: context.tenantId }, 'SGP PPPoE status request failed');
          pppoeStatus = {
            status: 'unknown',
            statusMessage: 'Não foi possível consultar o status online/offline da sessão PPPoE no SGP.',
            ip: '—'
          };
        }
      }
      return { success: true, data: { status: { ...contract, ...pppoeStatus } } };
    } catch (error) {
      return sendErpError(request, reply, context.service, error);
    }
  });

  app.get<{ Querystring: ClientQuery }>('/client/plan', {
    schema: { querystring: clientQuerySchema }
  }, async (request, reply) => {
    const context = await getClientContext(request, reply, 'plans');
    if (!context) return reply;
    await recordAccess(request, context, 'plan');
    try {
      const contract = await context.service.getSgpContract(
        { id: context.tenantId },
        { sgpCustomerId: context.client.erpCustomerId, sgpContractId: context.contractId }
      );
      return {
        success: true,
        data: {
          plan: {
            name: contract.plan,
            contractStatus: contract.contractStatus,
            connectionType: contract.connectionType
          }
        }
      };
    } catch (error) {
      return sendErpError(request, reply, context.service, error);
    }
  });

  app.get<{ Querystring: ClientQuery }>('/client/billing', {
    schema: { querystring: clientQuerySchema }
  }, async (request, reply) => {
    const context = await getClientContext(request, reply, 'billing');
    if (!context) return reply;
    await recordAccess(request, context, 'billing');
    try {
      const { tenantId: _tenantId, ...billing } = await context.service.getSgpBilling(
        { id: context.tenantId },
        { sgpCustomerId: context.client.erpCustomerId, sgpContractId: context.contractId }
      );
      return { success: true, data: { billing } };
    } catch (error) {
      return sendErpError(request, reply, context.service, error);
    }
  });

  app.get<{ Querystring: ClientQuery }>('/client/tickets', {
    schema: { querystring: clientQuerySchema }
  }, async (request, reply) => {
    const context = await getClientContext(request, reply, 'tickets');
    if (!context) return reply;
    await recordAccess(request, context, 'tickets');
    try {
      const tickets = await context.service.getSgpTickets(
        { id: context.tenantId },
        { sgpCustomerId: context.client.erpCustomerId, sgpContractId: context.contractId }
      );
      return { success: true, data: { tickets } };
    } catch (error) {
      return sendErpError(request, reply, context.service, error);
    }
  });

  app.post<{
    Querystring: ClientQuery;
    Body: { title: string; description: string; category?: string; priority: string };
  }>('/client/tickets', {
    schema: { querystring: clientQuerySchema, body: ticketBodySchema },
    config: { rateLimit: { max: 5, timeWindow: 60 * 1000 } }
  }, async (request, reply) => {
    const context = await getClientContext(request, reply, 'tickets');
    if (!context) return reply;
    const title = request.body.title.trim();
    const description = request.body.description.trim();
    if (title.length < 3 || description.length < 3) {
      return reply.code(400).send(errorResponse(request.id, 'INVALID_TICKET', 'A title and description are required.'));
    }
    await recordAccess(request, context, 'create_ticket');
    try {
      const ticket = await context.service.createSgpTicket(
        { id: context.tenantId },
        { sgpCustomerId: context.client.erpCustomerId, sgpContractId: context.contractId },
        { title, description, priority: request.body.priority }
      );
      return reply.code(201).send({ success: true, data: { ticket } });
    } catch (error) {
      return sendErpError(request, reply, context.service, error);
    }
  });

  app.get<{ Querystring: ClientQuery }>('/client/overview', {
    schema: { querystring: clientQuerySchema }
  }, async (request, reply) => {
    const context = await getClientContext(request, reply);
    if (!context) return reply;
    await recordAccess(request, context, 'overview');
    const user = { sgpCustomerId: context.client.erpCustomerId, sgpContractId: context.contractId };
    try {
      const [contract, billing, tickets] = await Promise.all([
        context.features.connection || context.features.plans
          ? context.service.getSgpContract({ id: context.tenantId }, user)
          : Promise.resolve(null),
        context.features.billing
          ? context.service.getSgpBilling({ id: context.tenantId }, user)
          : Promise.resolve(null),
        context.features.tickets
          ? context.service.getSgpTickets({ id: context.tenantId }, user)
          : Promise.resolve([])
      ]);
      const contractVisible = context.features.connection || context.features.plans;
      return {
        success: true,
        data: {
          overview: {
            tenantName: context.tenantName,
            appName: context.appName,
            customer: {
              plan: context.features.plans ? contract?.plan || '—' : '—',
              status: context.features.connection ? contract?.contractStatus || '—' : '—',
              contract: contractVisible ? context.contractId : '—',
              installationAddress: context.features.plans ? contract?.installationAddress || null : null
            },
            connection: {
              status: context.features.connection ? contract?.status || 'unknown' : 'unknown',
              download: context.features.connection ? contract?.downloadSpeed || '—' : '—',
              upload: context.features.connection ? contract?.uploadSpeed || '—' : '—',
              uptime: context.features.connection ? contract?.uptime || '—' : '—',
              signal: context.features.connection ? contract?.signal || '—' : '—'
            },
            support: { openTickets: tickets.filter((ticket) => !['closed', 'resolved'].includes(ticket.status.toLowerCase())).length }
          }
        }
      };
    } catch (error) {
      return sendErpError(request, reply, context.service, error);
    }
  });
};

export default clientDataRoutes;
