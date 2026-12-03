const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createRequireFeature,
  createRequireTenantAccess
} = require('../src/auth');

const tenantStore = {
  tenants: [
    { id: 'tenant-a', status: 'active', featureFlags: [{ key: 'chat', status: 'enabled' }] },
    { id: 'tenant-b', status: 'active', featureFlags: [{ key: 'chat', status: 'disabled' }] }
  ]
};

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

test('requires authentication before resolving tenant context', () => {
  const req = { headers: { 'x-tenant-id': 'tenant-a' } };
  const res = responseRecorder();
  let continued = false;

  createRequireTenantAccess(tenantStore)(req, res, () => {
    continued = true;
  });

  assert.equal(res.statusCode, 401);
  assert.equal(continued, false);
});

test('tenant users cannot override their tenant through request input', () => {
  const req = {
    user: { role: 'provider_admin', tenantId: 'tenant-a' },
    headers: { 'x-tenant-id': 'tenant-b' }
  };
  const res = responseRecorder();
  let continued = false;

  createRequireTenantAccess(tenantStore)(req, res, () => {
    continued = true;
  });

  assert.equal(res.statusCode, 403);
  assert.equal(continued, false);
  assert.equal(req.tenant, undefined);
});

test('tenant users receive context from their authenticated identity', () => {
  const req = {
    user: { role: 'provider_admin', tenantId: 'tenant-a' },
    headers: {}
  };
  const res = responseRecorder();
  let continued = false;

  createRequireTenantAccess(tenantStore)(req, res, () => {
    continued = true;
  });

  assert.equal(res.statusCode, 200);
  assert.equal(req.tenant.id, 'tenant-a');
  assert.equal(continued, true);
});

test('super admins can select a tenant through a route parameter', () => {
  const req = {
    user: { role: 'super_admin', tenantId: null },
    params: { tenantId: 'tenant-b' },
    headers: {}
  };
  const res = responseRecorder();

  createRequireTenantAccess(tenantStore)(req, res, () => {});

  assert.equal(res.statusCode, 200);
  assert.equal(req.tenant.id, 'tenant-b');
});

test('feature checks require an authorized tenant context', () => {
  const req = {
    user: { role: 'provider_admin', tenantId: 'tenant-a' },
    headers: { 'x-tenant-id': 'tenant-a' }
  };
  const res = responseRecorder();
  let continued = false;

  createRequireFeature(tenantStore)('chat')(req, res, () => {
    continued = true;
  });

  assert.equal(res.statusCode, 404);
  assert.equal(continued, false);
});

test('feature checks use only the authorized tenant context', () => {
  const req = {
    user: { role: 'provider_admin', tenantId: 'tenant-a' },
    tenant: tenantStore.tenants[1],
    headers: { 'x-tenant-id': 'tenant-a' }
  };
  const res = responseRecorder();

  createRequireFeature(tenantStore)('chat')(req, res, () => {});

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error, 'FEATURE_DISABLED');
});
