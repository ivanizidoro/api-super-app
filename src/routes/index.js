const { registerAuthRoutes } = require('./authRoutes');
const { registerClientRoutes } = require('./clientRoutes');
const { registerTenantRoutes } = require('./tenantRoutes');

module.exports = {
  registerAuthRoutes,
  registerClientRoutes,
  registerTenantRoutes
};
