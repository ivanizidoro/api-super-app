import sgpClientService from '../../sgpClientService.cjs';
import sgpProtocol from '../../sgpProtocol.cjs';
import type { ErpAdapter, SgpCredentials } from './types.js';
import { ErpAdapterError } from './types.js';

const SGP_COMPANIES_URL = 'https://api.sgp.net.br/api/ura/empresas/';
const MAX_RESPONSE_BYTES = 1_000_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function containsApiError(value: unknown) {
  if (!isRecord(value)) return false;
  return Boolean(value.error || value.erro || value.detail || value.success === false || value.status === false);
}

async function requestCompanies(credentials: SgpCredentials) {
  let response: Response;
  try {
    response = await fetch(SGP_COMPANIES_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(credentials),
      signal: AbortSignal.timeout(10_000)
    });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new ErpAdapterError('SGP_TIMEOUT', 'The SGP connection check timed out.', 504);
    }
    throw new ErpAdapterError('SGP_UNAVAILABLE', 'The SGP service could not be reached.', 502);
  }

  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
    throw new ErpAdapterError('SGP_RESPONSE_TOO_LARGE', 'The SGP response exceeded the allowed size.');
  }

  let body: string;
  try {
    body = await response.text();
  } catch {
    throw new ErpAdapterError('SGP_RESPONSE_INVALID', 'The SGP response could not be read.');
  }
  if (Buffer.byteLength(body, 'utf8') > MAX_RESPONSE_BYTES) {
    throw new ErpAdapterError('SGP_RESPONSE_TOO_LARGE', 'The SGP response exceeded the allowed size.');
  }

  let result: unknown;
  try {
    result = JSON.parse(body);
  } catch {
    throw new ErpAdapterError('SGP_RESPONSE_INVALID', 'The SGP returned an invalid response.');
  }
  if (!response.ok || containsApiError(result)) {
    throw new ErpAdapterError('SGP_CREDENTIALS_REJECTED', 'The SGP rejected the credentials or application identifier.');
  }
  if (!Array.isArray(result) || !result.some((company) => isRecord(company) && company.id !== undefined)) {
    throw new ErpAdapterError('SGP_RESPONSE_INVALID', 'The SGP response did not contain accessible companies.');
  }
}

export const sgpAdapter: ErpAdapter = {
  provider: 'sgp',
  testConnection(credentials) {
    return requestCompanies(credentials);
  },
  createCustomerService(credentials) {
    return sgpClientService.createSgpClientService(async (_tenant, path, fields) => {
      try {
        return await sgpProtocol.requestSgp(credentials.app, credentials.token, path, fields);
      } catch (error) {
        if (error instanceof sgpProtocol.SgpIntegrationError) {
          throw new ErpAdapterError(error.code, error.message, error.statusCode);
        }
        throw error;
      }
    });
  }
};
