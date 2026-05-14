import api from './api';

export interface ClientErrorReport {
  id: string;
  tenantId: string | null;
  funcionarioEmail: string | null;
  funcionarioNome: string | null;
  role: string | null;
  supportTicketId: string | null;
  route: string | null;
  url: string | null;
  message: string;
  stack: string | null;
  component: string | null;
  severity: string;
  errorType: string | null;
  source: string | null;
  frontendTraceId: string | null;
  requestId: string | null;
  apiStatusCode: number | null;
  apiUrl: string | null;
  apiMethod: string | null;
  browser: string | null;
  os: string | null;
  occurrenceCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  createdAt: string;
}

export interface ListErrorsFilters {
  tenantId?: string;
  severity?: string;
  route?: string;
  frontendTraceId?: string;
  supportTicketId?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface ListErrorsResult {
  data: ClientErrorReport[];
  total: number;
  page: number;
  limit: number;
}

const superAdminClientErrorService = {
  async listErrors(filters: ListErrorsFilters = {}): Promise<ListErrorsResult> {
    const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined && v !== ''));
    const res = await api.get<ListErrorsResult>('/super-admin/client-errors', { params });
    return res.data;
  },

  async getError(id: string): Promise<ClientErrorReport> {
    const res = await api.get<ClientErrorReport>(`/super-admin/client-errors/${id}`);
    return res.data;
  },

  async listErrorsByTenant(tenantId: string, filters: ListErrorsFilters = {}): Promise<ListErrorsResult> {
    const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined && v !== ''));
    const res = await api.get<ListErrorsResult>(`/super-admin/tenants/${tenantId}/client-errors`, { params });
    return res.data;
  },

  async linkErrorToTicket(errorId: string, ticketId: string): Promise<ClientErrorReport> {
    const res = await api.post<ClientErrorReport>(`/super-admin/client-errors/${errorId}/link-ticket`, { ticketId });
    return res.data;
  },

  async getRelatedErrors(ticketId: string): Promise<ClientErrorReport[]> {
    const res = await api.get<ClientErrorReport[]>(`/super-admin/support/tickets/${ticketId}/related-client-errors`);
    return res.data;
  },
};

export default superAdminClientErrorService;

export const SEVERITY_COLORS: Record<string, string> = {
  info: 'bg-blue-100 text-blue-700',
  warning: 'bg-amber-100 text-amber-800',
  error: 'bg-red-100 text-red-800',
  critical: 'bg-red-200 text-red-900 font-semibold',
};

export const SEVERITY_LABELS: Record<string, string> = {
  info: 'Info',
  warning: 'Aviso',
  error: 'Erro',
  critical: 'Crítico',
};

export const SOURCE_LABELS: Record<string, string> = {
  'window.onerror': 'JS Global',
  unhandledrejection: 'Promise',
  'react-error-boundary': 'React',
  api: 'API',
  manual: 'Manual',
};
