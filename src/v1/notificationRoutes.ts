import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { UserRole } from '../../generated/prisma/client.js';
import type { NotificationRecord } from './database.js';
import './types.js';

const pageQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
    offset: { type: 'integer', minimum: 0, maximum: 100000, default: 0 }
  }
} as const;

const tenantParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['tenantId'],
  properties: { tenantId: { type: 'string', format: 'uuid' } }
} as const;

const notificationParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['tenantId', 'notificationId'],
  properties: {
    tenantId: { type: 'string', format: 'uuid' },
    notificationId: { type: 'string', format: 'uuid' }
  }
} as const;

const notificationTypeSchema = { type: 'string', enum: ['information', 'warning', 'alert'] } as const;
const notificationStatusSchema = { type: 'string', enum: ['draft', 'active', 'inactive'] } as const;

const createNotificationSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'message', 'type'],
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 160 },
    message: { type: 'string', minLength: 1, maxLength: 2000 },
    type: notificationTypeSchema,
    status: notificationStatusSchema,
    startsAt: { type: 'string', format: 'date-time' },
    expiresAt: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
    targetUserId: { anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }] }
  }
} as const;

const updateNotificationSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['status'],
  properties: { status: notificationStatusSchema }
} as const;

const pushTokenSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['token', 'platform'],
  properties: {
    token: { type: 'string', minLength: 20, maxLength: 255 },
    platform: { type: 'string', enum: ['ios', 'android'] }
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
    reply.code(403).send(errorResponse(request.id, 'TENANT_ACCESS_DENIED', 'Only this tenant administrator can manage notifications.'));
    return false;
  }
  const config = await request.server.database.getTenantAppConfiguration(request.params.tenantId);
  if (!config) {
    reply.code(404).send(errorResponse(request.id, 'TENANT_NOT_FOUND', 'The requested tenant was not found.'));
    return false;
  }
  if (!config.features.notifications) {
    reply.code(403).send(errorResponse(request.id, 'FEATURE_DISABLED', 'Notifications are not enabled for this provider.'));
    return false;
  }
  return true;
}

async function authenticateClient(
  request: FastifyRequest,
  reply: FastifyReply
) {
  if (!await request.server.authenticate(request, reply)) return false;
  if (request.user.role !== UserRole.CLIENT || !request.user.tenantId) {
    reply.code(403).send(errorResponse(request.id, 'CLIENT_ACCESS_REQUIRED', 'This endpoint is available to client accounts only.'));
    return false;
  }
  const config = await request.server.database.getTenantAppConfiguration(request.user.tenantId);
  if (!config) {
    reply.code(404).send(errorResponse(request.id, 'TENANT_NOT_FOUND', 'The tenant configuration was not found.'));
    return false;
  }
  if (!config.features.notifications) {
    reply.code(403).send(errorResponse(request.id, 'FEATURE_DISABLED', 'Notifications are not enabled for this provider.'));
    return false;
  }
  return true;
}

function parseIsoDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error('Notification dates must be valid ISO date-time values.');
  return date;
}

function isUniqueConstraintError(error: unknown): boolean {
  return error !== null && typeof error === 'object'
    && 'code' in error && error.code === 'P2002';
}

function serializeNotification(notification: NotificationRecord) {
  const { targetUserId: _targetUserId, targetUser: _targetUser, ...data } = notification;
  return {
    ...data,
    startsAt: notification.startsAt.toISOString(),
    expiresAt: notification.expiresAt?.toISOString() ?? null,
    createdAt: notification.createdAt.toISOString(),
    updatedAt: notification.updatedAt.toISOString()
  };
}

const notificationRoutes: FastifyPluginAsync = async (app) => {
  app.put<{ Body: { token: string; platform: 'ios' | 'android' } }>('/client/push-token', {
    schema: { body: pushTokenSchema },
    config: { rateLimit: { max: 10, timeWindow: 60 * 1000 } }
  }, async (request, reply) => {
    if (!await authenticateClient(request, reply) || !request.user.tenantId) return reply;
    await app.database.registerClientPushToken({
      tenantId: request.user.tenantId,
      clientId: request.user.sub,
      token: request.body.token,
      platform: request.body.platform
    });
    return { success: true, data: { registered: true } };
  });

  app.delete<{ Body: { token: string } }>('/client/push-token', {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['token'],
        properties: { token: { type: 'string', minLength: 20, maxLength: 255 } }
      }
    }
  }, async (request, reply) => {
    if (!await request.server.authenticate(request, reply)) return reply;
    if (request.user.role !== UserRole.CLIENT || !request.user.tenantId) {
      return reply.code(403).send(errorResponse(request.id, 'CLIENT_ACCESS_REQUIRED', 'This endpoint is available to client accounts only.'));
    }
    const deleted = await app.database.deleteClientPushToken({
      tenantId: request.user.tenantId,
      clientId: request.user.sub,
      token: request.body.token
    });
    return { success: true, data: { deleted } };
  });

  app.get<{ Params: { tenantId: string }; Querystring: { limit?: number; offset?: number } }>(
    '/tenants/:tenantId/notifications',
    {
      schema: { params: tenantParamsSchema, querystring: pageQuerySchema },
      preHandler: async (request, reply) => {
        if (!await authenticateTenantAdmin(request, reply)) return reply;
      }
    },
    async (request) => {
      const limit = request.query.limit ?? 50;
      const offset = request.query.offset ?? 0;
      const result = await app.database.listTenantNotifications(request.params.tenantId, { limit, offset });
      return {
        success: true,
        data: {
          ...result,
          items: result.items.map(serializeNotification),
          limit,
          offset
        }
      };
    }
  );

  app.post<{
    Params: { tenantId: string };
    Body: {
      title: string;
      message: string;
      type: NotificationRecord['type'];
      status?: NotificationRecord['status'];
      startsAt?: string;
      expiresAt?: string | null;
      targetUserId?: string | null;
    };
  }>('/tenants/:tenantId/notifications', {
    schema: { params: tenantParamsSchema, body: createNotificationSchema },
    config: { rateLimit: { max: 20, timeWindow: 60 * 1000 } },
    preHandler: async (request, reply) => {
      if (!await authenticateTenantAdmin(request, reply)) return reply;
    }
  }, async (request, reply) => {
    const startsAt = request.body.startsAt ? parseIsoDate(request.body.startsAt) : new Date();
    const expiresAt = request.body.expiresAt ? parseIsoDate(request.body.expiresAt) : null;
    if (expiresAt && expiresAt <= startsAt) {
      return reply.code(400).send(errorResponse(request.id, 'INVALID_NOTIFICATION_SCHEDULE', 'The expiry date must be later than the start date.'));
    }
    try {
      const notification = await app.database.createTenantNotification({
        tenantId: request.params.tenantId,
        actorId: request.user.sub,
        title: request.body.title.trim(),
        message: request.body.message.trim(),
        type: request.body.type,
        status: request.body.status ?? 'active',
        startsAt,
        expiresAt,
        targetUserId: request.body.targetUserId ?? null
      });
      if (!notification) {
        return reply.code(404).send(errorResponse(request.id, 'NOTIFICATION_TARGET_NOT_FOUND', 'The target client was not found or is inactive in this tenant.'));
      }
      await app.publishTenantUpdate(request.params.tenantId, 'client-data');
      return reply.code(201).send({ success: true, data: { notification: serializeNotification(notification) } });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return reply.code(409).send(errorResponse(request.id, 'RESOURCE_CONFLICT', 'A notification with these details conflicts with an existing resource.'));
      }
      throw error;
    }
  });

  app.patch<{
    Params: { tenantId: string; notificationId: string };
    Body: { status: NotificationRecord['status'] };
  }>('/tenants/:tenantId/notifications/:notificationId', {
    schema: { params: notificationParamsSchema, body: updateNotificationSchema },
    preHandler: async (request, reply) => {
      if (!await authenticateTenantAdmin(request, reply)) return reply;
    }
  }, async (request, reply) => {
    const notification = await app.database.updateTenantNotificationStatus({
      tenantId: request.params.tenantId,
      notificationId: request.params.notificationId,
      actorId: request.user.sub,
      status: request.body.status
    });
    if (!notification) {
      return reply.code(404).send(errorResponse(request.id, 'NOTIFICATION_NOT_FOUND', 'The notification was not found in this tenant.'));
    }
    await app.publishTenantUpdate(request.params.tenantId, 'client-data');
    return { success: true, data: { notification: serializeNotification(notification) } };
  });

  app.delete<{ Params: { tenantId: string; notificationId: string } }>(
    '/tenants/:tenantId/notifications/:notificationId',
    {
      schema: { params: notificationParamsSchema },
      preHandler: async (request, reply) => {
        if (!await authenticateTenantAdmin(request, reply)) return reply;
      }
    },
    async (request, reply) => {
      const deleted = await app.database.deleteTenantNotification({
        tenantId: request.params.tenantId,
        notificationId: request.params.notificationId,
        actorId: request.user.sub
      });
      if (!deleted) {
        return reply.code(404).send(errorResponse(request.id, 'NOTIFICATION_NOT_FOUND', 'The notification was not found in this tenant.'));
      }
      await app.publishTenantUpdate(request.params.tenantId, 'client-data');
      return { success: true, data: { notificationId: request.params.notificationId, deleted: true } };
    }
  );

  app.get('/client/notifications', async (request, reply) => {
    if (!await authenticateClient(request, reply) || !request.user.tenantId) return reply;
    await app.database.recordClientDataAccess({
      tenantId: request.user.tenantId,
      clientId: request.user.sub,
      requestId: request.id,
      operation: 'notifications'
    });
    const notifications = await app.database.listClientNotifications(request.user.tenantId, request.user.sub);
    return {
      success: true,
      data: {
        notifications: notifications.map((notification) => ({
          ...notification,
          createdAt: notification.createdAt.toISOString()
        }))
      }
    };
  });

  app.patch<{ Params: { notificationId: string } }>('/client/notifications/:notificationId/read', {
    schema: {
      params: {
        type: 'object',
        additionalProperties: false,
        required: ['notificationId'],
        properties: { notificationId: { type: 'string', format: 'uuid' } }
      }
    }
  }, async (request, reply) => {
    if (!await authenticateClient(request, reply) || !request.user.tenantId) return reply;
    const marked = await app.database.markClientNotificationRead({
      tenantId: request.user.tenantId,
      notificationId: request.params.notificationId,
      userId: request.user.sub
    });
    if (!marked) {
      return reply.code(404).send(errorResponse(request.id, 'NOTIFICATION_NOT_FOUND', 'The notification is unavailable to this account.'));
    }
    await app.database.recordClientDataAccess({
      tenantId: request.user.tenantId,
      clientId: request.user.sub,
      requestId: request.id,
      operation: 'notification_read'
    });
    return { success: true, data: { notificationId: request.params.notificationId, read: true } };
  });
};

export default notificationRoutes;
