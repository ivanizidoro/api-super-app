const SGP_API_BASE_URL = 'https://api.sgp.net.br';
const SGP_COMPANIES_PATH = '/api/ura/empresas/';
const SGP_API_URL = `${SGP_API_BASE_URL}${SGP_COMPANIES_PATH}`;
const MAX_SGP_RESPONSE_BYTES = 1_000_000;

function normalizeSgpServerUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) {
    throw new SgpIntegrationError('SGP_SERVER_URL_INVALID', 'Informe uma URL HTTPS válida para o servidor do SGP.', 400);
  }
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new SgpIntegrationError('SGP_SERVER_URL_INVALID', 'Informe uma URL HTTPS válida para o servidor do SGP.', 400);
  }
  const hostname = url.hostname.toLowerCase();
  if (
    url.protocol !== 'https:'
    || !hostname
    || url.username
    || url.password
    || url.search
    || url.hash
    || url.port
    || hostname === 'localhost'
    || hostname.endsWith('.localhost')
    || hostname.endsWith('.local')
    || hostname.endsWith('.internal')
    || (hostname !== 'sgp.net.br' && !hostname.endsWith('.sgp.net.br'))
    || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)
    || hostname.includes(':')
  ) {
    throw new SgpIntegrationError('SGP_SERVER_URL_INVALID', 'Use uma URL HTTPS do domínio sgp.net.br, sem credenciais, parâmetros ou porta personalizada.', 400);
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

class SgpIntegrationError extends Error {
  constructor(code, message, statusCode = 502) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

async function testSgpConnection({ app, token, server = SGP_API_BASE_URL }) {
  const companies = await requestSgp(app, token, SGP_COMPANIES_PATH, {}, server);
  if (!Array.isArray(companies) || !companies.some((company) => company && company.id !== undefined)) {
    throw new SgpIntegrationError('SGP_RESPONSE_INVALID', 'A API SGP respondeu, mas não retornou empresas acessíveis para este token e app.');
  }
}

async function requestSgp(app, token, path, fields = {}, server = SGP_API_BASE_URL) {
  return requestSgpForm(path, { ...fields, app, token }, server);
}

async function requestSgpCentral(path, fields, server = SGP_API_BASE_URL) {
  return requestSgpForm(path, fields, server);
}

async function requestSgpForm(path, fields, server) {
  const baseUrl = normalizeSgpServerUrl(server);
  let response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields),
      signal: AbortSignal.timeout(10000),
      redirect: 'error'
    });
  } catch (error) {
    if (error?.name === 'TimeoutError') {
      throw new SgpIntegrationError('SGP_TIMEOUT', 'A API SGP demorou mais de 10 segundos para responder.', 504);
    }
    throw new SgpIntegrationError('SGP_UNAVAILABLE', 'Não foi possível alcançar a API SGP. Verifique a conexão de rede do servidor.');
  }

  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_SGP_RESPONSE_BYTES) {
    throw new SgpIntegrationError('SGP_RESPONSE_TOO_LARGE', 'A resposta do SGP excedeu o tamanho permitido.');
  }
  let body;
  try {
    body = await response.text();
  } catch {
    throw new SgpIntegrationError('SGP_RESPONSE_INVALID', 'A resposta do SGP não pôde ser lida.');
  }
  if (Buffer.byteLength(body, 'utf8') > MAX_SGP_RESPONSE_BYTES) {
    throw new SgpIntegrationError('SGP_RESPONSE_TOO_LARGE', 'A resposta do SGP excedeu o tamanho permitido.');
  }
  let result;
  try {
    result = JSON.parse(body);
  } catch {
    throw new SgpIntegrationError('SGP_RESPONSE_INVALID', 'A API SGP retornou uma resposta inválida.');
  }
  const apiError = result && typeof result === 'object' && (
    result.error || result.erro || result.detail || result.success === false || result.status === false
  );
  if (!response.ok || apiError) {
    throw new SgpIntegrationError('SGP_CREDENTIALS_REJECTED', `A API SGP recusou ou não reconheceu a solicitação (HTTP ${response.status}). Verifique as credenciais, os IDs e as permissões.`);
  }
  if (!result || typeof result !== 'object') {
    throw new SgpIntegrationError('SGP_RESPONSE_INVALID', 'A API SGP retornou uma resposta em formato inesperado.');
  }
  return result;
}

module.exports = {
  SGP_API_URL,
  SgpIntegrationError,
  normalizeSgpServerUrl,
  requestSgp,
  requestSgpCentral,
  testSgpConnection
};
