import type { FastifyInstance } from 'fastify';

export type TenantUpdateResource = 'app-config' | 'client-data' | 'providers';
export type ChatConversationStatus = 'open' | 'closed';

export async function publishTenantUpdate(
  app: FastifyInstance,
  tenantId: string,
  resource: TenantUpdateResource
) {
  const gatewayUrl = new URL(
    '/internal/realtime/tenant-update',
    process.env.REALTIME_GATEWAY_URL || 'http://127.0.0.1:3000'
  );
  const token = app.jwt.sign(
    { purpose: 'tenant-update', tenantId, resource },
    { aud: 'super-apps-realtime', expiresIn: 30 }
  );

  try {
    const response = await fetch(gatewayUrl, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json'
      },
      signal: AbortSignal.timeout(2_000),
      body: JSON.stringify({ tenantId, resource })
    });
    if (!response.ok) {
      throw new Error(`Realtime gateway rejected tenant update with HTTP ${response.status}.`);
    }
  } catch (error) {
    app.log.error({ err: error, tenantId, resource }, 'Could not publish tenant update to connected mobile apps.');
  }
}

export async function publishChatConversationStatus(
  app: FastifyInstance,
  tenantId: string,
  conversationId: string,
  status: ChatConversationStatus
) {
  const gatewayUrl = new URL(
    '/internal/realtime/chat-status',
    process.env.REALTIME_GATEWAY_URL || 'http://127.0.0.1:3000'
  );
  const token = app.jwt.sign(
    { purpose: 'chat-status', tenantId, conversationId, status },
    { aud: 'super-apps-realtime', expiresIn: 30 }
  );

  try {
    const response = await fetch(gatewayUrl, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json'
      },
      signal: AbortSignal.timeout(2_000),
      body: JSON.stringify({ tenantId, conversationId, status })
    });
    if (!response.ok) {
      throw new Error(`Realtime gateway rejected chat status update with HTTP ${response.status}.`);
    }
  } catch (error) {
    app.log.error({ err: error, tenantId, conversationId, status }, 'Could not publish chat status update to connected clients.');
  }
}
