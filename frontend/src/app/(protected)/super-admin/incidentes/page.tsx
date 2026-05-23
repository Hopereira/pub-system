'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  AlertTriangle, CheckCircle, XCircle, Clock, RefreshCw, Plus, ChevronDown, ChevronUp,
  Activity, Shield, Database, Zap, Mail, HardDrive, CreditCard, Cloud, Server,
  Wifi, Lock, Users, HelpCircle, Filter, Search, X, Eye, Globe, EyeOff,
} from 'lucide-react';
import superAdminIncidentService, {
  IncidentItem, IncidentFilters, PlatformHealth, IncidentStatus, IncidentSeverity, IncidentService,
  INCIDENT_STATUS_CONFIG, INCIDENT_SEVERITY_CONFIG, INCIDENT_SERVICE_LABELS, PLATFORM_HEALTH_STATUS_CONFIG,
  CreateIncidentData, PublicIncidentStatus,
} from '@/services/superAdminIncidentService';

// ─── Constants ───────────────────────────────────────────────────────────────

const STATUS_OPTIONS: IncidentStatus[] = ['open', 'investigating', 'identified', 'monitoring', 'resolved', 'closed', 'cancelled'];
const SEVERITY_OPTIONS: IncidentSeverity[] = ['info', 'low', 'medium', 'high', 'critical'];
const SERVICE_OPTIONS: IncidentService[] = [
  'api', 'database', 'frontend', 'websocket', 'email', 'backup',
  'payment', 'storage', 'cloudflare', 'vercel', 'support', 'security', 'tenant', 'unknown',
];

const SERVICE_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  api: Server, database: Database, frontend: Activity, websocket: Wifi,
  email: Mail, backup: HardDrive, payment: CreditCard, storage: HardDrive,
  cloudflare: Cloud, vercel: Cloud, support: HelpCircle, security: Lock,
  tenant: Users, unknown: HelpCircle,
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function ServiceIcon({ service, className }: { service: string; className?: string }) {
  const Icon = SERVICE_ICON[service] ?? HelpCircle;
  return <Icon className={className} />;
}

function StatusBadge({ status }: { status: IncidentStatus }) {
  const cfg = INCIDENT_STATUS_CONFIG[status];
  return <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${cfg.className}`}>{cfg.label}</span>;
}

function SeverityBadge({ severity }: { severity: IncidentSeverity }) {
  const cfg = INCIDENT_SEVERITY_CONFIG[severity];
  return <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${cfg.className}`}>{cfg.label}</span>;
}

function HealthStatusDot({ status }: { status: 'ok' | 'degraded' | 'down' | 'unknown' }) {
  const colors = { ok: 'bg-green-500', degraded: 'bg-yellow-400', down: 'bg-red-500', unknown: 'bg-gray-400' };
  return <span className={`inline-block w-2.5 h-2.5 rounded-full ${colors[status]}`} />;
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function IncidentesPage() {
  const [health, setHealth] = useState<PlatformHealth | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);

  const [incidents, setIncidents] = useState<IncidentItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState<IncidentFilters>({ limit: 20 });
  const [search, setSearch] = useState('');

  const [selected, setSelected] = useState<IncidentItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState<Partial<CreateIncidentData>>({});
  const [createLoading, setCreateLoading] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [eventMessage, setEventMessage] = useState('');
  const [eventLoading, setEventLoading] = useState(false);

  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [showReasonModal, setShowReasonModal] = useState<{ type: 'resolve' | 'close'; incidentId: string } | null>(null);

  const [publishForm, setPublishForm] = useState<{ publicTitle: string; publicMessage: string; publicStatus: PublicIncidentStatus | '' }>({ publicTitle: '', publicMessage: '', publicStatus: '' });
  const [publishLoading, setPublishLoading] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    try {
      setHealthLoading(true);
      const h = await superAdminIncidentService.getPlatformHealth();
      setHealth(h);
    } catch {
      // silent
    } finally {
      setHealthLoading(false);
    }
  }, []);

  const loadIncidents = useCallback(async (p = 1, f: IncidentFilters = filters) => {
    try {
      setLoading(true);
      const result = await superAdminIncidentService.listIncidents({ ...f, search: search || undefined, page: p });
      setIncidents(result.items);
      setTotal(result.total);
      setPage(p);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, [filters, search]);

  useEffect(() => { loadHealth(); }, [loadHealth]);
  useEffect(() => { loadIncidents(1, filters); }, []);

  const openDetail = async (id: string) => {
    setDetailLoading(true);
    try {
      const inc = await superAdminIncidentService.getIncident(id);
      setSelected(inc);
    } catch {
      // silent
    } finally {
      setDetailLoading(false);
    }
  };

  const handleCreate = async () => {
    if (!createForm.title?.trim()) return;
    setCreateLoading(true);
    setCreateError(null);
    try {
      await superAdminIncidentService.createIncident({
        title: createForm.title,
        description: createForm.description,
        severity: createForm.severity ?? 'medium',
        service: createForm.service ?? 'unknown',
      });
      setShowCreate(false);
      setCreateForm({});
      await loadIncidents(1);
    } catch (e: any) {
      setCreateError(e?.response?.data?.message || 'Erro ao criar incidente');
    } finally {
      setCreateLoading(false);
    }
  };

  const handleAddEvent = async () => {
    if (!selected || !eventMessage.trim()) return;
    setEventLoading(true);
    try {
      await superAdminIncidentService.addIncidentEvent(selected.id, { type: 'update', message: eventMessage });
      setEventMessage('');
      const updated = await superAdminIncidentService.getIncident(selected.id);
      setSelected(updated);
    } catch {
      // silent
    } finally {
      setEventLoading(false);
    }
  };

  const handlePublish = async (isPublic: boolean) => {
    if (!selected) return;
    setPublishLoading(true);
    setPublishError(null);
    try {
      const updated = await superAdminIncidentService.publishIncident(selected.id, {
        isPublic,
        publicTitle: publishForm.publicTitle || undefined,
        publicMessage: publishForm.publicMessage || undefined,
        publicStatus: (publishForm.publicStatus as PublicIncidentStatus) || undefined,
      });
      setSelected(updated);
      if (isPublic) {
        setPublishForm({ publicTitle: '', publicMessage: '', publicStatus: '' });
      }
      await loadIncidents(page);
    } catch (e: any) {
      setPublishError(e?.response?.data?.message || 'Erro ao publicar incidente');
    } finally {
      setPublishLoading(false);
    }
  };

  const handleResolve = async () => {
    if (!showReasonModal) return;
    setActionLoading(showReasonModal.incidentId);
    try {
      const updated =
        showReasonModal.type === 'resolve'
          ? await superAdminIncidentService.resolveIncident(showReasonModal.incidentId, actionReason)
          : await superAdminIncidentService.closeIncident(showReasonModal.incidentId, actionReason);
      if (selected?.id === updated.id) setSelected(updated);
      setShowReasonModal(null);
      setActionReason('');
      await loadIncidents(page);
    } catch (e: any) {
      alert(e?.response?.data?.message || 'Erro');
    } finally {
      setActionLoading(null);
    }
  };

  const healthCfg = health ? PLATFORM_HEALTH_STATUS_CONFIG[health.overallStatus] : null;

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 p-4 md:p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <AlertTriangle className="h-6 w-6 text-orange-500" />
            Painel de Incidentes
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">Central operacional 24/7</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => { loadHealth(); loadIncidents(page); }}
            className="flex items-center gap-1 px-3 py-2 border rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 text-sm"
          >
            <RefreshCw className="h-4 w-4" /> Atualizar
          </button>
          <button
            onClick={() => setShowCreate(true)}
            className="flex items-center gap-1 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm"
          >
            <Plus className="h-4 w-4" /> Novo Incidente
          </button>
        </div>
      </div>

      {/* Platform Health */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border dark:border-gray-700 p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-gray-800 dark:text-white flex items-center gap-2">
            <Shield className="h-4 w-4 text-blue-500" /> Saúde da Plataforma
          </h2>
          {healthLoading && <RefreshCw className="h-4 w-4 animate-spin text-gray-400" />}
          {health && (
            <span className={`text-sm font-semibold ${healthCfg?.className}`}>
              {healthCfg?.label}
            </span>
          )}
        </div>

        {health && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Incidentes abertos', value: health.openIncidents, color: health.openIncidents > 0 ? 'text-red-600' : 'text-green-600' },
                { label: 'Erros críticos (1h)', value: health.criticalClientErrorsLastHour, color: health.criticalClientErrorsLastHour > 0 ? 'text-orange-600' : 'text-green-600' },
                { label: 'Tickets críticos', value: health.criticalTicketsOpen, color: health.criticalTicketsOpen > 0 ? 'text-orange-600' : 'text-green-600' },
                { label: 'Verificado em', value: new Date(health.checkedAt).toLocaleTimeString('pt-BR'), color: 'text-gray-500' },
              ].map((m) => (
                <div key={m.label} className="bg-gray-50 dark:bg-gray-700 rounded-lg p-3">
                  <p className="text-xs text-gray-500 dark:text-gray-400">{m.label}</p>
                  <p className={`text-xl font-bold mt-1 ${m.color} dark:${m.color}`}>{m.value}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {health.services.map((svc) => (
                <div key={svc.service} className="flex items-center gap-2 px-3 py-2 border dark:border-gray-600 rounded-lg">
                  <HealthStatusDot status={svc.status} />
                  <ServiceIcon service={svc.service} className="h-4 w-4 text-gray-400" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-gray-700 dark:text-gray-300 capitalize">{INCIDENT_SERVICE_LABELS[svc.service as IncidentService] ?? svc.service}</p>
                    <p className="text-xs text-gray-400 truncate">{svc.message}</p>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border dark:border-gray-700 p-4">
        <div className="flex flex-wrap gap-2 items-center">
          <div className="flex items-center gap-1 flex-1 min-w-[160px] border rounded-lg px-2 py-1.5 dark:border-gray-600">
            <Search className="h-4 w-4 text-gray-400 shrink-0" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') loadIncidents(1, filters); }}
              placeholder="Buscar título ou descrição..."
              className="flex-1 text-xs bg-transparent outline-none"
            />
          </div>
          <select
            value={filters.status ?? ''}
            onChange={(e) => { const f = { ...filters, status: (e.target.value as IncidentStatus) || undefined }; setFilters(f); loadIncidents(1, f); }}
            className="px-2 py-1.5 border rounded-lg text-xs dark:bg-gray-700 dark:border-gray-600"
          >
            <option value="">Status</option>
            {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{INCIDENT_STATUS_CONFIG[s].label}</option>)}
          </select>
          <select
            value={filters.severity ?? ''}
            onChange={(e) => { const f = { ...filters, severity: (e.target.value as IncidentSeverity) || undefined }; setFilters(f); loadIncidents(1, f); }}
            className="px-2 py-1.5 border rounded-lg text-xs dark:bg-gray-700 dark:border-gray-600"
          >
            <option value="">Severidade</option>
            {SEVERITY_OPTIONS.map((s) => <option key={s} value={s}>{INCIDENT_SEVERITY_CONFIG[s].label}</option>)}
          </select>
          <select
            value={filters.service ?? ''}
            onChange={(e) => { const f = { ...filters, service: (e.target.value as IncidentService) || undefined }; setFilters(f); loadIncidents(1, f); }}
            className="px-2 py-1.5 border rounded-lg text-xs dark:bg-gray-700 dark:border-gray-600"
          >
            <option value="">Serviço</option>
            {SERVICE_OPTIONS.map((s) => <option key={s} value={s}>{INCIDENT_SERVICE_LABELS[s]}</option>)}
          </select>
          <button
            onClick={() => { setFilters({ limit: 20 }); setSearch(''); loadIncidents(1, { limit: 20 }); }}
            className="flex items-center gap-1 px-2 py-1.5 border rounded-lg text-xs hover:bg-gray-50 dark:hover:bg-gray-700"
          >
            <X className="h-3 w-3" /> Limpar
          </button>
          <button
            onClick={() => loadIncidents(1, filters)}
            className="flex items-center gap-1 px-3 py-1.5 bg-slate-700 text-white rounded-lg text-xs hover:bg-slate-800"
          >
            <Filter className="h-3 w-3" /> Buscar
          </button>
        </div>
      </div>

      {/* Incidents list */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border dark:border-gray-700">
        {loading && (
          <div className="flex items-center justify-center py-12">
            <RefreshCw className="h-6 w-6 animate-spin text-gray-400" />
          </div>
        )}
        {!loading && incidents.length === 0 && (
          <div className="text-center py-12 text-gray-500 dark:text-gray-400">
            <CheckCircle className="h-10 w-10 mx-auto mb-2 text-green-400" />
            <p className="font-medium">Nenhum incidente encontrado</p>
            <p className="text-sm">Sistema operacional ou sem dados para os filtros atuais</p>
          </div>
        )}
        {!loading && incidents.length > 0 && (
          <div className="divide-y dark:divide-gray-700">
            {incidents.map((inc) => (
              <div key={inc.id} className="p-4 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <ServiceIcon service={inc.service} className="h-5 w-5 text-gray-400 mt-0.5 shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="font-medium text-sm text-gray-900 dark:text-white truncate">{inc.title}</span>
                        <StatusBadge status={inc.status} />
                        <SeverityBadge severity={inc.severity} />
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
                        <span>{INCIDENT_SERVICE_LABELS[inc.service]}</span>
                        <span>Detectado: {formatDate(inc.detectedAt)}</span>
                        {inc.affectedTenants && inc.affectedTenants.length > 0 && (
                          <span className="flex items-center gap-0.5">
                            <Users className="h-3 w-3" /> {inc.affectedTenants.length} tenant(s)
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => openDetail(inc.id)}
                    className="shrink-0 flex items-center gap-1 px-2 py-1 text-xs border rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700"
                  >
                    <Eye className="h-3.5 w-3.5" /> Ver
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Pagination */}
        {total > 0 && (
          <div className="flex items-center justify-between px-4 py-3 border-t dark:border-gray-700 text-xs text-gray-500">
            <span>{total} incidente(s)</span>
            <div className="flex gap-1">
              <button disabled={page <= 1} onClick={() => loadIncidents(page - 1)} className="px-2 py-1 border rounded disabled:opacity-40">‹</button>
              <span className="px-2 py-1">{page}</span>
              <button disabled={page * 20 >= total} onClick={() => loadIncidents(page + 1)} className="px-2 py-1 border rounded disabled:opacity-40">›</button>
            </div>
          </div>
        )}
      </div>

      {/* Detail Modal */}
      {selected && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-start justify-center pt-10 pb-6 px-4 overflow-y-auto">
          <div className="bg-white dark:bg-gray-800 rounded-xl w-full max-w-3xl shadow-2xl">
            {/* Header */}
            <div className="flex items-start justify-between p-5 border-b dark:border-gray-700">
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <StatusBadge status={selected.status} />
                  <SeverityBadge severity={selected.severity} />
                  <span className="text-xs text-gray-500 flex items-center gap-1">
                    <ServiceIcon service={selected.service} className="h-3.5 w-3.5" />
                    {INCIDENT_SERVICE_LABELS[selected.service]}
                  </span>
                </div>
                <h2 className="text-lg font-bold text-gray-900 dark:text-white">{selected.title}</h2>
                {selected.description && <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{selected.description}</p>}
              </div>
              <button onClick={() => setSelected(null)} className="ml-4 p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700">
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Meta */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-5 border-b dark:border-gray-700 text-xs text-gray-600 dark:text-gray-400">
              <div><p className="font-medium text-gray-400 mb-0.5">Detectado</p><p>{formatDate(selected.detectedAt)}</p></div>
              {selected.resolvedAt && <div><p className="font-medium text-gray-400 mb-0.5">Resolvido</p><p>{formatDate(selected.resolvedAt)}</p></div>}
              {selected.closedAt && <div><p className="font-medium text-gray-400 mb-0.5">Fechado</p><p>{formatDate(selected.closedAt)}</p></div>}
              {selected.createdByEmail && <div><p className="font-medium text-gray-400 mb-0.5">Criado por</p><p>{selected.createdByEmail}</p></div>}
              {selected.assignedToEmail && <div><p className="font-medium text-gray-400 mb-0.5">Atribuído a</p><p>{selected.assignedToEmail}</p></div>}
              {selected.source && <div><p className="font-medium text-gray-400 mb-0.5">Origem</p><p>{selected.source}</p></div>}
            </div>

            {/* Affected tenants */}
            {selected.affectedTenants && selected.affectedTenants.length > 0 && (
              <div className="p-5 border-b dark:border-gray-700">
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-2 flex items-center gap-1"><Users className="h-3.5 w-3.5" /> Tenants afetados</p>
                <div className="flex flex-wrap gap-2">
                  {selected.affectedTenants.map((at) => (
                    <span key={at.id} className="px-2 py-1 bg-orange-50 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300 rounded text-xs">
                      {at.tenantName ?? at.tenantId}
                      {at.impact && ` — ${at.impact}`}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Events timeline */}
            {selected.events && selected.events.length > 0 && (
              <div className="p-5 border-b dark:border-gray-700">
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-3 flex items-center gap-1"><Clock className="h-3.5 w-3.5" /> Histórico de eventos</p>
                <div className="space-y-3 max-h-56 overflow-y-auto pr-1">
                  {selected.events.map((ev) => (
                    <div key={ev.id} className="flex gap-3">
                      <div className="w-2 h-2 rounded-full bg-blue-400 mt-1.5 shrink-0" />
                      <div>
                        <div className="flex items-center gap-2 text-xs text-gray-400">
                          <span className="font-mono bg-gray-100 dark:bg-gray-700 px-1.5 rounded">{ev.type}</span>
                          <span>{formatDate(ev.createdAt)}</span>
                          {ev.actorEmail && <span>{ev.actorEmail}</span>}
                        </div>
                        <p className="text-sm text-gray-700 dark:text-gray-300 mt-0.5">{ev.message}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Add update */}
            <div className="p-5 border-b dark:border-gray-700">
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-2">Adicionar atualização</p>
              <div className="flex gap-2">
                <textarea
                  value={eventMessage}
                  onChange={(e) => setEventMessage(e.target.value)}
                  rows={2}
                  placeholder="Descreva a atualização..."
                  className="flex-1 px-3 py-2 border rounded-lg text-sm resize-none dark:bg-gray-700 dark:border-gray-600"
                />
                <button
                  onClick={handleAddEvent}
                  disabled={eventLoading || !eventMessage.trim()}
                  className="px-3 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 disabled:opacity-50"
                >
                  {eventLoading ? <RefreshCw className="h-4 w-4 animate-spin" /> : 'Enviar'}
                </button>
              </div>
            </div>

            {/* Publicação na Status Page */}
            <div className="p-5 border-b dark:border-gray-700 space-y-3">
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 flex items-center gap-1">
                <Globe className="h-3.5 w-3.5" />
                Publicar na Status Page
              </p>
              {(selected as any).isPublic ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 px-3 py-2 bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded-lg">
                    <Globe className="h-4 w-4 text-green-600" />
                    <span className="text-sm text-green-700 dark:text-green-400 font-medium">Incidente visível publicamente</span>
                  </div>
                  <p className="text-xs text-gray-500">Título público: <span className="font-medium">{(selected as any).publicTitle ?? '—'}</span></p>
                  <p className="text-xs text-gray-500">Status público: <span className="font-medium">{(selected as any).publicStatus ?? '—'}</span></p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Atualizar título público..."
                      value={publishForm.publicTitle}
                      onChange={(e) => setPublishForm({ ...publishForm, publicTitle: e.target.value })}
                      className="flex-1 px-3 py-1.5 border rounded-lg text-xs dark:bg-gray-700 dark:border-gray-600"
                    />
                    <select
                      value={publishForm.publicStatus}
                      onChange={(e) => setPublishForm({ ...publishForm, publicStatus: e.target.value as PublicIncidentStatus | '' })}
                      className="px-2 py-1.5 border rounded-lg text-xs dark:bg-gray-700 dark:border-gray-600"
                    >
                      <option value="">Status público</option>
                      <option value="investigating">Investigando</option>
                      <option value="identified">Causa identificada</option>
                      <option value="monitoring">Monitorando</option>
                      <option value="resolved">Resolvido</option>
                    </select>
                  </div>
                  <textarea
                    placeholder="Atualizar mensagem pública amigável..."
                    value={publishForm.publicMessage}
                    onChange={(e) => setPublishForm({ ...publishForm, publicMessage: e.target.value })}
                    rows={2}
                    className="w-full px-3 py-1.5 border rounded-lg text-xs resize-none dark:bg-gray-700 dark:border-gray-600"
                  />
                  <p className="text-xs text-yellow-600 dark:text-yellow-400">⚠️ Este texto será visível para clientes na página pública. Não inclua dados internos, e-mails ou informações técnicas.</p>
                  {publishError && <p className="text-xs text-red-500">{publishError}</p>}
                  <div className="flex gap-2">
                    <button onClick={() => handlePublish(true)} disabled={publishLoading || !publishForm.publicTitle.trim() || !publishForm.publicMessage.trim()} className="flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs disabled:opacity-50">
                      {publishLoading ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
                      Atualizar mensagem pública
                    </button>
                    <button onClick={() => handlePublish(false)} disabled={publishLoading} className="flex items-center gap-1 px-3 py-1.5 border rounded-lg text-xs hover:bg-gray-50 dark:hover:bg-gray-700 text-red-600 border-red-300">
                      <EyeOff className="h-3.5 w-3.5" /> Despublicar
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <input
                    type="text"
                    placeholder="Título público amigável *"
                    value={publishForm.publicTitle}
                    onChange={(e) => setPublishForm({ ...publishForm, publicTitle: e.target.value })}
                    className="w-full px-3 py-1.5 border rounded-lg text-xs dark:bg-gray-700 dark:border-gray-600"
                  />
                  <textarea
                    placeholder="Mensagem pública amigável * — ex: Identificamos uma instabilidade e estamos trabalhando na correção."
                    value={publishForm.publicMessage}
                    onChange={(e) => setPublishForm({ ...publishForm, publicMessage: e.target.value })}
                    rows={2}
                    className="w-full px-3 py-1.5 border rounded-lg text-xs resize-none dark:bg-gray-700 dark:border-gray-600"
                  />
                  <select
                    value={publishForm.publicStatus}
                    onChange={(e) => setPublishForm({ ...publishForm, publicStatus: e.target.value as PublicIncidentStatus | '' })}
                    className="w-full px-2 py-1.5 border rounded-lg text-xs dark:bg-gray-700 dark:border-gray-600"
                  >
                    <option value="">Status público (opcional)</option>
                    <option value="investigating">Investigando</option>
                    <option value="identified">Causa identificada</option>
                    <option value="monitoring">Monitorando</option>
                    <option value="resolved">Resolvido</option>
                  </select>
                  <p className="text-xs text-yellow-600 dark:text-yellow-400">⚠️ Este texto será visível para clientes na página pública. Não inclua dados internos, e-mails ou informações técnicas.</p>
                  {publishError && <p className="text-xs text-red-500">{publishError}</p>}
                  <button onClick={() => handlePublish(true)} disabled={publishLoading || !publishForm.publicTitle.trim() || !publishForm.publicMessage.trim()} className="flex items-center gap-1 px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white rounded-lg text-xs disabled:opacity-50">
                    {publishLoading ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
                    Publicar na status page
                  </button>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="flex flex-wrap gap-2 p-5">
              {['open', 'investigating', 'identified', 'monitoring'].includes(selected.status) && (
                <button
                  onClick={() => setShowReasonModal({ type: 'resolve', incidentId: selected.id })}
                  disabled={actionLoading === selected.id}
                  className="flex items-center gap-1 px-3 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg text-sm disabled:opacity-50"
                >
                  <CheckCircle className="h-4 w-4" /> Resolver
                </button>
              )}
              {(selected.status === 'resolved' || selected.status === 'cancelled') && (
                <button
                  onClick={() => setShowReasonModal({ type: 'close', incidentId: selected.id })}
                  disabled={actionLoading === selected.id}
                  className="flex items-center gap-1 px-3 py-2 bg-gray-700 hover:bg-gray-800 text-white rounded-lg text-sm disabled:opacity-50"
                >
                  <XCircle className="h-4 w-4" /> Fechar
                </button>
              )}
              {['open', 'investigating', 'identified'].includes(selected.status) && (
                <button
                  onClick={async () => {
                    setActionLoading(selected.id);
                    try {
                      const updated = await superAdminIncidentService.updateIncident(selected.id, { status: 'investigating' });
                      setSelected(updated);
                      await loadIncidents(page);
                    } finally { setActionLoading(null); }
                  }}
                  disabled={actionLoading === selected.id || selected.status === 'investigating'}
                  className="px-3 py-2 border rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-40"
                >
                  Investigando
                </button>
              )}
              {selected.status === 'investigating' && (
                <button
                  onClick={async () => {
                    setActionLoading(selected.id);
                    try {
                      const updated = await superAdminIncidentService.updateIncident(selected.id, { status: 'identified' });
                      setSelected(updated);
                      await loadIncidents(page);
                    } finally { setActionLoading(null); }
                  }}
                  disabled={actionLoading === selected.id}
                  className="px-3 py-2 border rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-40"
                >
                  Causa identificada
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Reason Modal */}
      {showReasonModal && (
        <div className="fixed inset-0 bg-black/60 z-60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 w-full max-w-md shadow-2xl">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-3">
              {showReasonModal.type === 'resolve' ? 'Resolver incidente' : 'Fechar incidente'}
            </h3>
            <textarea
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              rows={3}
              placeholder="Motivo / resolução (opcional)..."
              className="w-full px-3 py-2 border rounded-lg text-sm mb-4 dark:bg-gray-700 dark:border-gray-600"
            />
            <div className="flex gap-2 justify-end">
              <button onClick={() => { setShowReasonModal(null); setActionReason(''); }} className="px-4 py-2 border rounded-lg text-sm">Cancelar</button>
              <button
                onClick={handleResolve}
                disabled={actionLoading !== null}
                className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg text-sm disabled:opacity-50"
              >
                {actionLoading ? <RefreshCw className="h-4 w-4 animate-spin" /> : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Modal */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 w-full max-w-lg shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-gray-900 dark:text-white">Novo Incidente</h3>
              <button onClick={() => { setShowCreate(false); setCreateForm({}); setCreateError(null); }} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Título *"
                value={createForm.title ?? ''}
                onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-sm dark:bg-gray-700 dark:border-gray-600"
              />
              <textarea
                placeholder="Descrição (opcional)"
                value={createForm.description ?? ''}
                onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                rows={3}
                className="w-full px-3 py-2 border rounded-lg text-sm resize-none dark:bg-gray-700 dark:border-gray-600"
              />
              <div className="flex gap-2">
                <select
                  value={createForm.severity ?? 'medium'}
                  onChange={(e) => setCreateForm({ ...createForm, severity: e.target.value as IncidentSeverity })}
                  className="flex-1 px-3 py-2 border rounded-lg text-sm dark:bg-gray-700 dark:border-gray-600"
                >
                  {SEVERITY_OPTIONS.map((s) => <option key={s} value={s}>{INCIDENT_SEVERITY_CONFIG[s].label}</option>)}
                </select>
                <select
                  value={createForm.service ?? 'unknown'}
                  onChange={(e) => setCreateForm({ ...createForm, service: e.target.value as IncidentService })}
                  className="flex-1 px-3 py-2 border rounded-lg text-sm dark:bg-gray-700 dark:border-gray-600"
                >
                  {SERVICE_OPTIONS.map((s) => <option key={s} value={s}>{INCIDENT_SERVICE_LABELS[s]}</option>)}
                </select>
              </div>
              {createError && <p className="text-xs text-red-500">{createError}</p>}
            </div>
            <div className="flex gap-2 justify-end mt-4">
              <button onClick={() => { setShowCreate(false); setCreateForm({}); setCreateError(null); }} className="px-4 py-2 border rounded-lg text-sm">Cancelar</button>
              <button
                onClick={handleCreate}
                disabled={createLoading || !createForm.title?.trim()}
                className="flex items-center gap-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm disabled:opacity-50"
              >
                {createLoading ? <RefreshCw className="h-4 w-4 animate-spin" /> : <><Plus className="h-4 w-4" /> Criar</>}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
