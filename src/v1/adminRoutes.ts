import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { TenantStatus, UserRole } from '../../generated/prisma/client.js';
import { hashPassword, PasswordPolicyError } from './authService.js';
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
  required: ['tenantId'],
  properties: { tenantId: { type: 'string', format: 'uuid' } }
} as const;

const managedRoles = [
  UserRole.APP_MANAGER,
  UserRole.MARKETING_MANAGER,
  UserRole.SUPPORT_MANAGER,
  UserRole.ATTENDANT,
  UserRole.VIEWER
] as const;

const createTenantSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'slug', 'admin'],
  properties: {
    name: { type: 'string', minLength: 2, maxLength: 160 },
    slug: { type: 'string', minLength: 2, maxLength: 100, pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' },
    admin: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'email', 'password'],
      properties: {
        name: { type: 'string', minLength: 2, maxLength: 160 },
        email: { type: 'string', format: 'email', maxLength: 320 },
        password: { type: 'string', minLength: 8, maxLength: 1024 }
      }
    }
  }
} as const;

const tenantStatusSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['status'],
  properties: { status: { type: 'string', enum: Object.values(TenantStatus) } }
} as const;

const createUserSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'email', 'password', 'role'],
  properties: {
    name: { type: 'string', minLength: 2, maxLength: 160 },
    email: { type: 'string', format: 'email', maxLength: 320 },
    password: { type: 'string', minLength: 8, maxLength: 1024 },
    role: { type: 'string', enum: [...managedRoles] }
  }
} as const;

const updateUserSchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: {
    name: { type: 'string', minLength: 2, maxLength: 160 },
    role: { type: 'string', enum: [...managedRoles] },
    active: { type: 'boolean' }
  }
} as const;

function errorResponse(requestId: string, code: string, message: string) {
  return { success: false, error: { code, message }, requestId };
}

function isUniqueConstraintError(error: unknown): boolean {
  return error !== null && typeof error === 'object'
    && 'code' in error && error.code === 'P2002';
}

async function authenticateAs(
  request: FastifyRequest,
  reply: FastifyReply,
  roles: readonly string[]
) {
  if (!await request.server.authenticate(request, reply)) return false;
  if (!roles.includes(request.user.role)) {
    reply.code(403).send(errorResponse(request.id, 'PERMISSION_DENIED', 'You do not have permission to perform this action.'));
    return false;
  }
  return true;
}

async function authenticateTenantAdmin(
  request: FastifyRequest<{ Params: { tenantId: string } }>,
  reply: FastifyReply
) {
  if (!await request.server.authenticate(request, reply)) return false;
  if (request.user.role !== UserRole.TENANT_ADMIN || request.user.tenantId !== request.params.tenantId) {
    reply.code(403).send(errorResponse(request.id, 'TENANT_ACCESS_DENIED', 'You do not have access to manage this tenant.'));
    return false;
  }
  return true;
}

const adminRoutes: FastifyPluginAsync = async (app) => {
  app.get<{ Querystring: { limit?: number; offset?: number } }>('/admin/tenants', {
    schema: { querystring: pageQuerySchema },
    preHandler: async (request, reply) => {
      if (!await authenticateAs(request, reply, [UserRole.SUPER_ADMIN])) return reply;
    }
  }, async (request) => {
    const limit = request.query.limit ?? 50;
    const offset = request.query.offset ?? 0;
    const result = await app.database.listTenants({ limit, offset });
    return { success: true, data: { ...result, limit, offset } };
  });

  app.post<{
    Body: {
      name: string;
      slug: string;
      admin: { name: string; email: string; password: string };
    };
  }>('/admin/tenants', {
    schema: { body: createTenantSchema },
    preHandler: async (request, reply) => {
      if (!await authenticateAs(request, reply, [UserRole.SUPER_ADMIN])) return reply;
    }
  }, async (request, reply) => {
    const name = request.body.name.trim();
    const adminName = request.body.admin.name.trim();
    if (name.length < 2 || adminName.length < 2) {
      return reply.code(400).send(errorResponse(request.id, 'INVALID_NAME', 'Names must contain at least two non-space characters.'));
    }
    try {
      const tenant = await app.database.createTenantWithAdmin({
        name,
        slug: request.body.slug,
        adminName,
        adminEmail: request.body.admin.email.trim().toLowerCase(),
        adminPasswordHash: await hashPassword(request.body.admin.password),
        actorId: request.user.sub
      });
      return reply.code(201).send({ success: true, data: { tenant } });
    } catch (error) {
      if (error instanceof PasswordPolicyError) {
        return reply.code(400).send(errorResponse(request.id, 'PASSWORD_POLICY_VIOLATION', error.message));
      }
      if (isUniqueConstraintError(error)) {
        return reply.code(409).send(errorResponse(request.id, 'RESOURCE_CONFLICT', 'The tenant slug or administrator email is already in use.'));
      }
      throw error;
    }
  });

  app.patch<{
    Params: { tenantId: string };
    Body: { status: TenantStatus };
  }>('/admin/tenants/:tenantId/status', {
    schema: { params: tenantParamsSchema, body: tenantStatusSchema },
    preHandler: async (request, reply) => {
      if (!await authenticateAs(request, reply, [UserRole.SUPER_ADMIN])) return reply;
    }
  }, async (request, reply) => {
    const tenant = await app.database.updateTenantStatus({
      tenantId: request.params.tenantId,
      status: request.body.status,
      actorId: request.user.sub
    });
    if (!tenant) {
      return reply.code(404).send(errorResponse(request.id, 'TENANT_NOT_FOUND', 'The requested tenant was not found.'));
    }
    return { success: true, data: { tenant } };
  });

  app.get<{
    Params: { tenantId: string };
    Querystring: { limit?: number; offset?: number };
  }>('/tenants/:tenantId/admin/users', {
    schema: { params: tenantParamsSchema, querystring: pageQuerySchema },
    preHandler: async (request, reply) => {
      if (!await authenticateTenantAdmin(request, reply)) return reply;
    }
  }, async (request) => {
    const limit = request.query.limit ?? 50;
    const offset = request.query.offset ?? 0;
    const result = await app.database.listTenantAdminUsers(request.params.tenantId, { limit, offset });
    return { success: true, data: { ...result, limit, offset } };
  });

  app.post<{
    Params: { tenantId: string };
    Body: { name: string; email: string; password: string; role: UserRole };
  }>('/tenants/:tenantId/admin/users', {
    schema: { params: tenantParamsSchema, body: createUserSchema },
    preHandler: async (request, reply) => {
      if (!await authenticateTenantAdmin(request, reply)) return reply;
    }
  }, async (request, reply) => {
    const name = request.body.name.trim();
    if (name.length < 2) {
      return reply.code(400).send(errorResponse(request.id, 'INVALID_NAME', 'Names must contain at least two non-space characters.'));
    }
    try {
      const user = await app.database.createTenantAdminUser({
        tenantId: request.params.tenantId,
        name,
        email: request.body.email.trim().toLowerCase(),
        passwordHash: await hashPassword(request.body.password),
        role: request.body.role,
        actorId: request.user.sub
      });
      return reply.code(201).send({ success: true, data: { user } });
    } catch (error) {
      if (error instanceof PasswordPolicyError) {
        return reply.code(400).send(errorResponse(request.id, 'PASSWORD_POLICY_VIOLATION', error.message));
      }
      if (isUniqueConstraintError(error)) {
        return reply.code(409).send(errorResponse(request.id, 'RESOURCE_CONFLICT', 'The email address is already in use.'));
      }
      throw error;
    }
  });

  app.patch<{
    Params: { tenantId: string; userId: string };
    Body: { name?: string; role?: UserRole; active?: boolean };
  }>('/tenants/:tenantId/admin/users/:userId', {
    schema: {
      params: {
        type: 'object',
        required: ['tenantId', 'userId'],
        properties: {
          tenantId: { type: 'string', format: 'uuid' },
          userId: { type: 'string', format: 'uuid' }
        }
      },
      body: updateUserSchema
    },
    preHandler: async (request, reply) => {
      if (!await authenticateTenantAdmin(request, reply)) return reply;
    }
  }, async (request, reply) => {
    if (request.params.userId === request.user.sub) {
      return reply.code(400).send(errorResponse(request.id, 'SELF_MODIFICATION_NOT_ALLOWED', 'Administrators cannot modify their own account here.'));
    }
    if (request.body.name !== undefined && request.body.name.trim().length < 2) {
      return reply.code(400).send(errorResponse(request.id, 'INVALID_NAME', 'Names must contain at least two non-space characters.'));
    }
    const user = await app.database.updateTenantAdminUser({
      ...request.body,
      tenantId: request.params.tenantId,
      userId: request.params.userId,
      actorId: request.user.sub,
      ...(request.body.name ? { name: request.body.name.trim() } : {})
    });
    if (!user) {
      return reply.code(404).send(errorResponse(request.id, 'USER_NOT_FOUND', 'The requested staff user was not found.'));
    }
    return { success: true, data: { user } };
  });

};

export default adminRoutes;
