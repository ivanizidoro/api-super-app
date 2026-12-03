import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiDatabase, TenantContext } from './database.js';
import type { AuthSessionRecord } from './authService.js';
import type { ChatConversationStatus, TenantUpdateResource } from './realtime.js';

export type AccessTokenClaims = {
  sub: string;
  role: string;
  tenantId: string | null;
  sid: string;
  email?: string;
};

declare module 'fastify' {
  interface FastifyInstance {
    database: ApiDatabase;
    authenticate(request: FastifyRequest, reply: FastifyReply): Promise<boolean>;
    publishTenantUpdate(tenantId: string, resource: TenantUpdateResource): Promise<void>;
    publishChatConversationStatus(tenantId: string, conversationId: string, status: ChatConversationStatus): Promise<void>;
  }

  interface FastifyRequest {
    tenant: TenantContext | null;
    authSession: AuthSessionRecord | null;
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    user: AccessTokenClaims;
  }
}
