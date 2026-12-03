declare class SgpIntegrationError extends Error {
  code: string;
  statusCode: number;
}

declare const sgpProtocol: {
  SGP_API_URL: string;
  SgpIntegrationError: typeof SgpIntegrationError;
  normalizeSgpServerUrl(value: string): string;
  requestSgp(app: string, token: string, path: string, fields?: Record<string, string>, server?: string): Promise<unknown>;
  requestSgpCentral(path: string, fields: Record<string, string>, server?: string): Promise<unknown>;
  testSgpConnection(credentials: { app: string; token: string; server?: string }): Promise<void>;
};

export = sgpProtocol;
