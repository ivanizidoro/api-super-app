import type { FastifyPluginAsync } from 'fastify';

function isSuperAdmin(role: string) {
  return role === 'SUPER_ADMIN' || role === 'super_admin';
}

const tenantRoutes: FastifyPluginAsync = async (app) => {
  app.decorateRequest('tenant', null);

  app.addHook('preHandler', async (request, reply) => {
    if (!await app.authenticate(request, reply)) return reply;

    const principal = request.user;
    const { tenantId } = request.params as { tenantId?: string };
    if (!tenantId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tenantId)) {
      return reply.code(400).send({
        success: false,
        error: { code: 'TENANT_ID_INVALID', message: 'A valid tenant identifier is required.' },
        requestId: request.id
      });
    }

    if (!isSuperAdmin(principal.role) && principal.tenantId !== tenantId) {
      return reply.code(403).send({
        success: false,
        error: { code: 'TENANT_ACCESS_DENIED', message: 'You do not have access to this tenant.' },
        requestId: request.id
      });
    }

    const tenant = await app.database.findTenantById(tenantId);
    if (!tenant || tenant.status === 'CANCELLED') {
      return reply.code(404).send({
        success: false,
        error: { code: 'TENANT_NOT_FOUND', message: 'The requested tenant was not found.' },
        requestId: request.id
      });
    }

    if (tenant.status !== 'ACTIVE' && !isSuperAdmin(principal.role)) {
      return reply.code(403).send({
        success: false,
        error: { code: 'TENANT_UNAVAILABLE', message: 'This tenant is currently unavailable.' },
        requestId: request.id
      });
    }

    request.tenant = tenant;
  });

  app.get<{ Params: { tenantId: string } }>('/tenants/:tenantId/context', async (request) => ({
    success: true,
    data: {
      tenant: request.tenant,
      actor: { id: request.user.sub, role: request.user.role }
    }
  }));
};

export default tenantRoutes;
