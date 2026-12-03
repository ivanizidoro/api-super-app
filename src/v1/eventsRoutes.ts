import type { FastifyPluginAsync } from 'fastify';
import './types.js';

function errorResponse(requestId: string, code: string, message: string) {
  return { success: false, error: { code, message }, requestId };
}

const eventsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/events/socket-context', async (request, reply) => {
    if (!await app.authenticate(request, reply)) return reply;
    const { tenantId, role } = request.user;
    if (!tenantId || role === 'SUPER_ADMIN' || role === 'super_admin') {
      return reply.code(403).send(errorResponse(
        request.id,
        'TENANT_ACCESS_REQUIRED',
        'A tenant account is required to receive provider updates.'
      ));
    }

    return {
      success: true,
      data: { context: { tenantId, userId: request.user.sub } }
    };
  });
};

export default eventsRoutes;
