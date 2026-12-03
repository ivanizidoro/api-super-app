import type sgpClientService from '../../sgpClientService.cjs';
import type { SgpCentralCredentials } from './credentialEncryption.js';

export type SgpCredentials = {
  server: string;
  app: string;
  token: string;
};

export type ErpProvider = 'sgp';
export type ErpCustomerService = ReturnType<typeof sgpClientService.createSgpClientService>;

export class ErpAdapterError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode: number = 502
  ) {
    super(message);
    this.name = 'ErpAdapterError';
  }
}

export interface ErpAdapter {
  readonly provider: ErpProvider;
  testConnection(credentials: SgpCredentials): Promise<void>;
  createCustomerService(credentials: SgpCredentials, centralCredentials?: SgpCentralCredentials | null): ErpCustomerService;
}
