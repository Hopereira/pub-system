import api from './api';

export interface AuditLogItem {
  id: string;
  tenantId: string | null;
  action: string;
  entityName: string;
  entityId: string | null;
  funcionarioEmail: string | null;
  actorId: string | null;
  oldData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  endpoint: string | null;
  method: string | null;
  description: string | null;
  reason: string | null;
  requestId: string | null;
  severity: string;
  source: string | null;
  createdAt: string;
}

export interface AuditLogListResult {
  items: AuditLogItem[];
  total: number;
  page: number;
  limit: number;
}

export interface AuditLogFilters {
  tenantId?: string;
  actorEmail?: string;
  action?: string;
  entityName?: string;
  entityId?: string;
  severity?: string;
  source?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}

function buildQuery(filters: AuditLogFilters): string {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
  });
  const q = params.toString();
  return q ? `?${q}` : '';
}

const superAdminAuditService = {
  async listAuditLogs(filters: AuditLogFilters = {}): Promise<AuditLogListResult> {
    const { data } = await api.get(`/super-admin/audit-logs${buildQuery(filters)}`);
    return data;
  },

  async getAuditLog(id: string): Promise<AuditLogItem> {
    const { data } = await api.get(`/super-admin/audit-logs/${id}`);
    return data;
  },

  async listTenantAuditLogs(tenantId: string, filters: Omit<AuditLogFilters, 'tenantId'> = {}): Promise<AuditLogListResult> {
    const { data } = await api.get(`/super-admin/tenants/${tenantId}/audit-logs${buildQuery(filters)}`);
    return data;
  },
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  CREATE: 'Criação',
  UPDATE: 'Atualização',
  DELETE: 'Exclusão',
  LOGIN: 'Login',
  LOGOUT: 'Logout',
  LOGIN_FAILED: 'Falha no login',
  PASSWORD_CHANGE: 'Troca de senha',
  PERMISSION_CHANGE: 'Permissão alterada',
  EXPORT: 'Exportação',
  IMPORT: 'Importação',
  ACCESS_DENIED: 'Acesso negado',
  TENANT_SUSPENDED: 'Tenant suspenso',
  TENANT_REACTIVATED: 'Tenant reativado',
  TENANT_PLAN_CHANGED: 'Plano alterado',
  TENANT_SOFT_DELETED: 'Tenant desativado',
  TENANT_HARD_DELETE_REQUESTED: 'Hard delete solicitado',
  TENANT_HARD_DELETED: 'Hard delete executado',
  TENANT_HARD_DELETE_BLOCKED: 'Hard delete bloqueado',
  TENANT_HARD_DELETE_FAILED: 'Hard delete falhou',
  TENANT_UPDATED: 'Tenant atualizado',
  TENANT_CREATED: 'Tenant criado',
  EMPRESA_UPDATED: 'Empresa atualizada',
  ADMIN_PASSWORD_RESET: 'Senha do admin resetada',
  PASSWORD_LINK_GENERATED: 'Link de senha gerado',
  WELCOME_EMAIL_RESENT: 'E-mail de boas-vindas reenviado',
  PAYMENT_GATEWAY_UPDATED: 'Gateway de pagamento atualizado',
  PLAN_CREATED: 'Plano criado',
  PLAN_UPDATED: 'Plano atualizado',
  PLAN_DEACTIVATED: 'Plano desativado',
  PLAN_FEATURE_CHANGED: 'Feature de plano alterada',
  SUPPORT_TICKET_STATUS_CHANGED: 'Status de ticket alterado',
  SUPPORT_TICKET_INTERNAL_COMMENT: 'Nota interna adicionada',
  CLIENT_ERROR_LINKED: 'Erro frontend vinculado',
  MANUAL_TIMELINE_NOTE: 'Nota manual adicionada',
};

export const AUDIT_SEVERITY_CONFIG: Record<string, { label: string; className: string }> = {
  info:     { label: 'Info',     className: 'bg-blue-100 text-blue-800' },
  success:  { label: 'Sucesso',  className: 'bg-green-100 text-green-800' },
  warning:  { label: 'Atenção',  className: 'bg-amber-100 text-amber-800' },
  error:    { label: 'Erro',     className: 'bg-red-100 text-red-800' },
  critical: { label: 'Crítico',  className: 'bg-purple-100 text-purple-800' },
};

export default superAdminAuditService;
