import api from './api';

export interface TenantTimelineEvent {
  id: string;
  tenantId: string;
  type: string;
  severity: 'info' | 'success' | 'warning' | 'error' | 'critical';
  title: string;
  description: string | null;
  actorType: string | null;
  actorId: string | null;
  actorEmail: string | null;
  actorName: string | null;
  source: string | null;
  sourceId: string | null;
  sourceRoute: string | null;
  requestId: string | null;
  frontendTraceId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface TimelineListResult {
  items: TenantTimelineEvent[];
  total: number;
  page: number;
  limit: number;
}

export interface ListTimelineFilters {
  type?: string;
  severity?: string;
  source?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface AddManualNoteDto {
  title: string;
  description?: string;
  severity?: 'info' | 'success' | 'warning' | 'error' | 'critical';
}

export const SEVERITY_COLORS: Record<string, string> = {
  info: 'bg-blue-100 text-blue-700',
  success: 'bg-green-100 text-green-700',
  warning: 'bg-amber-100 text-amber-700',
  error: 'bg-red-100 text-red-700',
  critical: 'bg-purple-100 text-purple-700',
};

export const SEVERITY_LABELS: Record<string, string> = {
  info: 'Info',
  success: 'Sucesso',
  warning: 'Atenção',
  error: 'Erro',
  critical: 'Crítico',
};

export const EVENT_TYPE_LABELS: Record<string, string> = {
  tenant_created: 'Tenant criado',
  tenant_updated: 'Tenant atualizado',
  tenant_suspended: 'Tenant suspenso',
  tenant_reactivated: 'Tenant reativado',
  tenant_plan_changed: 'Plano alterado',
  tenant_soft_deleted: 'Tenant desativado',
  tenant_hard_delete_requested: 'Hard delete solicitado',
  tenant_hard_deleted: 'Hard delete executado',
  tenant_hard_delete_completed: 'Hard delete concluído',
  admin_password_reset: 'Senha do admin resetada',
  password_link_generated: 'Link de senha gerado',
  welcome_email_resent: 'E-mail de boas-vindas reenviado',
  empresa_updated: 'Empresa atualizada',
  support_ticket_created: 'Ticket criado',
  support_ticket_updated: 'Ticket atualizado',
  support_ticket_commented: 'Ticket comentado',
  support_ticket_resolved: 'Ticket resolvido',
  support_ticket_closed: 'Ticket fechado',
  client_error_reported: 'Erro frontend registrado',
  client_error_linked_to_ticket: 'Erro vinculado a ticket',
  payment_failed: 'Pagamento falhou',
  payment_succeeded: 'Pagamento aprovado',
  payment_status_changed: 'Status de pagamento alterado',
  backup_warning: 'Alerta de backup',
  backup_failed: 'Backup falhou',
  backup_completed: 'Backup concluído',
  manual_note: 'Nota manual',
};

const tenantTimelineService = {
  async listTenantTimeline(tenantId: string, filters: ListTimelineFilters = {}): Promise<TimelineListResult> {
    const params = new URLSearchParams();
    if (filters.type) params.set('type', filters.type);
    if (filters.severity) params.set('severity', filters.severity);
    if (filters.source) params.set('source', filters.source);
    if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
    if (filters.dateTo) params.set('dateTo', filters.dateTo);
    if (filters.search) params.set('search', filters.search);
    if (filters.page) params.set('page', String(filters.page));
    if (filters.limit) params.set('limit', String(filters.limit));
    const qs = params.toString();
    const response = await api.get(`/super-admin/tenants/${tenantId}/timeline${qs ? `?${qs}` : ''}`);
    return response.data;
  },

  async addManualNote(tenantId: string, data: AddManualNoteDto): Promise<TenantTimelineEvent> {
    const response = await api.post(`/super-admin/tenants/${tenantId}/timeline/manual-note`, data);
    return response.data;
  },
};

export default tenantTimelineService;
