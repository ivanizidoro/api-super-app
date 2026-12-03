import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { UserRole } from '../../generated/prisma/client.js';
import './types.js';

const staffRoles = [UserRole.TENANT_ADMIN, UserRole.SUPPORT_MANAGER, UserRole.ATTENDANT];

function isChatStaffRole(role: string) {
  return staffRoles.some((staffRole) => staffRole === role);
}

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

const conversationParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['tenantId', 'conversationId'],
  properties: {
    tenantId: { type: 'string', format: 'uuid' },
    conversationId: { type: 'string', format: 'uuid' }
  }
} as const;

const messageBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['body'],
  properties: { body: { type: 'string', minLength: 1, maxLength: 2000 } }
} as const;

const satisfactionBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['rating'],
  properties: { rating: { type: 'integer', minimum: 1, maximum: 5 } }
} as const;

function errorResponse(requestId: string, code: string, message: string) {
  return { success: false, error: { code, message }, requestId };
}

async function authorizeChat(
  request: FastifyRequest<{ Params: { tenantId: string } }>,
  reply: FastifyReply
) {
  if (!await request.server.authenticate(request, reply)) return false;
  if (request.user.tenantId !== request.params.tenantId || !isChatStaffRole(request.user.role)) {
    reply.code(403).send(errorResponse(request.id, 'TENANT_ACCESS_DENIED', 'Only authorized support staff for this tenant can manage chat conversations.'));
    return false;
  }
  const config = await request.server.database.getTenantAppConfiguration(request.params.tenantId);
  if (!config) {
    reply.code(404).send(errorResponse(request.id, 'TENANT_NOT_FOUND', 'The requested tenant was not found.'));
    return false;
  }
  if (!config.features.chat) {
    reply.code(403).send(errorResponse(request.id, 'FEATURE_DISABLED', 'Live chat is not enabled for this provider.'));
    return false;
  }
  return true;
}

const chatRoutes: FastifyPluginAsync = async (app) => {
  app.get('/chat/socket-context', async (request, reply) => {
    if (!await app.authenticate(request, reply)) return reply;
    const { role, tenantId, sub: userId } = request.user;
    if (!tenantId || (role !== UserRole.CLIENT && !isChatStaffRole(role))) {
      return reply.code(403).send(errorResponse(request.id, 'CHAT_ACCESS_DENIED', 'This account cannot access live chat.'));
    }
    const config = await app.database.getTenantAppConfiguration(tenantId);
    if (!config) {
      return reply.code(404).send(errorResponse(request.id, 'TENANT_NOT_FOUND', 'The tenant configuration was not found.'));
    }
    if (!config.features.chat) {
      return reply.code(403).send(errorResponse(request.id, 'FEATURE_DISABLED', 'Live chat is not enabled for this provider.'));
    }
    let conversationId: string | null = null;
    if (role === UserRole.CLIENT) {
      const client = await app.database.findTenantClient(tenantId, userId);
      if (!client) {
        return reply.code(404).send(errorResponse(request.id, 'CLIENT_NOT_FOUND', 'The client account was not found.'));
      }
      const history = await app.database.getClientChatHistory(tenantId, userId, { limit: 1, offset: 0 });
      conversationId = history.conversation?.id ?? null;
    }
    return {
      success: true,
      data: { context: { tenantId, userId, role, conversationId } }
    };
  });

  app.get('/client/chat/messages', async (request, reply) => {
    if (!await app.authenticate(request, reply)) return reply;
    if (request.user.role !== UserRole.CLIENT || !request.user.tenantId) {
      return reply.code(403).send(errorResponse(request.id, 'CLIENT_ACCESS_REQUIRED', 'This endpoint is available to client accounts only.'));
    }
    const config = await app.database.getTenantAppConfiguration(request.user.tenantId);
    if (!config) {
      return reply.code(404).send(errorResponse(request.id, 'TENANT_NOT_FOUND', 'The tenant configuration was not found.'));
    }
    if (!config.features.chat) {
      return reply.code(403).send(errorResponse(request.id, 'FEATURE_DISABLED', 'Live chat is not enabled for this provider.'));
    }
    const client = await app.database.findTenantClient(request.user.tenantId, request.user.sub);
    if (!client) {
      return reply.code(404).send(errorResponse(request.id, 'CLIENT_NOT_FOUND', 'The client account was not found.'));
    }
    await app.database.recordClientDataAccess({
      tenantId: request.user.tenantId,
      clientId: client.id,
      requestId: request.id,
      operation: 'chat_history'
    });
    const history = await app.database.getClientChatHistory(request.user.tenantId, client.id, {
      limit: 100,
      offset: 0
    });
    return { success: true, data: history };
  });

  app.post<{ Body: { rating: number } }>('/client/chat/satisfaction', {
    schema: { body: satisfactionBodySchema },
    config: { rateLimit: { max: 10, timeWindow: 60 * 1000 } }
  }, async (request, reply) => {
    if (!await app.authenticate(request, reply)) return reply;
    if (request.user.role !== UserRole.CLIENT || !request.user.tenantId) {
      return reply.code(403).send(errorResponse(request.id, 'CLIENT_ACCESS_REQUIRED', 'This endpoint is available to client accounts only.'));
    }
    const config = await app.database.getTenantAppConfiguration(request.user.tenantId);
    if (!config) {
      return reply.code(404).send(errorResponse(request.id, 'TENANT_NOT_FOUND', 'The tenant configuration was not found.'));
    }
    if (!config.features.chat) {
      return reply.code(403).send(errorResponse(request.id, 'FEATURE_DISABLED', 'Live chat is not enabled for this provider.'));
    }
    const client = await app.database.findTenantClient(request.user.tenantId, request.user.sub);
    if (!client) {
      return reply.code(404).send(errorResponse(request.id, 'CLIENT_NOT_FOUND', 'The client account was not found.'));
    }
    const conversation = await app.database.submitClientChatSatisfaction({
      tenantId: request.user.tenantId,
      clientId: client.id,
      rating: request.body.rating
    });
    if (!conversation) {
      return reply.code(409).send(errorResponse(request.id, 'CHAT_SATISFACTION_UNAVAILABLE', 'A rating can only be submitted for a closed conversation.'));
    }
    return { success: true, data: { conversation } };
  });

  app.post<{ Body: { body: string } }>('/client/chat/messages', {
    schema: {
      body: messageBodySchema
    },
    config: { rateLimit: { max: 30, timeWindow: 60 * 1000 } }
  }, async (request, reply) => {
    if (!await app.authenticate(request, reply)) return reply;
    if (request.user.role !== UserRole.CLIENT || !request.user.tenantId) {
      return reply.code(403).send(errorResponse(request.id, 'CLIENT_ACCESS_REQUIRED', 'This endpoint is available to client accounts only.'));
    }
    const config = await app.database.getTenantAppConfiguration(request.user.tenantId);
    if (!config) {
      return reply.code(404).send(errorResponse(request.id, 'TENANT_NOT_FOUND', 'The tenant configuration was not found.'));
    }
    if (!config.features.chat) {
      return reply.code(403).send(errorResponse(request.id, 'FEATURE_DISABLED', 'Live chat is not enabled for this provider.'));
    }
    const client = await app.database.findTenantClient(request.user.tenantId, request.user.sub);
    if (!client) {
      return reply.code(404).send(errorResponse(request.id, 'CLIENT_NOT_FOUND', 'The client account was not found.'));
    }
    const body = request.body.body.trim();
    if (!body) {
      return reply.code(400).send(errorResponse(request.id, 'INVALID_CHAT_MESSAGE', 'Message text cannot be empty.'));
    }
    const result = await app.database.createClientChatMessage({
      tenantId: request.user.tenantId,
      clientId: client.id,
      body
    });
    return reply.code(201).send({ success: true, data: result });
  });

  app.get<{ Params: { tenantId: string }; Querystring: { limit?: number; offset?: number } }>(
    '/tenants/:tenantId/chat/conversations',
    {
      schema: { params: tenantParamsSchema, querystring: pageQuerySchema },
      preHandler: async (request, reply) => {
        if (!await authorizeChat(request, reply)) return reply;
      }
    },
    async (request) => {
      const result = await app.database.listTenantChatConversations(request.params.tenantId, {
        limit: request.query.limit ?? 50,
        offset: request.query.offset ?? 0
      });
      return { success: true, data: result };
    }
  );

  app.get<{
    Params: { tenantId: string; conversationId: string };
    Querystring: { limit?: number; offset?: number };
  }>('/tenants/:tenantId/chat/conversations/:conversationId/messages', {
    schema: { params: conversationParamsSchema, querystring: pageQuerySchema },
    preHandler: async (request, reply) => {
      if (!await authorizeChat(request, reply)) return reply;
    }
  }, async (request, reply) => {
    const conversation = await app.database.findTenantChatConversation(request.params.tenantId, request.params.conversationId);
    if (!conversation) {
      return reply.code(404).send(errorResponse(request.id, 'CHAT_CONVERSATION_NOT_FOUND', 'The conversation was not found in this tenant.'));
    }
    const messages = await app.database.listTenantChatMessages(
      request.params.tenantId,
      conversation.id,
      { limit: request.query.limit ?? 100, offset: request.query.offset ?? 0 }
    );
    return { success: true, data: { conversation, messages } };
  });

  app.post<{
    Params: { tenantId: string; conversationId: string };
    Body: { body: string };
  }>('/tenants/:tenantId/chat/conversations/:conversationId/messages', {
    schema: { params: conversationParamsSchema, body: messageBodySchema },
    config: { rateLimit: { max: 60, timeWindow: 60 * 1000 } },
    preHandler: async (request, reply) => {
      if (!await authorizeChat(request, reply)) return reply;
    }
  }, async (request, reply) => {
    const body = request.body.body.trim();
    if (!body) {
      return reply.code(400).send(errorResponse(request.id, 'INVALID_CHAT_MESSAGE', 'Message text cannot be empty.'));
    }
    const result = await app.database.createStaffChatMessage({
      tenantId: request.params.tenantId,
      conversationId: request.params.conversationId,
      senderId: request.user.sub,
      body
    });
    if (!result) {
      return reply.code(404).send(errorResponse(request.id, 'CHAT_CONVERSATION_NOT_FOUND', 'The open conversation was not found in this tenant.'));
    }
    return reply.code(201).send({ success: true, data: result });
  });

  app.patch<{
    Params: { tenantId: string; conversationId: string };
    Body: { status: 'open' | 'closed' };
  }>('/tenants/:tenantId/chat/conversations/:conversationId', {
    schema: {
      params: conversationParamsSchema,
      body: {
        type: 'object',
        additionalProperties: false,
        required: ['status'],
        properties: { status: { type: 'string', enum: ['open', 'closed'] } }
      }
    },
    preHandler: async (request, reply) => {
      if (!await authorizeChat(request, reply)) return reply;
    }
  }, async (request, reply) => {
    const conversation = await app.database.updateChatConversationStatus({
      tenantId: request.params.tenantId,
      conversationId: request.params.conversationId,
      actorId: request.user.sub,
      status: request.body.status
    });
    if (!conversation) {
      return reply.code(404).send(errorResponse(request.id, 'CHAT_CONVERSATION_NOT_FOUND', 'The conversation was not found in this tenant.'));
    }
    await app.publishChatConversationStatus(request.params.tenantId, conversation.id, conversation.status);
    return { success: true, data: { conversation } };
  });
};

export default chatRoutes;
