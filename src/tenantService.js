function generateId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

function slugify(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'tenant';
}

function findTenant(tenantStore, tenantId) {
  return tenantStore.tenants.find((tenant) => tenant.id === tenantId);
}

function findUserByEmail(tenantStore, email) {
  return tenantStore.users.find((user) => user.email.toLowerCase() === String(email || '').toLowerCase());
}

function findUserById(tenantStore, userId) {
  return tenantStore.users.find((user) => user.id === userId);
}

module.exports = {
  generateId,
  slugify,
  findTenant,
  findUserByEmail,
  findUserById
};
