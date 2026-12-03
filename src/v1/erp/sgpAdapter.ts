import sgpProtocol from '../../sgpProtocol.cjs';
import sgpClientService from '../../sgpClientService.cjs';
import type { ErpAdapter, SgpCredentials } from './types.js';
import type { SgpCentralCredentials } from './credentialEncryption.js';
import { ErpAdapterError } from './types.js';

export const sgpAdapter: ErpAdapter = {
  provider: 'sgp',
  async testConnection(credentials: SgpCredentials) {
    try {
      await sgpProtocol.testSgpConnection(credentials);
    } catch (error) {
      if (error instanceof sgpProtocol.SgpIntegrationError) {
        throw new ErpAdapterError(error.code, error.message, error.statusCode);
      }
      throw new ErpAdapterError('SGP_CONNECTION_FAILED', 'The SGP connection test failed.');
    }
  },
  createCustomerService(credentials: SgpCredentials, centralCredentials?: SgpCentralCredentials | null) {
    return sgpClientService.createSgpClientService(
      async (_tenant, path, fields) => {
        try {
          return await sgpProtocol.requestSgp(credentials.app, credentials.token, path, fields, credentials.server);
        } catch (error) {
          if (error instanceof sgpProtocol.SgpIntegrationError) {
            throw new ErpAdapterError(error.code, error.message, error.statusCode);
          }
          throw error;
        }
      },
      async (_tenant, path, fields, centralCredentials) => {
        try {
          return await sgpProtocol.requestSgpCentral(path, {
            ...fields,
            cpfcnpj: centralCredentials.cpfcnpj,
            senha: centralCredentials.password
          }, credentials.server);
        } catch (error) {
          if (error instanceof sgpProtocol.SgpIntegrationError) {
            throw new ErpAdapterError(error.code, error.message, error.statusCode);
          }
          throw error;
        }
      },
      credentials.server,
      centralCredentials
    );
  }
};
