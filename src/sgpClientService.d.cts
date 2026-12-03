type SgpUserMapping = {
  sgpCustomerId?: string | null;
  sgpContractId?: string | null;
  sgpCentralCredentials?: { cpfcnpj: string; password: string } | null;
};

type SgpTenant = { id: string };
type SgpRequest = (
  tenant: unknown,
  path: string,
  fields?: Record<string, string>
) => Promise<unknown>;
type SgpCentralRequest = (
  tenant: unknown,
  path: string,
  fields: Record<string, string>,
  credentials: { cpfcnpj: string; password: string }
) => Promise<unknown>;

type SgpConnection = {
  tenantId: string;
  status: string;
  contractStatus: string;
  contractId: string;
  plan: string;
  planPrice: number | null;
  installationAddress: string | null;
  connectionType: string;
  pppoeLogin: string | null;
  syncAt: string;
  signal: string;
  uploadSpeed: string;
  downloadSpeed: string;
  uptime: string;
  ip: string;
};

type SgpPppoeStatus = {
  status: 'online' | 'offline' | 'unknown';
  statusMessage: string | null;
  ip: string;
};

type SgpInvoice = {
  id: string;
  description: string;
  dueDate: string;
  status: 'paid' | 'cancelled' | 'overdue' | 'pending';
  amount: number;
  paidAt: string | null;
};

type SgpBilling = {
  tenantId: string;
  accountStatus: string;
  currentBalance: number;
  nextDue: string | null;
  paymentMethod: string;
  pixKey: string;
  invoices: (SgpInvoice & {
    link: string | null;
    linhaDigitavel: string;
    pixCode: string;
  })[];
};

type SgpTicket = {
  id: string;
  title: string;
  category: string;
  priority: string;
  status: string;
  description: string;
  updatedAt: string;
  comments: { id: string; text: string; createdAt: string }[];
};

declare class SgpClientError extends Error {
  status: number;
  code: string;
}

declare const sgpClientService: {
  createSgpClientService(
    requestSgpForTenant: SgpRequest,
    requestSgpCentralForTenant: SgpCentralRequest,
    server: string,
    centralCredentials?: { cpfcnpj: string; password: string } | null
  ): {
    SgpClientError: typeof SgpClientError;
    getSgpContract(tenant: SgpTenant, user: SgpUserMapping): Promise<SgpConnection>;
    getSgpPppoeStatus(tenant: SgpTenant, username: string | null): Promise<SgpPppoeStatus>;
    getSgpBilling(tenant: SgpTenant, user: SgpUserMapping): Promise<SgpBilling>;
    getSgpTickets(tenant: SgpTenant, user: SgpUserMapping): Promise<SgpTicket[]>;
    createSgpTicket(
      tenant: SgpTenant,
      user: SgpUserMapping,
      input: { title: string; description: string; priority: string }
    ): Promise<SgpTicket>;
  };
};

export = sgpClientService;
