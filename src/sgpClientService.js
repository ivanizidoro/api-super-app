const { requestSgpForTenant } = require('./sgpIntegration');
const { createSgpClientService } = require('./sgpClientService.cjs');

module.exports = createSgpClientService(requestSgpForTenant);
