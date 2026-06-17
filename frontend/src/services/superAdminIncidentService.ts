import api from './api';

// ─── Types ────────────────────────────────────────────────────────────────────

export type IncidentStatus = 'open' | 'investigating' | 'identified' | 'monitoring' | 'resolved' | 'closed' | 'cancelled';
export type IncidentSeverity = 'info' | 'low' | 'medium' | 'high' | 'critical';
export type IncidentService =
  | 'api' | 'database' | 'frontend' | 'websocket' | 'email' | 'backup'
  | 'payment' | 'storage' | 'cloudflare' | 'vercel' | 'support' | 'security' | 'tenant' | 'unknown';
export type ImpactScope =
  | 'GLOBAL' | 'MULTI_TENANT' | 'SINGLE_TENANT' | 'SINGLE_FEATURE' | 'SINGLE_ROUTE'
  | 'INFRASTRUCTURE' | 'FRONTEND_ONLY' | 'BACKEND_ONLY' | 'DEPLOY_RELATED'
  | 'BACKUP_ONLY' | 'PAYMENT_ONLY' | 'WEBSOCKET_ONLY' | 'UNKNOWN';

export interface IncidentEvent {
  id: string;
  incidentId: string;
  type: string;
  message: string;
  actorType: string | null;
  actorId: string | null;
  actorEmail: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface IncidentAffectedTenant {
  id: string;
  incidentId: string;
  tenantId: string;
  tenantName: string | null;
  tenantSlug: string | null;
  impact: string | null;
  createdAt: string;
}

export interface IncidentItem {
  id: string;
  title: string;
  description: string | null;
  severity: IncidentSeverity;
  status: IncidentStatus;
  service: IncidentService;
  source: string | null;
  sourceId: string | null;
  startedAt: string | null;
  detectedAt: string;
  resolvedAt: string | null;
  closedAt: string | null;
  createdById: string | null;
  createdByEmail: string | null;
  assignedToId: string | null;
  assignedToEmail: string | null;
  metadata: Record<string, unknown> | null;
  isPublic: boolean;
  publicTitle: string | null;
  publicMessage: string | null;
  publicStatus: string | null;
  publicStartedAt: string | null;
  publicResolvedAt: string | null;
  publishedAt: string | null;
  publishedByEmail: string | null;
  runbookSlug: string | null;
  recommendedAction: string | null;
  impactScope: ImpactScope | null;
  affectedRoutes: string[] | null;
  affectedServices: string[] | null;
  firstSeenRelease: string | null;
  activeColor: string | null;
  activeCommit: string | null;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  events?: IncidentEvent[];
  affectedTenants?: IncidentAffectedTenant[];
  createdAt: string;
  updatedAt: string;
}

export interface IncidentListResult {
  items: IncidentItem[];
  total: number;
  page: number;
  limit: number;
}

export interface IncidentFilters {
  status?: IncidentStatus;
  statusIn?: IncidentStatus[];
  severity?: IncidentSeverity;
  service?: IncidentService;
  tenantId?: string;
  dateFrom?: string;
  dateTo?: string;
  impactScope?: ImpactScope;
  acknowledged?: boolean;
  source?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface AcknowledgeResult {
  incident: IncidentItem;
  alreadyAcknowledged: boolean;
  message: string;
}

export interface BulkIncidentActionResult {
  success: boolean;
  action: 'ack' | 'resolve' | 'close';
  requested: number;
  affected: number;
  skipped: number;
  ids: string[];
  message: string;
}

export interface ConvertFromErrorResult {
  incident: IncidentItem;
  created: boolean;
  message: string;
}

export interface ServiceHealth {
  service: string;
  status: 'ok' | 'degraded' | 'down' | 'unknown';
  message: string;
  latencyMs?: number;
  restoreTestStatus?: string;
}

export interface PlatformHealth {
  overallStatus: 'ok' | 'degraded' | 'down' | 'unknown';
  checkedAt: string;
  services: ServiceHealth[];
  openIncidents: number;
  criticalClientErrorsLastHour: number;
  criticalTicketsOpen: number;
}

export interface CreateIncidentData {
  title: string;
  description?: string;
  severity?: IncidentSeverity;
  service?: IncidentService;
  source?: string;
  sourceId?: string;
  startedAt?: string;
  metadata?: Record<string, unknown>;
}

export interface UpdateIncidentData {
  title?: string;
  description?: string;
  severity?: IncidentSeverity;
  status?: IncidentStatus;
  service?: IncidentService;
  assignedToEmail?: string;
  metadata?: Record<string, unknown>;
}

export type PublicIncidentStatus = 'investigating' | 'identified' | 'monitoring' | 'resolved';

export interface PublishIncidentData {
  isPublic: boolean;
  publicTitle?: string;
  publicMessage?: string;
  publicStatus?: PublicIncidentStatus;
}

// ─── Labels ───────────────────────────────────────────────────────────────────

export const INCIDENT_STATUS_CONFIG: Record<IncidentStatus, { label: string; className: string }> = {
  open:          { label: 'Aberto',             className: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200' },
  investigating: { label: 'Investigando',        className: 'bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200' },
  identified:    { label: 'Causa identificada',  className: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200' },
  monitoring:    { label: 'Monitorando',          className: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200' },
  resolved:      { label: 'Resolvido',            className: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200' },
  closed:        { label: 'Fechado',              className: 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300' },
  cancelled:     { label: 'Cancelado',            className: 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400' },
};

export const INCIDENT_SEVERITY_CONFIG: Record<IncidentSeverity, { label: string; className: string }> = {
  info:     { label: 'Informação', className: 'bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300' },
  low:      { label: 'Baixa',      className: 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300' },
  medium:   { label: 'Média',      className: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900 dark:text-yellow-300' },
  high:     { label: 'Alta',       className: 'bg-orange-100 text-orange-700 dark:bg-orange-900 dark:text-orange-300' },
  critical: { label: 'Crítica',    className: 'bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300' },
};

export const INCIDENT_SERVICE_LABELS: Record<IncidentService, string> = {
  api:        'API',
  database:   'Banco de dados',
  frontend:   'Frontend',
  websocket:  'WebSocket',
  email:      'E-mail',
  backup:     'Backup',
  payment:    'Pagamento',
  storage:    'Armazenamento',
  cloudflare: 'Cloudflare',
  vercel:     'Vercel',
  support:    'Suporte',
  security:   'Segurança',
  tenant:     'Tenant',
  unknown:    'Desconhecido',
};

export const IMPACT_SCOPE_CONFIG: Record<ImpactScope, { label: string; className: string }> = {
  GLOBAL:          { label: 'Global',          className: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200' },
  MULTI_TENANT:    { label: 'Multi-Tenant',    className: 'bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200' },
  SINGLE_TENANT:   { label: 'Tenant único',    className: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200' },
  SINGLE_FEATURE:  { label: 'Funcionalidade',  className: 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200' },
  SINGLE_ROUTE:    { label: 'Rota isolada',    className: 'bg-purple-100 text-purple-700 dark:bg-purple-900 dark:text-purple-200' },
  INFRASTRUCTURE:  { label: 'Infraestrutura',  className: 'bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300' },
  FRONTEND_ONLY:   { label: 'Frontend',        className: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200' },
  BACKEND_ONLY:    { label: 'Backend',         className: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900 dark:text-indigo-200' },
  DEPLOY_RELATED:  { label: 'Deploy',          className: 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200' },
  BACKUP_ONLY:     { label: 'Backup',          className: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300' },
  PAYMENT_ONLY:    { label: 'Pagamentos',      className: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200' },
  WEBSOCKET_ONLY:  { label: 'WebSocket',       className: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-900 dark:text-cyan-200' },
  UNKNOWN:         { label: 'Desconhecido',    className: 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400' },
};

export const PLATFORM_HEALTH_STATUS_CONFIG: Record<PlatformHealth['overallStatus'], { label: string; className: string }> = {
  ok:       { label: 'Operacional',  className: 'text-green-600 dark:text-green-400' },
  degraded: { label: 'Degradado',    className: 'text-yellow-600 dark:text-yellow-400' },
  down:     { label: 'Indisponível', className: 'text-red-600 dark:text-red-400' },
  unknown:  { label: 'Desconhecido', className: 'text-gray-500 dark:text-gray-400' },
};

// ─── Service ──────────────────────────────────────────────────────────────────

function buildQuery(filters: IncidentFilters): string {
  const params = new URLSearchParams();
  if (filters.statusIn && filters.statusIn.length > 0) params.set('statusIn', filters.statusIn.join(','));
  else if (filters.status) params.set('status', filters.status);
  if (filters.severity) params.set('severity', filters.severity);
  if (filters.service) params.set('service', filters.service);
  if (filters.tenantId) params.set('tenantId', filters.tenantId);
  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) params.set('dateTo', filters.dateTo);
  if (filters.impactScope) params.set('impactScope', filters.impactScope);
  if (filters.acknowledged !== undefined) params.set('acknowledged', String(filters.acknowledged));
  if (filters.source) params.set('source', filters.source);
  if (filters.search) params.set('search', filters.search);
  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

const superAdminIncidentService = {
  getPlatformHealth: async (): Promise<PlatformHealth> => {
    const res = await api.get('/super-admin/platform-health');
    return res.data;
  },

  listIncidents: async (filters: IncidentFilters = {}): Promise<IncidentListResult> => {
    const res = await api.get(`/super-admin/incidents${buildQuery(filters)}`);
    return res.data;
  },

  getIncident: async (id: string): Promise<IncidentItem> => {
    const res = await api.get(`/super-admin/incidents/${id}`);
    return res.data;
  },

  createIncident: async (data: CreateIncidentData): Promise<IncidentItem> => {
    const res = await api.post('/super-admin/incidents', data);
    return res.data;
  },

  updateIncident: async (id: string, data: UpdateIncidentData): Promise<IncidentItem> => {
    const res = await api.patch(`/super-admin/incidents/${id}`, data);
    return res.data;
  },

  addIncidentEvent: async (id: string, data: { type: string; message: string; metadata?: Record<string, unknown> }): Promise<IncidentEvent> => {
    const res = await api.post(`/super-admin/incidents/${id}/events`, data);
    return res.data;
  },

  resolveIncident: async (id: string, reason?: string): Promise<IncidentItem> => {
    const res = await api.post(`/super-admin/incidents/${id}/resolve`, { reason });
    return res.data;
  },

  closeIncident: async (id: string, reason?: string): Promise<IncidentItem> => {
    const res = await api.post(`/super-admin/incidents/${id}/close`, { reason });
    return res.data;
  },

  bulkAcknowledge: async (ids: string[], reason?: string): Promise<BulkIncidentActionResult> => {
    const res = await api.post('/super-admin/incidents/bulk/ack', { ids, reason });
    return res.data;
  },

  bulkResolve: async (ids: string[], reason?: string): Promise<BulkIncidentActionResult> => {
    const res = await api.post('/super-admin/incidents/bulk/resolve', { ids, reason });
    return res.data;
  },

  bulkClose: async (ids: string[], reason?: string): Promise<BulkIncidentActionResult> => {
    const res = await api.post('/super-admin/incidents/bulk/close', { ids, reason });
    return res.data;
  },

  addAffectedTenant: async (
    id: string,
    tenantId: string,
    impact?: string,
    tenantName?: string,
    tenantSlug?: string,
  ): Promise<IncidentAffectedTenant> => {
    const res = await api.post(`/super-admin/incidents/${id}/affected-tenants`, { tenantId, impact, tenantName, tenantSlug });
    return res.data;
  },

  removeAffectedTenant: async (id: string, tenantId: string): Promise<void> => {
    await api.delete(`/super-admin/incidents/${id}/affected-tenants/${tenantId}`);
  },

  publishIncident: async (id: string, data: PublishIncidentData): Promise<IncidentItem> => {
    const res = await api.patch(`/super-admin/incidents/${id}/publish`, data);
    return res.data;
  },

  acknowledgeIncident: async (id: string): Promise<AcknowledgeResult> => {
    const res = await api.post(`/super-admin/incidents/${id}/acknowledge`);
    return res.data;
  },

  createFromClientError: async (clientErrorId: string): Promise<ConvertFromErrorResult> => {
    const res = await api.post(`/super-admin/incidents/from-client-error/${clientErrorId}`);
    return res.data;
  },
};

export default superAdminIncidentService;
