import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { UserRole } from '../../generated/prisma/client.js';
import { APP_FEATURES } from './database.js';
import type { LoginConfiguration } from './database.js';
import './types.js';

const uuidParamsSchema = {
  type: 'object',
  required: ['tenantId'],
  properties: { tenantId: { type: 'string', format: 'uuid' } }
} as const;

const bannerParamsSchema = {
  type: 'object',
  required: ['tenantId', 'bannerId'],
  properties: {
    tenantId: { type: 'string', format: 'uuid' },
    bannerId: { type: 'string', format: 'uuid' }
  }
} as const;

const nullableString = (maxLength: number) => ({
  anyOf: [{ type: 'string', maxLength }, { type: 'null' }]
});
const nullableUrl = {
  anyOf: [
    { type: 'string', maxLength: 2048, pattern: '^https://[^\\s]+$' },
    { type: 'null' }
  ]
};
const versionPattern = '^\\d+\\.\\d+\\.\\d+(?:[-+][0-9A-Za-z.-]+)?$';

const componentSchema = {
  type: 'array',
  maxItems: 40,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['key', 'title', 'icon', 'enabled', 'order'],
    properties: {
      key: { type: 'string', minLength: 1, maxLength: 80, pattern: '^[a-z0-9_-]+$' },
      title: { type: 'string', minLength: 1, maxLength: 80 },
      icon: { type: 'string', minLength: 1, maxLength: 80 },
      enabled: { type: 'boolean' },
      order: { type: 'integer', minimum: 0, maximum: 10000 }
    }
  }
} as const;

const menuSchema = {
  type: 'array',
  maxItems: 40,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['key', 'title', 'icon', 'route', 'enabled', 'order'],
    properties: {
      key: { type: 'string', minLength: 1, maxLength: 80, pattern: '^[a-z0-9_-]+$' },
      title: { type: 'string', minLength: 1, maxLength: 80 },
      icon: { type: 'string', minLength: 1, maxLength: 80 },
      route: { type: 'string', minLength: 1, maxLength: 200, pattern: '^/(?!/)[a-zA-Z0-9/_?=&%-]*$' },
      enabled: { type: 'boolean' },
      order: { type: 'integer', minimum: 0, maximum: 10000 }
    }
  }
} as const;

const appConfigSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['branding', 'app', 'home', 'menu', 'version'],
  properties: {
    branding: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'logoUrl', 'primaryColor', 'secondaryColor', 'backgroundColor', 'theme'],
      properties: {
        name: { type: 'string', minLength: 2, maxLength: 160 },
        logoUrl: nullableUrl,
        primaryColor: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
        secondaryColor: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
        backgroundColor: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
        theme: { type: 'string', enum: ['light', 'dark', 'system'] }
      }
    },
    app: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'description', 'supportEmail', 'privacyUrl', 'termsUrl'],
      properties: {
        name: { type: 'string', minLength: 2, maxLength: 160 },
        description: { type: 'string', maxLength: 500 },
        supportEmail: {
          anyOf: [
            { type: 'string', format: 'email', maxLength: 320 },
            { type: 'null' }
          ]
        },
        privacyUrl: nullableUrl,
        termsUrl: nullableUrl
      }
    },
    login: {
      type: 'object',
      additionalProperties: false,
      required: ['title', 'subtitle', 'cpfLabel', 'passwordLabel', 'buttonText', 'helpText', 'backgroundImageUrl'],
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 80 },
        subtitle: { type: 'string', maxLength: 240 },
        cpfLabel: { type: 'string', minLength: 1, maxLength: 80 },
        passwordLabel: { type: 'string', minLength: 1, maxLength: 80 },
        buttonText: { type: 'string', minLength: 1, maxLength: 80 },
        helpText: { type: 'string', maxLength: 240 },
        backgroundImageUrl: nullableUrl
      }
    },
    home: componentSchema,
    menu: menuSchema,
    version: {
      type: 'object',
      additionalProperties: false,
      required: ['minimumVersion', 'latestVersion', 'forceUpdate', 'maintenanceMode', 'maintenanceMessage'],
      properties: {
        minimumVersion: { type: 'string', pattern: versionPattern, maxLength: 32 },
        latestVersion: { type: 'string', pattern: versionPattern, maxLength: 32 },
        forceUpdate: { type: 'boolean' },
        maintenanceMode: { type: 'boolean' },
        maintenanceMessage: nullableString(500)
      }
    }
  }
} as const;

const featureSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['enabled'],
  properties: { enabled: { type: 'boolean' } }
} as const;

const bannerSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'description', 'imageUrl', 'buttonText', 'actionUrl', 'startsAt', 'endsAt', 'sortOrder', 'enabled'],
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 160 },
    description: nullableString(500),
    imageUrl: { type: 'string', maxLength: 2048, pattern: '^https://[^\\s]+$' },
    buttonText: nullableString(80),
    actionUrl: {
      anyOf: [
        { type: 'string', maxLength: 2048, pattern: '^https://[^\\s]+$' },
        { type: 'string', maxLength: 2048, pattern: '^/(?!/)[a-zA-Z0-9/_?=&%-]*$' },
        { type: 'null' }
      ]
    },
    startsAt: {
      anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }]
    },
    endsAt: {
      anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }]
    },
    sortOrder: { type: 'integer', minimum: 0, maximum: 10000 },
    enabled: { type: 'boolean' }
  }
} as const;

function errorResponse(requestId: string, code: string, message: string) {
  return { success: false, error: { code, message }, requestId };
}

function compareVersions(left: string, right: string): number {
  const leftMatch = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(left);
  const rightMatch = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(right);
  if (!leftMatch || !rightMatch) throw new Error('Version values must match the validated semantic version format.');

  for (const index of [1, 2, 3]) {
    const leftPart = BigInt(leftMatch[index]);
    const rightPart = BigInt(rightMatch[index]);
    if (leftPart !== rightPart) return leftPart < rightPart ? -1 : 1;
  }

  const leftPrerelease = leftMatch[4]?.split('.') ?? [];
  const rightPrerelease = rightMatch[4]?.split('.') ?? [];
  if (!leftPrerelease.length || !rightPrerelease.length) {
    if (!leftPrerelease.length && !rightPrerelease.length) return 0;
    return leftPrerelease.length ? -1 : 1;
  }

  const sharedLength = Math.min(leftPrerelease.length, rightPrerelease.length);
  for (let index = 0; index < sharedLength; index += 1) {
    const leftPart = leftPrerelease[index];
    const rightPart = rightPrerelease[index];
    if (leftPart === rightPart) continue;
    const leftIsNumeric = /^\d+$/.test(leftPart);
    const rightIsNumeric = /^\d+$/.test(rightPart);
    if (leftIsNumeric && rightIsNumeric) {
      const leftNumber = BigInt(leftPart);
      const rightNumber = BigInt(rightPart);
      return leftNumber < rightNumber ? -1 : 1;
    }
    if (leftIsNumeric !== rightIsNumeric) return leftIsNumeric ? -1 : 1;
    return leftPart < rightPart ? -1 : 1;
  }
  return Math.sign(leftPrerelease.length - rightPrerelease.length);
}

async function authenticateTenantRole(
  request: FastifyRequest<{ Params: { tenantId: string } }>,
  reply: FastifyReply,
  roles: readonly string[]
) {
  if (!await request.server.authenticate(request, reply)) return false;
  if (!roles.includes(request.user.role) || request.user.tenantId !== request.params.tenantId) {
    reply.code(403).send(errorResponse(request.id, 'TENANT_ACCESS_DENIED', 'You do not have permission to change this tenant configuration.'));
    return false;
  }
  return true;
}

function parseBannerDates(body: {
  title: string;
  description: string | null;
  imageUrl: string;
  buttonText: string | null;
  actionUrl: string | null;
  startsAt: string | null;
  endsAt: string | null;
  sortOrder: number;
  enabled: boolean;
}) {
  return {
    title: body.title.trim(),
    description: body.description?.trim() || null,
    imageUrl: body.imageUrl,
    buttonText: body.buttonText?.trim() || null,
    actionUrl: body.actionUrl,
    startsAt: body.startsAt ? new Date(body.startsAt) : null,
    endsAt: body.endsAt ? new Date(body.endsAt) : null,
    sortOrder: body.sortOrder,
    enabled: body.enabled
  };
}

const appConfigRoutes: FastifyPluginAsync = async (app) => {
  const sendPublicConfiguration = async (tenantSlug: string, requestId: string, reply: FastifyReply) => {
    const config = await app.database.getPublicAppConfiguration(tenantSlug);
    if (!config) {
      return reply.code(404).send(errorResponse(requestId, 'APP_NOT_FOUND', 'No active app configuration was found.'));
    }
    reply.header('Cache-Control', 'no-store');
    return reply.send({ success: true, data: config });
  };

  app.get('/app/providers', {
    config: { rateLimit: { max: 60, timeWindow: 60 * 1000 } }
  }, async (_request, reply) => {
    const providers = await app.database.listPublicProviders();
    reply.header('Cache-Control', 'no-store');
    return reply.send({ success: true, data: { providers } });
  });

  app.get<{ Querystring: { tenant: string } }>('/app/config', {
    schema: {
      querystring: {
        type: 'object',
        additionalProperties: false,
        required: ['tenant'],
        properties: { tenant: { type: 'string', minLength: 2, maxLength: 100, pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' } }
      }
    },
    config: { rateLimit: { max: 120, timeWindow: 60 * 1000 } }
  }, async (request, reply) => sendPublicConfiguration(request.query.tenant, request.id, reply));

  app.get<{ Params: { tenantSlug: string } }>('/app/config/:tenantSlug', {
    schema: {
      params: {
        type: 'object',
        required: ['tenantSlug'],
        properties: { tenantSlug: { type: 'string', minLength: 2, maxLength: 100, pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$' } }
      }
    },
    config: { rateLimit: { max: 120, timeWindow: 60 * 1000 } }
  }, async (request, reply) => sendPublicConfiguration(request.params.tenantSlug, request.id, reply));

  app.get<{ Params: { tenantId: string } }>('/tenants/:tenantId/app/config', {
    schema: { params: uuidParamsSchema },
    preHandler: async (request, reply) => {
      if (!await authenticateTenantRole(request, reply, [UserRole.TENANT_ADMIN, UserRole.APP_MANAGER])) return reply;
    }
  }, async (request, reply) => {
    const config = await app.database.getTenantAppConfiguration(request.params.tenantId);
    if (!config) {
      return reply.code(404).send(errorResponse(request.id, 'TENANT_NOT_FOUND', 'The requested tenant was not found.'));
    }
    return { success: true, data: config };
  });

  app.put<{
    Params: { tenantId: string };
    Body: {
      branding: {
        name: string;
        logoUrl: string | null;
        primaryColor: string;
        secondaryColor: string;
        backgroundColor: string;
        theme: 'light' | 'dark' | 'system';
      };
      app: {
        name: string;
        description: string;
        supportEmail: string | null;
        privacyUrl: string | null;
        termsUrl: string | null;
      };
      login?: LoginConfiguration;
      home: Array<{ key: string; title: string; icon: string; enabled: boolean; order: number }>;
      menu: Array<{ key: string; title: string; icon: string; route: string; enabled: boolean; order: number }>;
      version: {
        minimumVersion: string;
        latestVersion: string;
        forceUpdate: boolean;
        maintenanceMode: boolean;
        maintenanceMessage: string | null;
      };
    };
  }>('/tenants/:tenantId/app/config', {
    schema: { params: uuidParamsSchema, body: appConfigSchema },
    preHandler: async (request, reply) => {
      if (!await authenticateTenantRole(request, reply, [UserRole.TENANT_ADMIN, UserRole.APP_MANAGER])) return reply;
    }
  }, async (request, reply) => {
    if (compareVersions(request.body.version.minimumVersion, request.body.version.latestVersion) > 0) {
      return reply.code(400).send(errorResponse(request.id, 'INVALID_VERSION_RANGE', 'The minimum app version cannot exceed the latest version.'));
    }
    const config = await app.database.updateTenantAppConfiguration({
      tenantId: request.params.tenantId,
      actorId: request.user.sub,
      config: request.body
    });
    if (!config) {
      return reply.code(404).send(errorResponse(request.id, 'TENANT_NOT_FOUND', 'The requested tenant was not found.'));
    }
    await app.publishTenantUpdate(request.params.tenantId, 'app-config');
    return { success: true, data: config };
  });

  app.patch<{
    Params: { tenantId: string; featureKey: string };
    Body: { enabled: boolean };
  }>('/tenants/:tenantId/app/features/:featureKey', {
    schema: {
      params: {
        type: 'object',
        required: ['tenantId', 'featureKey'],
        properties: {
          tenantId: { type: 'string', format: 'uuid' },
          featureKey: { type: 'string', enum: APP_FEATURES.map(({ key }) => key) }
        }
      },
      body: featureSchema
    },
    preHandler: async (request, reply) => {
      if (!await authenticateTenantRole(request, reply, [UserRole.TENANT_ADMIN, UserRole.APP_MANAGER])) return reply;
    }
  }, async (request) => {
    const feature = await app.database.updateTenantFeature({
      tenantId: request.params.tenantId,
      actorId: request.user.sub,
      key: request.params.featureKey,
      enabled: request.body.enabled
    });
    await app.publishTenantUpdate(request.params.tenantId, 'app-config');
    return { success: true, data: { feature } };
  });

  app.get<{ Params: { tenantId: string } }>('/tenants/:tenantId/app/banners', {
    schema: { params: uuidParamsSchema },
    preHandler: async (request, reply) => {
      if (!await authenticateTenantRole(request, reply, [UserRole.TENANT_ADMIN, UserRole.APP_MANAGER, UserRole.MARKETING_MANAGER])) return reply;
    }
  }, async (request) => ({
    success: true,
    data: { banners: await app.database.listTenantBanners(request.params.tenantId) }
  }));

  app.post<{
    Params: { tenantId: string };
    Body: Parameters<typeof parseBannerDates>[0];
  }>('/tenants/:tenantId/app/banners', {
    schema: { params: uuidParamsSchema, body: bannerSchema },
    preHandler: async (request, reply) => {
      if (!await authenticateTenantRole(request, reply, [UserRole.TENANT_ADMIN, UserRole.APP_MANAGER, UserRole.MARKETING_MANAGER])) return reply;
    }
  }, async (request, reply) => {
    const banner = parseBannerDates(request.body);
    if (banner.title.length < 1 || (banner.startsAt && banner.endsAt && banner.endsAt <= banner.startsAt)) {
      return reply.code(400).send(errorResponse(request.id, 'INVALID_BANNER_SCHEDULE', 'Banner title and schedule are invalid.'));
    }
    const created = await app.database.createTenantBanner({
      tenantId: request.params.tenantId,
      actorId: request.user.sub,
      banner
    });
    await app.publishTenantUpdate(request.params.tenantId, 'app-config');
    return reply.code(201).send({ success: true, data: { banner: created } });
  });

  app.put<{
    Params: { tenantId: string; bannerId: string };
    Body: Parameters<typeof parseBannerDates>[0];
  }>('/tenants/:tenantId/app/banners/:bannerId', {
    schema: { params: bannerParamsSchema, body: bannerSchema },
    preHandler: async (request, reply) => {
      if (!await authenticateTenantRole(request, reply, [UserRole.TENANT_ADMIN, UserRole.APP_MANAGER, UserRole.MARKETING_MANAGER])) return reply;
    }
  }, async (request, reply) => {
    const banner = parseBannerDates(request.body);
    if (banner.title.length < 1 || (banner.startsAt && banner.endsAt && banner.endsAt <= banner.startsAt)) {
      return reply.code(400).send(errorResponse(request.id, 'INVALID_BANNER_SCHEDULE', 'Banner title and schedule are invalid.'));
    }
    const updated = await app.database.updateTenantBanner({
      tenantId: request.params.tenantId,
      bannerId: request.params.bannerId,
      actorId: request.user.sub,
      banner
    });
    if (!updated) {
      return reply.code(404).send(errorResponse(request.id, 'BANNER_NOT_FOUND', 'The requested banner was not found.'));
    }
    await app.publishTenantUpdate(request.params.tenantId, 'app-config');
    return { success: true, data: { banner: updated } };
  });

  app.delete<{ Params: { tenantId: string; bannerId: string } }>('/tenants/:tenantId/app/banners/:bannerId', {
    schema: { params: bannerParamsSchema },
    preHandler: async (request, reply) => {
      if (!await authenticateTenantRole(request, reply, [UserRole.TENANT_ADMIN, UserRole.APP_MANAGER, UserRole.MARKETING_MANAGER])) return reply;
    }
  }, async (request, reply) => {
    const deleted = await app.database.deleteTenantBanner({
      tenantId: request.params.tenantId,
      bannerId: request.params.bannerId,
      actorId: request.user.sub
    });
    if (!deleted) {
      return reply.code(404).send(errorResponse(request.id, 'BANNER_NOT_FOUND', 'The requested banner was not found.'));
    }
    await app.publishTenantUpdate(request.params.tenantId, 'app-config');
    return { success: true, data: { deleted: true } };
  });
};

export default appConfigRoutes;
