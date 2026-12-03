import type { FastifyPluginAsync } from 'fastify';
import { createHash, randomBytes } from 'node:crypto';
import {
  authenticateUser,
  createAuthenticatedSession,
  InvalidCredentialsError,
  InvalidRefreshTokenError,
  refreshAuthentication,
  ReusedRefreshTokenError
} from './authService.js';
import { CredentialEncryptionError, decryptCredentials, encryptSgpCentralCredentials } from './erp/credentialEncryption.js';
import sgpProtocol from '../sgpProtocol.cjs';

const emailSchema = {
  type: 'string',
  minLength: 3,
  maxLength: 320,
  format: 'email'
} as const;

const clientLoginBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['cpfcnpj', 'password', 'tenantSlug'],
  properties: {
    cpfcnpj: { type: 'string', minLength: 11, maxLength: 18 },
    password: { type: 'string', minLength: 1, maxLength: 1024 },
    tenantSlug: { type: 'string', minLength: 2, maxLength: 100, pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' }
  }
} as const;

const loginBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['email', 'password'],
  properties: {
    email: emailSchema,
    password: { type: 'string', minLength: 1, maxLength: 1024 },
    tenantSlug: { type: 'string', minLength: 2, maxLength: 100, pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' }
  }
} as const;

const refreshBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['refreshToken'],
  properties: {
    refreshToken: { type: 'string', minLength: 32, maxLength: 128 }
  }
} as const;

const sessionParamsSchema = {
  type: 'object',
  required: ['sessionId'],
  properties: {
    sessionId: { type: 'string', format: 'uuid' }
  }
} as const;

function authError(requestId: string, code: string, message: string) {
  return {
    success: false,
    error: { code, message },
    requestId
  };
}

const authRoutes: FastifyPluginAsync = async (app) => {
  app.post<{ Body: { email: string; password: string; tenantSlug?: string } }>('/login', {
    schema: { body: loginBodySchema },
    config: { rateLimit: { max: 5, timeWindow: 15 * 60 * 1000 } }
  }, async (request, reply) => {
    try {
      const session = await authenticateUser(app, request.body.email, request.body.password, request.body.tenantSlug);
      return reply.send({ success: true, data: session });
    } catch (error) {
      if (error instanceof InvalidCredentialsError) {
        return reply.code(401).send(authError(request.id, 'INVALID_CREDENTIALS', error.message));
      }
      throw error;
    }
  });

  app.post<{ Body: { cpfcnpj: string; password: string; tenantSlug: string } }>('/client-login', {
    schema: { body: clientLoginBodySchema },
    config: { rateLimit: { max: 5, timeWindow: 15 * 60 * 1000 } }
  }, async (request, reply) => {
    const cpfcnpj = request.body.cpfcnpj.replace(/\D/g, '');
    if (!/^\d{11}(\d{3})?$/.test(cpfcnpj)) {
      return reply.code(400).send(authError(request.id, 'INVALID_CPF_CNPJ', 'Informe um CPF ou CNPJ válido.'));
    }

    const tenant = await app.database.findActiveTenantBySlug(request.body.tenantSlug);
    if (!tenant) {
      return reply.code(401).send(authError(request.id, 'INVALID_CREDENTIALS', 'CPF/CNPJ ou senha inválidos.'));
    }

    const integration = await app.database.getTenantErpIntegration(tenant.id, 'sgp');
    if (!integration?.credentialsEncrypted || integration.status !== 'connected') {
      return reply.code(503).send(authError(request.id, 'ERP_NOT_CONNECTED', 'A integração do provedor com o SGP não está conectada.'));
    }

    let providerCredentials;
    try {
      providerCredentials = decryptCredentials(integration.credentialsEncrypted);
    } catch (error) {
      if (!(error instanceof CredentialEncryptionError)) throw error;
      return reply.code(503).send(authError(request.id, error.code, error.message));
    }

    let centralResponse: unknown;
    try {
      centralResponse = await sgpProtocol.requestSgpCentral('/api/central/contratos', {
        cpfcnpj,
        senha: request.body.password
      }, providerCredentials.server);
    } catch (error) {
      if (!(error instanceof sgpProtocol.SgpIntegrationError)) throw error;
      request.log.warn({ code: error.code, tenantId: tenant.id }, 'SGP Central authentication failed');
      if (error.code === 'SGP_CREDENTIALS_REJECTED') {
        return reply.code(401).send(authError(request.id, 'INVALID_CREDENTIALS', 'CPF/CNPJ ou senha inválidos.'));
      }
      return reply.code(error.statusCode).send(authError(request.id, error.code, error.message));
    }

    if (
      !centralResponse
      || typeof centralResponse !== 'object'
      || !('auth' in centralResponse)
      || centralResponse.auth !== true
      || !('contratos' in centralResponse)
      || !Array.isArray(centralResponse.contratos)
    ) {
      return reply.code(401).send(authError(request.id, 'INVALID_CREDENTIALS', 'CPF/CNPJ ou senha inválidos.'));
    }

    const contractIds = [...new Set(centralResponse.contratos
      .map((contract: unknown) => {
        if (!contract || typeof contract !== 'object' || !('contrato' in contract)) return '';
        const id = contract.contrato;
        return typeof id === 'string' || typeof id === 'number' ? String(id).trim() : '';
      })
      .filter((id) => /^[\da-zA-Z_-]{1,100}$/.test(id)))];
    if (!contractIds.length || contractIds.length > 250) {
      return reply.code(502).send(authError(request.id, 'SGP_RESPONSE_INVALID', 'O SGP não retornou contratos válidos para esta conta.'));
    }

    const firstContract = centralResponse.contratos[0];
    const nameValue = firstContract && typeof firstContract === 'object' && 'razaosocial' in firstContract
      ? firstContract.razaosocial
      : null;
    const name = typeof nameValue === 'string' && nameValue.trim()
      ? nameValue.trim().slice(0, 160)
      : 'Cliente SGP';
    const email = `sgp-${createHash('sha256').update(`${tenant.id}:${cpfcnpj}`).digest('hex')}@client.invalid`;

    let centralCredentialsEncrypted;
    try {
      centralCredentialsEncrypted = encryptSgpCentralCredentials({
        cpfcnpj,
        password: request.body.password
      });
    } catch (error) {
      if (!(error instanceof CredentialEncryptionError)) throw error;
      return reply.code(503).send(authError(request.id, error.code, error.message));
    }

    const user = await app.database.upsertSgpClientIdentity({
      tenantId: tenant.id,
      name,
      email,
      passwordHash: randomBytes(32).toString('base64url'),
      contractIds,
      centralCredentialsEncrypted
    });
    if (!user || !user.active || user.role !== 'CLIENT' || user.tenantStatus !== 'ACTIVE') {
      return reply.code(401).send(authError(request.id, 'INVALID_CREDENTIALS', 'CPF/CNPJ ou senha inválidos.'));
    }

    const session = await createAuthenticatedSession(app, user);
    return reply.send({ success: true, data: session });
  });

  app.post<{ Body: { refreshToken: string } }>('/refresh', {
    schema: { body: refreshBodySchema },
    config: { rateLimit: { max: 30, timeWindow: 60 * 1000 } }
  }, async (request, reply) => {
    try {
      const session = await refreshAuthentication(app, request.body.refreshToken);
      return reply.send({ success: true, data: session });
    } catch (error) {
      if (error instanceof ReusedRefreshTokenError) {
        return reply.code(401).send(authError(request.id, 'REFRESH_TOKEN_REUSED', error.message));
      }
      if (error instanceof InvalidRefreshTokenError) {
        return reply.code(401).send(authError(request.id, 'INVALID_REFRESH_TOKEN', error.message));
      }
      throw error;
    }
  });

  app.get('/me', {
    preHandler: async (request, reply) => {
      if (!await app.authenticate(request, reply)) return reply;
    }
  }, async (request) => ({
    success: true,
    data: {
      user: {
        id: request.authSession!.user.id,
        name: request.authSession!.user.name,
        email: request.authSession!.user.email,
        role: request.authSession!.user.role,
        tenantId: request.authSession!.user.tenantId
      },
      sessionId: request.authSession!.id
    }
  }));

  app.post('/logout', {
    preHandler: async (request, reply) => {
      if (!await app.authenticate(request, reply)) return reply;
    }
  }, async (request) => {
    await app.database.revokeSession(request.authSession!.id, request.user.sub);
    return { success: true, data: { loggedOut: true } };
  });

  app.get('/sessions', {
    preHandler: async (request, reply) => {
      if (!await app.authenticate(request, reply)) return reply;
    }
  }, async (request) => {
    const sessions = await app.database.listActiveSessions(request.user.sub);
    return {
      success: true,
      data: {
        sessions: sessions.map((session) => ({
          ...session,
          current: session.id === request.authSession!.id
        }))
      }
    };
  });

  app.delete<{ Params: { sessionId: string } }>('/sessions/:sessionId', {
    schema: { params: sessionParamsSchema },
    preHandler: async (request, reply) => {
      if (!await app.authenticate(request, reply)) return reply;
    }
  }, async (request, reply) => {
    const revoked = await app.database.revokeSession(request.params.sessionId, request.user.sub);
    if (!revoked) {
      return reply.code(404).send(authError(request.id, 'SESSION_NOT_FOUND', 'The session was not found.'));
    }
    return { success: true, data: { sessionId: request.params.sessionId, revoked: true } };
  });

  app.delete('/sessions', {
    preHandler: async (request, reply) => {
      if (!await app.authenticate(request, reply)) return reply;
    }
  }, async (request) => {
    await app.database.revokeAllSessions(request.user.sub);
    return { success: true, data: { loggedOut: true, allSessionsRevoked: true } };
  });
};

export default authRoutes;
