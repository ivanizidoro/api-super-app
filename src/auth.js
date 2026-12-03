const jwt = require('jsonwebtoken');
const { findTenant } = require('./tenantService');

const JWT_SECRET = process.env.JWT_SECRET || 'super-apps-dev-secret';

function buildToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      tenantId: user.tenantId
    },
    JWT_SECRET,
    { expiresIn: '8h' }
  );
}

function parseJwtToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

function createRequireAuth() {
  return function requireAuth(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Unauthorized', message: 'Missing bearer token.' });
    }

    try {
      const token = authHeader.replace('Bearer ', '');
      req.user = parseJwtToken(token);
      next();
    } catch (error) {
      return res.status(401).json({ error: 'Unauthorized', message: 'Invalid or expired token.' });
    }
  };
}

function createRequireTenantAccess(tenantStore) {
  return function requireTenantAccess(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized', message: 'Authentication is required.' });
    }

    const requestedTenantId = req.params?.tenantId
      || req.headers['x-tenant-id']
      || req.body?.tenantId
      || req.query?.tenantId;
    const tenantId = req.user.role === 'super_admin'
      ? requestedTenantId || req.user.tenantId
      : req.user.tenantId;

    if (req.user.role !== 'super_admin' && requestedTenantId && requestedTenantId !== req.user.tenantId) {
      return res.status(403).json({ error: 'Forbidden', message: 'You do not have access to this tenant.' });
    }

    if (!tenantId) {
      return res.status(400).json({ error: 'Bad Request', message: 'A tenantId is required.' });
    }

    const tenant = findTenant(tenantStore, tenantId);
    if (!tenant) {
      return res.status(404).json({ error: 'Tenant not found', message: 'The requested tenant was not found.' });
    }

    if (req.user.role !== 'super_admin' && req.user.tenantId !== tenantId) {
      return res.status(403).json({ error: 'Forbidden', message: 'You do not have access to this tenant.' });
    }

    if (req.user.role !== 'super_admin' && tenant.status && tenant.status !== 'active') {
      return res.status(403).json({ error: 'Forbidden', message: 'This tenant is currently unavailable.' });
    }

    req.tenant = tenant;
    next();
  };
}

function createRequireRole() {
  return function requireRole(roles) {
    return (req, res, next) => {
      if (!req.user || !roles.includes(req.user.role)) {
        return res.status(403).json({ error: 'Forbidden', message: 'You do not have permission to access this resource.' });
      }
      next();
    };
  };
}

function createRequireFeature(tenantStore) {
  return function requireFeature(featureKey) {
    return (req, res, next) => {
      const tenant = req.tenant && findTenant(tenantStore, req.tenant.id);
      if (!tenant) {
        return res.status(404).json({ error: 'Tenant not found', message: 'The requested tenant was not found.' });
      }

      const feature = tenant.featureFlags.find((item) => item.key === featureKey);
      if (!feature || feature.status !== 'enabled') {
        return res.status(403).json({
          error: 'FEATURE_DISABLED',
          message: `The feature '${featureKey}' is disabled for this tenant.`
        });
      }

      next();
    };
  };
}

module.exports = {
  JWT_SECRET,
  buildToken,
  parseJwtToken,
  createRequireAuth,
  createRequireTenantAccess,
  createRequireRole,
  createRequireFeature
};
