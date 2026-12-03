import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import sgpProtocol from '../../sgpProtocol.cjs';
import type { SgpCredentials } from './types.js';

export type EncryptedCredentials = {
  version: 1;
  algorithm: 'aes-256-gcm';
  iv: string;
  authTag: string;
  ciphertext: string;
};

export type SgpCentralCredentials = {
  cpfcnpj: string;
  password: string;
};

export class CredentialEncryptionError extends Error {
  constructor(readonly code: 'ERP_ENCRYPTION_KEY_INVALID' | 'ERP_CREDENTIALS_INVALID') {
    super(code === 'ERP_ENCRYPTION_KEY_INVALID'
      ? 'ERP credential encryption is not configured correctly.'
      : 'The stored ERP credentials could not be decrypted.');
    this.name = 'CredentialEncryptionError';
  }
}

function getEncryptionKey() {
  const value = process.env.INTEGRATION_ENCRYPTION_KEY || '';
  if (!/^[\da-f]{64}$/i.test(value)) throw new CredentialEncryptionError('ERP_ENCRYPTION_KEY_INVALID');
  return Buffer.from(value, 'hex');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function encryptValue(value: unknown): EncryptedCredentials {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(value), 'utf8'),
    cipher.final()
  ]);
  return {
    version: 1,
    algorithm: 'aes-256-gcm',
    iv: iv.toString('hex'),
    authTag: cipher.getAuthTag().toString('hex'),
    ciphertext: ciphertext.toString('hex')
  };
}

export function encryptCredentials(credentials: SgpCredentials): EncryptedCredentials {
  return encryptValue(credentials);
}

export function encryptSgpCentralCredentials(credentials: SgpCentralCredentials): EncryptedCredentials {
  return encryptValue(credentials);
}

function isEncryptedCredentials(value: unknown): value is EncryptedCredentials {
  return isRecord(value)
    && value.version === 1
    && value.algorithm === 'aes-256-gcm'
    && typeof value.iv === 'string'
    && /^[\da-f]{24}$/i.test(value.iv)
    && typeof value.authTag === 'string'
    && /^[\da-f]{32}$/i.test(value.authTag)
    && typeof value.ciphertext === 'string'
    && /^[\da-f]+$/i.test(value.ciphertext)
    && value.ciphertext.length > 0
    && value.ciphertext.length % 2 === 0;
}

export function decryptCredentials(value: unknown): SgpCredentials {
  if (!isEncryptedCredentials(value)) throw new CredentialEncryptionError('ERP_CREDENTIALS_INVALID');

  try {
    const decipher = createDecipheriv('aes-256-gcm', getEncryptionKey(), Buffer.from(value.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(value.authTag, 'hex'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(value.ciphertext, 'hex')),
      decipher.final()
    ]).toString('utf8');
    const credentials: unknown = JSON.parse(plaintext);
    if (
      !isRecord(credentials)
      || typeof credentials.app !== 'string' || !credentials.app
      || typeof credentials.token !== 'string' || !credentials.token
    ) {
      throw new CredentialEncryptionError('ERP_CREDENTIALS_INVALID');
    }
    return {
      server: typeof credentials.server === 'string'
        ? sgpProtocol.normalizeSgpServerUrl(credentials.server)
        : 'https://api.sgp.net.br',
      app: credentials.app,
      token: credentials.token
    };
  } catch (error) {
    if (error instanceof CredentialEncryptionError) throw error;
    throw new CredentialEncryptionError('ERP_CREDENTIALS_INVALID');
  }
}

export function decryptSgpCentralCredentials(value: unknown): SgpCentralCredentials {
  if (!isEncryptedCredentials(value)) throw new CredentialEncryptionError('ERP_CREDENTIALS_INVALID');

  try {
    const decipher = createDecipheriv('aes-256-gcm', getEncryptionKey(), Buffer.from(value.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(value.authTag, 'hex'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(value.ciphertext, 'hex')),
      decipher.final()
    ]).toString('utf8');
    const credentials: unknown = JSON.parse(plaintext);
    if (
      !isRecord(credentials)
      || typeof credentials.cpfcnpj !== 'string'
      || !/^\d{11}(\d{3})?$/.test(credentials.cpfcnpj)
      || typeof credentials.password !== 'string'
      || !credentials.password
    ) {
      throw new CredentialEncryptionError('ERP_CREDENTIALS_INVALID');
    }
    return { cpfcnpj: credentials.cpfcnpj, password: credentials.password };
  } catch (error) {
    if (error instanceof CredentialEncryptionError) throw error;
    throw new CredentialEncryptionError('ERP_CREDENTIALS_INVALID');
  }
}
