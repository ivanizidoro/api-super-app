const { createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');
const { SGP_API_URL, SgpIntegrationError, requestSgp, testSgpConnection } = require('./sgpProtocol.cjs');

function isEncryptionKeyConfigured() {
  return /^[\da-f]{64}$/i.test(process.env.INTEGRATION_ENCRYPTION_KEY || '');
}

function encryptionKey() {
  if (!isEncryptionKeyConfigured()) {
    throw new Error('INTEGRATION_ENCRYPTION_KEY must contain 64 hexadecimal characters.');
  }
  return Buffer.from(process.env.INTEGRATION_ENCRYPTION_KEY, 'hex');
}

function encryptSecret(secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return {
    iv: iv.toString('hex'),
    authTag: cipher.getAuthTag().toString('hex'),
    ciphertext: ciphertext.toString('hex')
  };
}

function decryptSecret(encrypted) {
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(encrypted.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(encrypted.authTag, 'hex'));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted.ciphertext, 'hex')),
    decipher.final()
  ]).toString('utf8');
}

function requestSgpForTenant(tenant, path, fields = {}) {
  const integration = tenant.integrations?.sgp;
  if (!integration?.encryptedToken || !integration.app || integration.status !== 'connected') {
    throw new Error('A integração SGP deste provedor não está conectada.');
  }
  return requestSgp(integration.app, decryptSecret(integration.encryptedToken), path, fields);
}

function getSgpIntegration(tenant) {
  const integration = tenant.integrations?.sgp;
  if (!integration) {
    return {
      provider: 'sgp',
      apiUrl: SGP_API_URL,
      configured: false,
      status: 'not_configured',
      app: '',
      lastCheckedAt: null
    };
  }
  return {
    provider: 'sgp',
    apiUrl: SGP_API_URL,
    configured: Boolean(integration.encryptedToken && integration.app),
    status: integration.status || 'configured',
    app: integration.app,
    lastCheckedAt: integration.lastCheckedAt || null
  };
}

module.exports = {
  SgpIntegrationError,
  decryptSecret,
  encryptSecret,
  getSgpIntegration,
  isEncryptionKeyConfigured,
  requestSgpForTenant,
  testSgpConnection
};
