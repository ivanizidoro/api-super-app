import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { UserRole } from '../../generated/prisma/client.js';
import { CredentialEncryptionError, decryptCredentials } from './erp/credentialEncryption.js';
import { getErpAdapter } from './erp/gateway.js';
import { ErpAdapterError } from './erp/types.js';
import type { MaintenanceScheduleRecord } from './database.js';
import './types.js';

const pageQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
    offset: { type: 'integer', minimum: 0, maximum: 100000, default: 0 }
  }
} as const;

const maintenanceParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['tenantId', 'scheduleId'],
  properties: {
    tenantId: { type: 'string', format: 'uuid' },
    scheduleId: { type: 'string', format: 'uuid' }
  }
} as const;

const clientContractQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    contractId: { type: 'string', minLength: 1, maxLength: 100 }
  }
} as const;

const scheduleSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'description', 'startsAt', 'endsAt', 'status', 'affectedAreas', 'affectedPlans', 'affectedCustomers'],
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 160 },
    description: { type: 'string', maxLength: 2000 },
    startsAt: { type: 'string', format: 'date-time' },
    endsAt: { type: 'string', format: 'date-time' },
    status: { type: 'string', enum: ['scheduled', 'active', 'completed', 'cancelled'] },
    affectedAreas: {
      type: 'array',
      maxItems: 100,
      items: { type: 'string', minLength: 1, maxLength: 120 }
    },
    affectedPlans: {
      type: 'array',
      maxItems: 100,
      items: { type: 'string', minLength: 1, maxLength: 120 }
    },
    affectedCustomers: {
      type: 'array',
      maxItems: 500,
      items: { type: 'string', minLength: 1, maxLength: 100 }
    }
  }
} as const;

function errorResponse(requestId: string, code: string, message: string) {
  return { success: false, error: { code, message }, requestId };
}

async function authenticateTenantAdmin(
  request: FastifyRequest<{ Params: { tenantId: string } }>,
  reply: FastifyReply
) {
  if (!await request.server.authenticate(request, reply)) return false;
  if (request.user.role !== UserRole.TENANT_ADMIN || request.user.tenantId !== request.params.tenantId) {
    reply.code(403).send(errorResponse(request.id, 'TENANT_ACCESS_DENIED', 'Only this tenant administrator can manage maintenance schedules.'));
    return false;
  }
  const config = await request.server.database.getTenantAppConfiguration(request.params.tenantId);
  if (!config) {
    reply.code(404).send(errorResponse(request.id, 'TENANT_NOT_FOUND', 'The requested tenant was not found.'));
    return false;
  }
  if (!config.features.maintenance) {
    reply.code(403).send(errorResponse(request.id, 'FEATURE_DISABLED', 'Maintenance notices are not enabled for this provider.'));
    return false;
  }
  return true;
}

function parseDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error('Maintenance schedule dates must be valid ISO date-time values.');
  return date;
}

function normalizeSchedule(body: {
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  status: MaintenanceScheduleRecord['status'];
  affectedAreas: string[];
  affectedPlans: string[];
  affectedCustomers: string[];
}) {
  return {
    title: body.title.trim(),
    description: body.description.trim(),
    startsAt: parseDate(body.startsAt),
    endsAt: parseDate(body.endsAt),
    status: body.status,
    affectedAreas: [...new Set(body.affectedAreas.map((value) => value.trim()).filter(Boolean))],
    affectedPlans: [...new Set(body.affectedPlans.map((value) => value.trim()).filter(Boolean))],
    affectedCustomers: [...new Set(body.affectedCustomers.map((value) => value.trim()).filter(Boolean))]
  };
}

function serializeSchedule(schedule: MaintenanceScheduleRecord) {
  const now = Date.now();
  const status = schedule.status === 'cancelled' || schedule.status === 'completed'
    ? schedule.status
    : now < schedule.startsAt.getTime()
      ? 'scheduled'
      : now <= schedule.endsAt.getTime() ? 'active' : 'completed';
  return {
    ...schedule,
    status,
    startsAt: schedule.startsAt.toISOString(),
    endsAt: schedule.endsAt.toISOString(),
    createdAt: schedule.createdAt.toISOString(),
    updatedAt: schedule.updatedAt.toISOString()
  };
}

const maintenanceRoutes: FastifyPluginAsync = async (app) => {
  app.get<{ Params: { tenantId: string }; Querystring: { limit?: number; offset?: number } }>(
    '/tenants/:tenantId/maintenance',
    {
      schema: {
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['tenantId'],
          properties: { tenantId: { type: 'string', format: 'uuid' } }
        },
        querystring: pageQuerySchema
      },
      preHandler: async (request, reply) => {
        if (!await authenticateTenantAdmin(request, reply)) return reply;
      }
    },
    async (request) => {
      const limit = request.query.limit ?? 50;
      const offset = request.query.offset ?? 0;
      const result = await app.database.listTenantMaintenance(request.params.tenantId, { limit, offset });
      return {
        success: true,
        data: { ...result, items: result.items.map(serializeSchedule), limit, offset }
      };
    }
  );

  app.post<{
    Params: { tenantId: string };
    Body: {
      title: string;
      description: string;
      startsAt: string;
      endsAt: string;
      status: MaintenanceScheduleRecord['status'];
      affectedAreas: string[];
      affectedPlans: string[];
      affectedCustomers: string[];
    };
  }>('/tenants/:tenantId/maintenance', {
    schema: {
      params: {
        type: 'object',
        additionalProperties: false,
        required: ['tenantId'],
        properties: { tenantId: { type: 'string', format: 'uuid' } }
      },
      body: scheduleSchema
    },
    config: { rateLimit: { max: 20, timeWindow: 60 * 1000 } },
    preHandler: async (request, reply) => {
      if (!await authenticateTenantAdmin(request, reply)) return reply;
    }
  }, async (request, reply) => {
    const schedule = normalizeSchedule(request.body);
    if (schedule.title.length < 1 || schedule.endsAt <= schedule.startsAt) {
      return reply.code(400).send(errorResponse(request.id, 'INVALID_MAINTENANCE_SCHEDULE', 'Provide a title and an end date later than the start date.'));
    }
    const created = await app.database.createTenantMaintenance({
      tenantId: request.params.tenantId,
      actorId: request.user.sub,
      schedule
    });
    if (!created) {
      return reply.code(404).send(errorResponse(request.id, 'TENANT_NOT_FOUND', 'The requested tenant was not found.'));
    }
    await app.publishTenantUpdate(request.params.tenantId, 'client-data');
    return reply.code(201).send({ success: true, data: { maintenance: serializeSchedule(created) } });
  });

  app.put<{
    Params: { tenantId: string; scheduleId: string };
    Body: {
      title: string;
      description: string;
      startsAt: string;
      endsAt: string;
      status: MaintenanceScheduleRecord['status'];
      affectedAreas: string[];
      affectedPlans: string[];
      affectedCustomers: string[];
    };
  }>('/tenants/:tenantId/maintenance/:scheduleId', {
    schema: { params: maintenanceParamsSchema, body: scheduleSchema },
    preHandler: async (request, reply) => {
      if (!await authenticateTenantAdmin(request, reply)) return reply;
    }
  }, async (request, reply) => {
    const schedule = normalizeSchedule(request.body);
    if (schedule.title.length < 1 || schedule.endsAt <= schedule.startsAt) {
      return reply.code(400).send(errorResponse(request.id, 'INVALID_MAINTENANCE_SCHEDULE', 'Provide a title and an end date later than the start date.'));
    }
    const updated = await app.database.updateTenantMaintenance({
      tenantId: request.params.tenantId,
      scheduleId: request.params.scheduleId,
      actorId: request.user.sub,
      schedule
    });
    if (!updated) {
      return reply.code(404).send(errorResponse(request.id, 'MAINTENANCE_NOT_FOUND', 'The schedule was not found in this tenant.'));
    }
    await app.publishTenantUpdate(request.params.tenantId, 'client-data');
    return { success: true, data: { maintenance: serializeSchedule(updated) } };
  });

  app.delete<{ Params: { tenantId: string; scheduleId: string } }>(
    '/tenants/:tenantId/maintenance/:scheduleId',
    {
      schema: { params: maintenanceParamsSchema },
      preHandler: async (request, reply) => {
        if (!await authenticateTenantAdmin(request, reply)) return reply;
      }
    },
    async (request, reply) => {
      const deleted = await app.database.deleteTenantMaintenance({
        tenantId: request.params.tenantId,
        scheduleId: request.params.scheduleId,
        actorId: request.user.sub
      });
      if (!deleted) {
        return reply.code(404).send(errorResponse(request.id, 'MAINTENANCE_NOT_FOUND', 'The schedule was not found in this tenant.'));
      }
      await app.publishTenantUpdate(request.params.tenantId, 'client-data');
      return { success: true, data: { scheduleId: request.params.scheduleId, deleted: true } };
    }
  );

  app.get<{ Querystring: { contractId?: string } }>('/client/maintenance', {
    schema: { querystring: clientContractQuerySchema }
  }, async (request, reply) => {
    if (!await app.authenticate(request, reply)) return reply;
    if (request.user.role !== UserRole.CLIENT || !request.user.tenantId) {
      return reply.code(403).send(errorResponse(request.id, 'CLIENT_ACCESS_REQUIRED', 'This endpoint is available to client accounts only.'));
    }
    const config = await app.database.getTenantAppConfiguration(request.user.tenantId);
    if (!config) {
      return reply.code(404).send(errorResponse(request.id, 'TENANT_NOT_FOUND', 'The tenant configuration was not found.'));
    }
    if (!config.features.maintenance) {
      return reply.code(403).send(errorResponse(request.id, 'FEATURE_DISABLED', 'Maintenance notices are not enabled for this provider.'));
    }
    const client = await app.database.findTenantClient(request.user.tenantId, request.user.sub);
    if (!client) {
      return reply.code(404).send(errorResponse(request.id, 'CLIENT_NOT_FOUND', 'The client account was not found.'));
    }
    const contracts = await app.database.listTenantClientContracts(request.user.tenantId, client.id);
    const contractId = request.query.contractId || client.erpContractId;
    if (!contracts?.some((contract) => contract.contractId === contractId)) {
      return reply.code(404).send(errorResponse(request.id, 'ERP_CONTRACT_NOT_FOUND', 'This contract is not linked to the client account.'));
    }
    await app.database.recordClientDataAccess({
      tenantId: request.user.tenantId,
      clientId: client.id,
      requestId: request.id,
      operation: 'maintenance'
    });
    const schedules = await app.database.listClientMaintenance(
      request.user.tenantId,
      client.id,
      client.erpCustomerId
    );
    const planSchedules = schedules.filter((schedule) => schedule.affectedPlans.length > 0);
    if (planSchedules.length) {
      if (!client.erpCustomerId || !client.erpContractId) {
        return reply.code(409).send(errorResponse(request.id, 'ERP_CLIENT_MAPPING_REQUIRED', 'The client must be linked to an ERP customer and contract to match plan-targeted maintenance.'));
      }
      const integration = await app.database.getTenantErpIntegration(request.user.tenantId, 'sgp');
      if (!integration?.credentialsEncrypted || integration.status !== 'connected') {
        return reply.code(503).send(errorResponse(request.id, 'ERP_NOT_CONNECTED', 'The provider ERP integration is required to match plan-targeted maintenance.'));
      }
      let credentials;
      try {
        credentials = decryptCredentials(integration.credentialsEncrypted);
      } catch (error) {
        if (!(error instanceof CredentialEncryptionError)) throw error;
        const statusCode = error.code === 'ERP_ENCRYPTION_KEY_INVALID' ? 503 : 500;
        return reply.code(statusCode).send(errorResponse(request.id, error.code, error.message));
      }
      const service = getErpAdapter('sgp').createCustomerService(credentials);
      let contract;
      try {
        contract = await service.getSgpContract(
          { id: request.user.tenantId },
          { sgpCustomerId: client.erpCustomerId, sgpContractId: contractId }
        );
      } catch (error) {
        if (error instanceof service.SgpClientError) {
          request.log.warn({ code: error.code, tenantId: request.user.tenantId }, 'SGP maintenance plan lookup failed');
          return reply.code(error.status).send(errorResponse(request.id, error.code, error.message));
        }
        if (error instanceof ErpAdapterError) {
          request.log.warn({ code: error.code, tenantId: request.user.tenantId }, 'ERP maintenance plan lookup failed');
          return reply.code(error.statusCode).send(errorResponse(request.id, error.code, error.message));
        }
        throw error;
      }
      const currentPlan = contract.plan.trim().toLocaleLowerCase('pt-BR');
      return {
        success: true,
        data: {
          maintenance: schedules
            .filter((schedule) => !schedule.affectedPlans.length
              || schedule.affectedPlans.some((plan) => plan.trim().toLocaleLowerCase('pt-BR') === currentPlan))
            .map(serializeSchedule)
        }
      };
    }
    return { success: true, data: { maintenance: schedules.map(serializeSchedule) } };
  });
};

export default maintenanceRoutes;
