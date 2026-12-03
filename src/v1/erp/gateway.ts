import { sgpAdapter } from './sgpAdapter.js';
import { ErpAdapterError, type ErpAdapter } from './types.js';

const adapters = new Map<string, ErpAdapter>([[sgpAdapter.provider, sgpAdapter]]);

export function getErpAdapter(provider: string): ErpAdapter {
  const adapter = provider === 'sgp' ? adapters.get(provider) : undefined;
  if (!adapter) throw new ErpAdapterError('ERP_PROVIDER_UNSUPPORTED', 'The requested ERP provider is not supported.', 400);
  return adapter;
}
