import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { CredentialEncryptionError, decryptCredentials, encryptCredentials } from './credentialEncryption.js';
import { getErpAdapter } from './gateway.js';
import sgpProtocol from '../../sgpProtocol.cjs';
import { ErpAdapterError } from './types.js';
import './types.js';

const paramsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['tenantId', 'provider'],
  properties: {
    tenantId: { type: 'string', format: 'uuid' },
    provider: { type: 'string', enum: ['sgp'] }
  }
} as const;

const credentialsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['server', 'app', 'token'],
  properties: {
    server: { type: 'string', minLength: 1, maxLength: 2048 },
    app: { type: 'string', minLength: 1, maxLength: 100 },
    token: { type: 'string', minLength: 1, maxLength: 4096 }
  }
} as const;

function errorResponse(requestId: string, code: string, message: string) {
  return { success: false, error: { code, message }, requestId };
}

function integrationSummary(integration: {
  provider: string;
  credentialsEncrypted: unknown;
  settings: unknown;
  status: string;
  lastCheckedAt: Date | null;
} | null) {
  const settings = integration?.settings && typeof integration.settings === 'object'
    ? integration.settings as Record<string, unknown>
    : {};
  return {
    provider: integration?.provider || 'sgp',
    configured: integration?.credentialsEncrypted !== null && integration?.credentialsEncrypted !== undefined,
    server: typeof settings.server === 'string' ? settings.server : 'https://api.sgp.net.br',
    status: integration?.status || 'not_configured',
    lastCheckedAt: integration?.lastCheckedAt?.toISOString() || null
  };
}

async function authenticateTenantAdmin(
  request: FastifyRequest<{ Params: { tenantId: string; provider: string } }>,
  reply: FastifyReply
) {
  if (!await request.server.authenticate(request, reply)) return false;
  if (request.user.role !== 'TENANT_ADMIN' || request.user.tenantId !== request.params.tenantId) {
    reply.code(403).send(errorResponse(request.id, 'TENANT_ACCESS_DENIED', 'Only this tenant administrator can manage ERP integrations.'));
    return false;
  }
  return true;
}

const integrationRoutes: FastifyPluginAsync = async (app) => {
  app.get<{ Params: { tenantId: string; provider: string } }>('/tenants/:tenantId/integrations/:provider', {
    schema: { params: paramsSchema },
    preHandler: async (request, reply) => {
      if (!await authenticateTenantAdmin(request, reply)) return reply;
    }
  }, async (request) => {
    const integration = await app.database.getTenantErpIntegration(request.params.tenantId, request.params.provider);
    return { success: true, data: { integration: integrationSummary(integration) } };
  });

  app.put<{
    Params: { tenantId: string; provider: string };
    Body: { credentials: { server: string; app: string; token: string } };
  }>('/tenants/:tenantId/integrations/:provider', {
    schema: {
      params: paramsSchema,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['credentials'],
        properties: { credentials: credentialsSchema }
      }
    },
    config: { rateLimit: { max: 20, timeWindow: 60 * 1000 } },
    preHandler: async (request, reply) => {
      if (!await authenticateTenantAdmin(request, reply)) return reply;
    }
  }, async (request, reply) => {
    let server: string;
    try {
      server = sgpProtocol.normalizeSgpServerUrl(request.body.credentials.server);
    } catch (error) {
      if (!(error instanceof sgpProtocol.SgpIntegrationError)) throw error;
      return reply.code(400).send(errorResponse(request.id, error.code, error.message));
    }

    const credentials = {
      server,
      app: request.body.credentials.app.trim(),
      token: request.body.credentials.token.trim()
    };
    if (!credentials.app || !credentials.token) {
      return reply.code(400).send(errorResponse(request.id, 'ERP_CREDENTIALS_REQUIRED', 'The SGP application identifier and token are required.'));
    }

    let encryptedCredentials;
    try {
      encryptedCredentials = encryptCredentials(credentials);
    } catch (error) {
      if (!(error instanceof CredentialEncryptionError)) throw error;
      return reply.code(503).send(errorResponse(request.id, error.code, error.message));
    }

    const integration = await app.database.saveTenantErpIntegration({
      tenantId: request.params.tenantId,
      actorId: request.user.sub,
      provider: request.params.provider,
      credentialsEncrypted: encryptedCredentials,
      settings: { server }
    });
    if (!integration) {
      return reply.code(404).send(errorResponse(request.id, 'TENANT_NOT_FOUND', 'The requested tenant was not found.'));
    }
    return { success: true, data: { integration: integrationSummary(integration) } };
  });

  app.post<{ Params: { tenantId: string; provider: string } }>('/tenants/:tenantId/integrations/:provider/test', {
    schema: { params: paramsSchema },
    config: { rateLimit: { max: 10, timeWindow: 60 * 1000 } },
    preHandler: async (request, reply) => {
      if (!await authenticateTenantAdmin(request, reply)) return reply;
    }
  }, async (request, reply) => {
    const integration = await app.database.getTenantErpIntegration(request.params.tenantId, request.params.provider);
    if (!integration || !integration.credentialsEncrypted) {
      return reply.code(409).send(errorResponse(request.id, 'ERP_NOT_CONFIGURED', 'Configure SGP credentials before testing the connection.'));
    }

    let credentials;
    try {
      credentials = decryptCredentials(integration.credentialsEncrypted);
    } catch (error) {
      if (!(error instanceof CredentialEncryptionError)) throw error;
      const status = error.code === 'ERP_ENCRYPTION_KEY_INVALID' ? 503 : 500;
      return reply.code(status).send(errorResponse(request.id, error.code, error.message));
    }

    const adapter = getErpAdapter(request.params.provider);
    try {
      await adapter.testConnection(credentials);
    } catch (error) {
      const adapterError = error instanceof ErpAdapterError
        ? error
        : new ErpAdapterError('ERP_CONNECTION_FAILED', 'The ERP connection test failed.');
      request.log.warn({ tenantId: request.params.tenantId, provider: request.params.provider, code: adapterError.code }, 'ERP connection test failed');
      const updated = await app.database.recordTenantErpIntegrationTest({
        tenantId: request.params.tenantId,
        actorId: request.user.sub,
        provider: request.params.provider,
        connected: false,
        errorCode: adapterError.code
      });
      if (!updated) {
        return reply.code(404).send(errorResponse(request.id, 'ERP_NOT_CONFIGURED', 'The ERP integration no longer exists.'));
      }
      return reply.code(adapterError.statusCode).send(errorResponse(request.id, adapterError.code, adapterError.message));
    }

    const updated = await app.database.recordTenantErpIntegrationTest({
      tenantId: request.params.tenantId,
      actorId: request.user.sub,
      provider: request.params.provider,
      connected: true
    });
    if (!updated) {
      return reply.code(404).send(errorResponse(request.id, 'ERP_NOT_CONFIGURED', 'The ERP integration no longer exists.'));
    }
    return { success: true, data: { integration: integrationSummary(updated) } };
  });
};

export default integrationRoutes;
