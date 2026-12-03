import Fastify, { type FastifyInstance } from 'fastify';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import type { ApiDatabase } from './database.js';
import adminRoutes from './adminRoutes.js';
import appConfigRoutes from './appConfigRoutes.js';
import authRoutes from './authRoutes.js';
import chatRoutes from './chatRoutes.js';
import clientDataRoutes from './clientDataRoutes.js';
import integrationRoutes from './erp/integrationRoutes.js';
import notificationRoutes from './notificationRoutes.js';
import maintenanceRoutes from './maintenanceRoutes.js';
import tenantRoutes from './tenantRoutes.js';
import eventsRoutes from './eventsRoutes.js';
import { startPushNotificationWorker } from './pushNotificationWorker.js';
import {
  publishChatConversationStatus as publishChatConversationStatusEvent,
  publishTenantUpdate as publishTenantUpdateEvent,
  type ChatConversationStatus,
  type TenantUpdateResource
} from './realtime.js';
import './types.js';

type AppOptions = {
  database: ApiDatabase;
  jwtSecret: string;
  logger?: boolean;
  startPushWorker?: boolean;
  publishTenantUpdate?: (tenantId: string, resource: TenantUpdateResource) => Promise<void>;
  publishChatConversationStatus?: (tenantId: string, conversationId: string, status: ChatConversationStatus) => Promise<void>;
};

export function buildApp({
  database,
  jwtSecret,
  logger = true,
  startPushWorker = false,
  publishTenantUpdate,
  publishChatConversationStatus
}: AppOptions): FastifyInstance {
  const app = Fastify({ logger });
  app.decorate('database', database);
  app.decorate('publishTenantUpdate', publishTenantUpdate
    ?? ((tenantId, resource) => publishTenantUpdateEvent(app, tenantId, resource)));
  app.decorate('publishChatConversationStatus', publishChatConversationStatus
    ?? ((tenantId, conversationId, status) => publishChatConversationStatusEvent(app, tenantId, conversationId, status)));
  app.decorateRequest('authSession', null);
  app.register(jwt, { secret: jwtSecret });
  app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () => Object.assign(
      new Error('Too many requests. Try again later.'),
      { statusCode: 429, code: 'RATE_LIMITED' }
    )
  });
  app.decorate('authenticate', async (request, reply) => {
    try {
      await request.jwtVerify();
    } catch {
      reply.code(401).send({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'A valid access token is required.' },
        requestId: request.id
      });
      return false;
    }

    const principal = request.user;
    if (
      typeof principal?.sub !== 'string'
      || typeof principal.role !== 'string'
      || !(typeof principal.tenantId === 'string' || principal.tenantId === null)
      || typeof principal.sid !== 'string'
    ) {
      reply.code(401).send({
        success: false,
        error: { code: 'INVALID_TOKEN', message: 'The access token is invalid.' },
        requestId: request.id
      });
      return false;
    }

    const session = await app.database.findActiveSession(principal.sid, principal.sub);
    if (
      !session
      || session.user.id !== principal.sub
      || session.user.role !== principal.role
      || session.user.tenantId !== principal.tenantId
      || session.tenantId !== principal.tenantId
      || !session.user.active
      || (session.user.tenantId !== null && session.user.tenantStatus !== 'ACTIVE')
    ) {
      reply.code(401).send({
        success: false,
        error: { code: 'SESSION_INVALID', message: 'The session is invalid or has expired.' },
        requestId: request.id
      });
      return false;
    }

    request.authSession = session;
    return true;
  });
  app.setErrorHandler((error, request, reply) => {
    request.log.error({ err: error }, 'Request failed');
    const statusCode = error && typeof error === 'object'
      && 'statusCode' in error
      && typeof error.statusCode === 'number'
      ? error.statusCode
      : 500;
    const clientError = statusCode < 500;
    return reply.code(clientError ? statusCode : 500).send({
      success: false,
      error: {
        code: clientError && error && typeof error === 'object'
          && 'code' in error && error.code === 'RATE_LIMITED'
          ? 'RATE_LIMITED'
          : clientError ? 'REQUEST_REJECTED' : 'INTERNAL_SERVER_ERROR',
        message: clientError && error instanceof Error ? error.message : 'An unexpected error occurred.'
      },
      requestId: request.id
    });
  });
  app.get('/health', async () => ({
    success: true,
    data: { status: 'online', timestamp: new Date().toISOString() }
  }));
  app.get('/health/ready', async (request, reply) => {
    try {
      await app.database.checkConnection();
      return { success: true, data: { status: 'ready' } };
    } catch (error) {
      request.log.error({ err: error }, 'Database readiness check failed');
      return reply.code(503).send({
        success: false,
        error: { code: 'DATABASE_UNAVAILABLE', message: 'The service is temporarily unavailable.' },
        requestId: request.id
      });
    }
  });
  app.register(authRoutes, { prefix: '/api/v1/auth' });
  app.register(appConfigRoutes, { prefix: '/api/v1' });
  app.register(integrationRoutes, { prefix: '/api/v1' });
  app.register(clientDataRoutes, { prefix: '/api/v1' });
  app.register(notificationRoutes, { prefix: '/api/v1' });
  app.register(maintenanceRoutes, { prefix: '/api/v1' });
  app.register(chatRoutes, { prefix: '/api/v1' });
  app.register(eventsRoutes, { prefix: '/api/v1' });
  app.register(adminRoutes, { prefix: '/api/v1' });
  app.register(tenantRoutes, { prefix: '/api/v1' });
  let stopPushWorker = async () => {};
  if (startPushWorker) {
    stopPushWorker = startPushNotificationWorker(database, {
      info: (message, context) => app.log.info(context, message),
      warn: (message, context) => app.log.warn(context, message),
      error: (message, context) => app.log.error(context, message)
    });
  }
  app.addHook('onClose', async () => {
    await stopPushWorker();
    await app.database.disconnect();
  });
  return app;
}
