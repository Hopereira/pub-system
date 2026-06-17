'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  AlertTriangle, CheckCircle, XCircle, Clock, RefreshCw, Plus, ChevronDown, ChevronUp,
  Activity, Shield, Database, Zap, Mail, HardDrive, CreditCard, Cloud, Server,
  Wifi, Lock, Users, HelpCircle, Filter, Search, X, Eye, Globe, EyeOff,
  Cpu, GitBranch, MonitorCheck, BookOpen, ExternalLink,
} from 'lucide-react';
import { formatDateTimeBR } from '@/lib/date-br';
import { RunbookPanel } from '@/components/runbooks/RunbookPanel';
import runbooksService, { RunbookDefinition } from '@/services/runbooksService';
import operationsService, {
  DeployStatus, InfraStatus, SmokeStatus, HealthStatus,
} from '@/services/operationsService';
import superAdminIncidentService, {
  IncidentItem, IncidentFilters, PlatformHealth, IncidentStatus, IncidentSeverity, IncidentService, ImpactScope,
  INCIDENT_STATUS_CONFIG, INCIDENT_SEVERITY_CONFIG, INCIDENT_SERVICE_LABELS, PLATFORM_HEALTH_STATUS_CONFIG,
  IMPACT_SCOPE_CONFIG,
  CreateIncidentData, PublicIncidentStatus,
} from '@/services/superAdminIncidentService';

// ─── Constants ───────────────────────────────────────────────────────────────

const STATUS_OPTIONS: IncidentStatus[] = ['open', 'investigating', 'identified', 'monitoring', 'resolved', 'closed', 'cancelled'];
const SEVERITY_OPTIONS: IncidentSeverity[] = ['info', 'low', 'medium', 'high', 'critical'];
const SERVICE_OPTIONS: IncidentService[] = [
  'api', 'database', 'frontend', 'websocket', 'email', 'backup',
  'payment', 'storage', 'cloudflare', 'vercel', 'support', 'security', 'tenant', 'unknown',
];
const IMPACT_SCOPE_OPTIONS = Object.keys(IMPACT_SCOPE_CONFIG) as ImpactScope[];

const SOURCE_OPTIONS: { value: string; label: string }[] = [
  { value: 'github-actions',   label: 'GitHub Actions' },
  { value: 'sentry',           label: 'Sentry' },
  { value: 'uptime-monitor',   label: 'Uptime Monitor' },
  { value: 'synthetic-monitor',label: 'Synthetic Monitor' },
  { value: 'client_errors',    label: 'Erro de cliente' },
  { value: 'backup',           label: 'Backup' },
  { value: 'deploy',           label: 'Deploy' },
];

const SOURCE_BADGE_CONFIG: Record<string, { label: string; className: string }> = {
  'github-actions':    { label: 'GitHub Actions',   className: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300' },
  'sentry':            { label: 'Sentry',           className: 'bg-violet-100 text-violet-800 dark:bg-violet-900 dark:text-violet-200' },
  'uptime-monitor':    { label: 'Uptime Monitor',   className: 'bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-200' },
  'synthetic-monitor': { label: 'Synthetic',        className: 'bg-teal-100 text-teal-800 dark:bg-teal-900 dark:text-teal-200' },
  'client_errors':     { label: 'Erro cliente',     className: 'bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200' },
  'backup':            { label: 'Backup',           className: 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300' },
  'deploy':            { label: 'Deploy',           className: 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200' },
};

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

function ImpactScopeBadge({ scope }: { scope: ImpactScope }) {
  const cfg = IMPACT_SCOPE_CONFIG[scope];
  return <span className={`px-2 py-0.5 rounded text-xs font-medium ${cfg.className}`}>{cfg.label}</span>;
}

function SourceBadge({ source }: { source: string }) {
  const cfg = SOURCE_BADGE_CONFIG[source];
  if (!cfg) return null;
  return <span className={`px-2 py-0.5 rounded text-xs font-medium ${cfg.className}`}>{cfg.label}</span>;
}

function HealthStatusDot({ status }: { status: 'ok' | 'degraded' | 'down' | 'unknown' }) {
  const colors = { ok: 'bg-green-500', degraded: 'bg-yellow-400', down: 'bg-red-500', unknown: 'bg-gray-400' };
  return <span className={`inline-block w-2.5 h-2.5 rounded-full ${colors[status]}`} />;
}

function OpsStatusDot({ status }: { status: HealthStatus }) {
  const colors: Record<HealthStatus, string> = { ok: 'bg-green-500', degraded: 'bg-yellow-400', down: 'bg-red-500', unknown: 'bg-gray-400' };
  return <span className={`inline-block w-2 h-2 rounded-full shrink-0 ${colors[status]}`} />;
}

function formatDate(iso: string) {
  return formatDateTimeBR(iso);
}

function formatIncidentAge(incident: IncidentItem) {
  const reference = incident.status === 'closed'
    ? incident.closedAt
    : incident.status === 'resolved'
      ? incident.resolvedAt
      : incident.detectedAt;
  if (!reference) return 'Sem data operacional';

  const diffMs = Math.max(0, Date.now() - new Date(reference).getTime());
  const minutes = Math.floor(diffMs / 60_000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  const label = incident.status === 'closed'
    ? 'Fechado há'
    : incident.status === 'resolved'
      ? 'Resolvido há'
      : 'Aberto há';

  if (days > 0) return `${label} ${days} dia${days > 1 ? 's' : ''}`;
  if (hours > 0) return `${label} ${hours} hora${hours > 1 ? 's' : ''}`;
  return `${label} ${Math.max(1, minutes)} minuto${minutes > 1 ? 's' : ''}`;
}

function friendlyError(error: any, fallback: string) {
  const message = error?.response?.data?.message;
  if (Array.isArray(message)) return message[0] ?? fallback;
  if (typeof message === 'string' && message.trim()) return message;
  return fallback;
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function IncidentesPage() {
  const [health, setHealth] = useState<PlatformHealth | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);

  const [tab, setTab] = useState<'active' | 'closed' | 'all'>('active');

  const [incidents, setIncidents] = useState<IncidentItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState<IncidentFilters>({ limit: 20 });
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedAllFiltered, setSelectedAllFiltered] = useState(false);
  const [bulkItems, setBulkItems] = useState<IncidentItem[]>([]);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkMessage, setBulkMessage] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkModal, setBulkModal] = useState<{ type: 'resolve' | 'close' | 'publish' } | null>(null);
  const [bulkReason, setBulkReason] = useState('');

  const [selected, setSelected] = useState<IncidentItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedRunbook, setSelectedRunbook] = useState<RunbookDefinition | null>(null);
  const [runbookLoading, setRunbookLoading] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState<Partial<CreateIncidentData>>({});
  const [createLoading, setCreateLoading] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [eventMessage, setEventMessage] = useState('');
  const [eventLoading, setEventLoading] = useState(false);

  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [showReasonModal, setShowReasonModal] = useState<{ type: 'resolve' | 'close'; incidentId: string } | null>(null);
  const [ackLoading, setAckLoading] = useState(false);
  const [ackMessage, setAckMessage] = useState<string | null>(null);

  const [deployStatus, setDeployStatus] = useState<DeployStatus | null>(null);
  const [deployLoading, setDeployLoading] = useState(false);
  const [infraStatus, setInfraStatus] = useState<InfraStatus | null>(null);
  const [infraLoading, setInfraLoading] = useState(false);
  const [smokeStatus, setSmokeStatus] = useState<SmokeStatus | null>(null);
  const [smokeLoading, setSmokeLoading] = useState(false);

  const [publishForm, setPublishForm] = useState<{ publicTitle: string; publicMessage: string; publicStatus: PublicIncidentStatus | '' }>({ publicTitle: '', publicMessage: '', publicStatus: '' });
  const [publishLoading, setPublishLoading] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  const loadDeployStatus = useCallback(async () => {
    try {
      setDeployLoading(true);
      const d = await operationsService.getDeployStatus();
      setDeployStatus(d);
    } catch {
      // silent — painel não pode quebrar por falha neste card
    } finally {
      setDeployLoading(false);
    }
  }, []);

  const loadInfraStatus = useCallback(async () => {
    try {
      setInfraLoading(true);
      const d = await operationsService.getInfraStatus();
      setInfraStatus(d);
    } catch {
      // silent
    } finally {
      setInfraLoading(false);
    }
  }, []);

  const loadSmokeStatus = useCallback(async () => {
    try {
      setSmokeLoading(true);
      const d = await operationsService.getSmokeStatus();
      setSmokeStatus(d);
    } catch {
      // silent
    } finally {
      setSmokeLoading(false);
    }
  }, []);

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

  const clearBulkSelection = () => {
    setSelectedIds(new Set());
    setSelectedAllFiltered(false);
    setBulkItems([]);
  };

  const ACTIVE_STATUSES: IncidentStatus[] = ['open', 'investigating', 'identified', 'monitoring'];
  const CLOSED_STATUSES: IncidentStatus[] = ['resolved', 'closed', 'cancelled'];

  const tabFilters = (t: typeof tab, f: IncidentFilters): IncidentFilters => {
    if (t === 'active') return { ...f, statusIn: ACTIVE_STATUSES, status: undefined };
    if (t === 'closed') return { ...f, statusIn: CLOSED_STATUSES, status: undefined };
    return { ...f, statusIn: undefined };
  };

  useEffect(() => { loadHealth(); }, [loadHealth]);
  useEffect(() => { loadDeployStatus(); loadInfraStatus(); loadSmokeStatus(); }, [loadDeployStatus, loadInfraStatus, loadSmokeStatus]);
  useEffect(() => { loadIncidents(1, tabFilters('active', filters)); }, []);

  const openDetail = async (id: string) => {
    setDetailLoading(true);
    setSelectedRunbook(null);
    try {
      const inc = await superAdminIncidentService.getIncident(id);
      setSelected(inc);
      if (inc.runbookSlug) {
        setRunbookLoading(true);
        try {
          const rb = await runbooksService.getRunbook(inc.runbookSlug);
          setSelectedRunbook(rb);
        } catch {
          // silent — painel de runbook não pode quebrar o modal
        } finally {
          setRunbookLoading(false);
        }
      }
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

  const handleAcknowledge = async () => {
    if (!selected) return;
    setAckLoading(true);
    setAckMessage(null);
    try {
      const result = await superAdminIncidentService.acknowledgeIncident(selected.id);
      setSelected(result.incident);
      setAckMessage(result.message);
      await loadIncidents(page);
    } catch (e: any) {
      setAckMessage(e?.response?.data?.message || 'Erro ao reconhecer incidente');
    } finally {
      setAckLoading(false);
    }
  };

  const currentPageIds = incidents.map((incident) => incident.id);
  const selectedCount = selectedIds.size;
  const isPageSelected = currentPageIds.length > 0 && currentPageIds.every((id) => selectedIds.has(id));
  const selectionLabel = selectedAllFiltered
    ? `${selectedCount} incidente(s) filtrado(s) selecionado(s)`
    : `${selectedCount} incidente(s) selecionado(s)`;

  const toggleIncidentSelection = (id: string) => {
    setBulkMessage(null);
    setBulkError(null);
    setSelectedAllFiltered(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleCurrentPageSelection = () => {
    setBulkMessage(null);
    setBulkError(null);
    setSelectedAllFiltered(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (isPageSelected) currentPageIds.forEach((id) => next.delete(id));
      else currentPageIds.forEach((id) => next.add(id));
      return next;
    });
  };

  const selectAllFilteredResults = async () => {
    setBulkLoading(true);
    setBulkMessage(null);
    setBulkError(null);
    try {
      const result = await superAdminIncidentService.listIncidents({
        ...tabFilters(tab, filters),
        search: search || undefined,
        page: 1,
        limit: 100,
      });
      setSelectedIds(new Set(result.items.map((incident) => incident.id)));
      setBulkItems(result.items);
      setSelectedAllFiltered(true);
      if (result.total > result.items.length) {
        setBulkMessage(`Selecionados os primeiros ${result.items.length} de ${result.total} incidentes filtrados.`);
      } else {
        setBulkMessage(`${result.items.length} incidente(s) filtrado(s) selecionado(s).`);
      }
    } catch (e: any) {
      setBulkError(friendlyError(e, 'Não foi possível selecionar os incidentes filtrados.'));
    } finally {
      setBulkLoading(false);
    }
  };

  const getSelectedItems = async () => {
    const known = new Map<string, IncidentItem>();
    incidents.forEach((incident) => known.set(incident.id, incident));
    bulkItems.forEach((incident) => known.set(incident.id, incident));

    const ids = Array.from(selectedIds);
    const missing = ids.filter((id) => !known.has(id));
    for (const id of missing) {
      const incident = await superAdminIncidentService.getIncident(id);
      known.set(id, incident);
    }

    return ids.map((id) => known.get(id)).filter(Boolean) as IncidentItem[];
  };

  const handleBulkAcknowledge = async () => {
    if (selectedIds.size === 0) {
      setBulkError('Nenhum incidente foi selecionado.');
      return;
    }
    setBulkLoading(true);
    setBulkError(null);
    setBulkMessage(null);
    try {
      const result = await superAdminIncidentService.bulkAcknowledge(Array.from(selectedIds), 'Reconhecimento operacional em lote');
      setBulkMessage(result.message);
      clearBulkSelection();
      await loadIncidents(page, tabFilters(tab, filters));
      await loadHealth();
    } catch (e: any) {
      setBulkError(friendlyError(e, 'Não foi possível reconhecer os incidentes selecionados.'));
    } finally {
      setBulkLoading(false);
    }
  };

  const handleBulkReasonAction = async () => {
    if (!bulkModal) return;
    if (selectedIds.size === 0) {
      setBulkError('Nenhum incidente foi selecionado.');
      setBulkModal(null);
      return;
    }

    setBulkLoading(true);
    setBulkError(null);
    setBulkMessage(null);
    try {
      const ids = Array.from(selectedIds);
      if (bulkModal.type === 'resolve') {
        const result = await superAdminIncidentService.bulkResolve(ids, bulkReason);
        setBulkMessage(result.message);
      } else if (bulkModal.type === 'close') {
        const result = await superAdminIncidentService.bulkClose(ids, bulkReason);
        setBulkMessage(result.message);
      } else {
        const selectedItems = await getSelectedItems();
        for (const incident of selectedItems) {
          await superAdminIncidentService.publishIncident(incident.id, {
            isPublic: true,
            publicTitle: incident.publicTitle ?? incident.title,
            publicMessage: bulkReason.trim() || incident.publicMessage || 'Identificamos uma instabilidade e nossa equipe está acompanhando.',
            publicStatus: incident.status === 'resolved' ? 'resolved' : 'investigating',
          });
        }
        setBulkMessage(`${selectedItems.length} incidente(s) publicado(s) na Status Page.`);
      }
      setBulkModal(null);
      setBulkReason('');
      clearBulkSelection();
      await loadIncidents(page, tabFilters(tab, filters));
      await loadHealth();
    } catch (e: any) {
      const fallback = bulkModal.type === 'close'
        ? 'Não foi possível fechar os incidentes selecionados.'
        : bulkModal.type === 'resolve'
          ? 'Não foi possível resolver os incidentes selecionados.'
          : 'Não foi possível publicar os incidentes selecionados.';
      setBulkError(friendlyError(e, fallback));
    } finally {
      setBulkLoading(false);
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
            onClick={() => window.open('/status', '_blank', 'noopener,noreferrer')}
            className="flex items-center gap-1 px-3 py-2 border rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 text-sm"
          >
            <ExternalLink className="h-4 w-4" /> Abrir Status Público
          </button>
          <button
            onClick={() => { loadHealth(); loadDeployStatus(); loadInfraStatus(); loadSmokeStatus(); loadIncidents(page, tabFilters(tab, filters)); }}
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
              {health.services.map((svc) => {
                const restoreLabel = svc.restoreTestStatus === 'passed' ? 'Restore test OK ✓'
                  : svc.restoreTestStatus === 'failed' ? 'Restore test falhou'
                  : svc.restoreTestStatus === 'running' ? 'Restore test rodando...'
                  : svc.restoreTestStatus === 'skipped' ? 'Restore test ignorado'
                  : svc.restoreTestStatus === 'disabled' ? 'Restore test desabilitado'
                  : svc.restoreTestStatus === 'not_tested' ? 'Restore test pendente'
                  : svc.restoreTestStatus === 'not_configured' ? 'Restore test não configurado'
                  : null;
                const restoreClass = svc.restoreTestStatus === 'passed' ? 'text-green-500'
                  : svc.restoreTestStatus === 'failed' ? 'text-red-500'
                  : svc.restoreTestStatus === 'not_configured' || svc.restoreTestStatus === 'not_tested' ? 'text-yellow-600'
                  : 'text-gray-400';
                const visualStatus = svc.service === 'backup' && svc.status === 'ok' && svc.restoreTestStatus !== 'passed'
                  ? (svc.restoreTestStatus === 'failed' ? 'down' : 'degraded')
                  : svc.status;
                return (
                <div key={svc.service} className="flex items-center gap-2 px-3 py-2 border dark:border-gray-600 rounded-lg">
                  <HealthStatusDot status={visualStatus} />
                  <ServiceIcon service={svc.service} className="h-4 w-4 text-gray-400" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-gray-700 dark:text-gray-300 capitalize">{INCIDENT_SERVICE_LABELS[svc.service as IncidentService] ?? svc.service}</p>
                    <p className="text-xs text-gray-400 truncate">{svc.message}</p>
                    {svc.service === 'backup' && restoreLabel && (
                      <p className={`text-xs ${restoreClass}`}>{restoreLabel}</p>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* ── Operations Overview ─────────────────────────────────────── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

        {/* Card Deploy Ativo */}
        <div className="bg-white dark:bg-gray-800 rounded-xl border dark:border-gray-700 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-800 dark:text-white flex items-center gap-1.5">
              <GitBranch className="h-4 w-4 text-blue-500" /> Deploy Ativo
            </h2>
            {deployLoading && <RefreshCw className="h-3.5 w-3.5 animate-spin text-gray-400" />}
          </div>
          {!deployStatus ? (
            <p className="text-xs text-gray-400">Não foi possível carregar este status agora.</p>
          ) : (
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center gap-2">
                <OpsStatusDot status={deployStatus.status} />
                <span className="font-medium capitalize">{deployStatus.status === 'ok' ? 'Operacional' : deployStatus.status === 'unknown' ? 'Desconhecido' : deployStatus.status}</span>
              </div>
              {deployStatus.activeColor && (
                <div className="flex gap-2 flex-wrap">
                  <span className={`px-2 py-0.5 rounded-full font-medium ${ deployStatus.activeColor === 'green' ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300' : 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300' }`}>
                    {deployStatus.activeColor.toUpperCase()} :{deployStatus.activePort}
                  </span>
                  {deployStatus.rollbackAvailable && (
                    <span className="px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-500">rollback disponível</span>
                  )}
                </div>
              )}
              {deployStatus.activeCommit && (
                <p className="text-gray-500">Commit: <span className="font-mono text-gray-700 dark:text-gray-300">{deployStatus.activeCommit.slice(0, 10)}</span></p>
              )}
              {deployStatus.deployedAt && (
                <p className="text-gray-500">Deploy: {formatDateTimeBR(deployStatus.deployedAt)}</p>
              )}
              {deployStatus.lastRollbackAt && (
                <p className="text-orange-500">Último rollback: {formatDateTimeBR(deployStatus.lastRollbackAt)}</p>
              )}
              {deployStatus.message && (
                <p className="text-gray-400 italic">{deployStatus.message}</p>
              )}
            </div>
          )}
        </div>

        {/* Card Infraestrutura */}
        <div className="bg-white dark:bg-gray-800 rounded-xl border dark:border-gray-700 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-800 dark:text-white flex items-center gap-1.5">
              <Cpu className="h-4 w-4 text-purple-500" /> Infraestrutura
            </h2>
            {infraLoading && <RefreshCw className="h-3.5 w-3.5 animate-spin text-gray-400" />}
          </div>
          {!infraStatus ? (
            <p className="text-xs text-gray-400">Não foi possível carregar este status agora.</p>
          ) : (
            <div className="space-y-1.5 text-xs">
              {([
                { label: 'Redis', value: infraStatus.redis.status, sub: infraStatus.redis.latencyMs != null ? `${infraStatus.redis.latencyMs}ms` : infraStatus.redis.mode },
                { label: 'BullMQ', value: infraStatus.bullmq.status, sub: infraStatus.bullmq.mode },
                { label: 'Banco', value: infraStatus.database.status, sub: infraStatus.database.latencyMs != null ? `${infraStatus.database.latencyMs}ms` : undefined },
                { label: 'Disco', value: infraStatus.disk.status, sub: infraStatus.disk.usedPercent != null ? `${infraStatus.disk.usedPercent}% usado` : 'n/d' },
              ] as Array<{ label: string; value: HealthStatus; sub?: string }>).map((row) => (
                <div key={row.label} className="flex items-center justify-between">
                  <span className="text-gray-500">{row.label}</span>
                  <div className="flex items-center gap-1.5">
                    {row.sub && <span className="text-gray-400">{row.sub}</span>}
                    <OpsStatusDot status={row.value} />
                    <span className={`font-medium ${ row.value === 'ok' ? 'text-green-600' : row.value === 'degraded' ? 'text-yellow-600' : row.value === 'down' ? 'text-red-600' : 'text-gray-400' }`}>
                      {row.value}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Card Smoke */}
        <div className="bg-white dark:bg-gray-800 rounded-xl border dark:border-gray-700 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-800 dark:text-white flex items-center gap-1.5">
              <MonitorCheck className="h-4 w-4 text-green-500" /> Smoke Check
            </h2>
            <button
              onClick={loadSmokeStatus}
              disabled={smokeLoading}
              className="flex items-center gap-1 px-2 py-1 text-xs border rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${smokeLoading ? 'animate-spin' : ''}`} />
              Verificar
            </button>
          </div>
          {!smokeStatus ? (
            <p className="text-xs text-gray-400">Não foi possível carregar este status agora.</p>
          ) : (
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center gap-2">
                <OpsStatusDot status={smokeStatus.status} />
                <span className="font-medium capitalize">{smokeStatus.status === 'ok' ? 'Passou' : smokeStatus.status === 'down' ? 'Falhou' : smokeStatus.status === 'degraded' ? 'Degradado' : 'Desconhecido'}</span>
              </div>
              {smokeStatus.checks.map((chk) => (
                <div key={chk.name} className="flex items-center justify-between">
                  <span className="text-gray-500 font-mono">/health{chk.name === 'ready' ? '/ready' : ''}</span>
                  <div className="flex items-center gap-1.5">
                    {chk.latencyMs != null && <span className="text-gray-400">{chk.latencyMs}ms</span>}
                    {chk.httpStatus != null && <span className="text-gray-400">{chk.httpStatus}</span>}
                    <OpsStatusDot status={chk.status} />
                  </div>
                </div>
              ))}
              <p className="text-gray-400">Verificado: {formatDateTimeBR(smokeStatus.checkedAt)}</p>
            </div>
          )}
        </div>

      </div>

      {/* ── Abas + Filtros + Lista ──────────────────────────────────── */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border dark:border-gray-700">

        {/* Abas */}
        <div className="flex items-center gap-0 border-b dark:border-gray-700 px-4 pt-3">
          {([
            { key: 'active', label: 'Ativos', desc: 'Abertos, investigando, identificados, monitorando' },
            { key: 'closed', label: 'Fechados', desc: 'Resolvidos, fechados, cancelados' },
            { key: 'all',    label: 'Todos',   desc: 'Sem filtro de status' },
          ] as const).map(({ key, label, desc }) => (
            <button
              key={key}
              title={desc}
              onClick={() => {
                setTab(key);
                clearBulkSelection();
                const f = { ...filters, status: undefined };
                setFilters(f);
                loadIncidents(1, tabFilters(key, f));
              }}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
                tab === key
                  ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
            >
              {label}
              {key === 'active' && health && health.openIncidents > 0 && (
                <span className="ml-1.5 px-1.5 py-0.5 text-xs rounded-full bg-red-500 text-white font-bold">
                  {health.openIncidents}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Filtros secundários */}
        <div className="flex flex-wrap gap-2 items-center px-4 py-3 border-b dark:border-gray-700 bg-gray-50 dark:bg-gray-700/30">
          <div className="flex items-center gap-1 flex-1 min-w-[160px] border rounded-lg px-2 py-1.5 bg-white dark:bg-gray-700 dark:border-gray-600">
            <Search className="h-4 w-4 text-gray-400 shrink-0" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') loadIncidents(1, tabFilters(tab, filters)); }}
              placeholder="Buscar título ou descrição..."
              className="flex-1 text-xs bg-transparent outline-none"
            />
          </div>
          {tab === 'all' && (
            <select
              value={filters.status ?? ''}
              onChange={(e) => { clearBulkSelection(); const f = { ...filters, status: (e.target.value as IncidentStatus) || undefined }; setFilters(f); loadIncidents(1, tabFilters(tab, f)); }}
              className="px-2 py-1.5 border rounded-lg text-xs bg-white dark:bg-gray-700 dark:border-gray-600"
            >
              <option value="">Status</option>
              {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{INCIDENT_STATUS_CONFIG[s].label}</option>)}
            </select>
          )}
          <select
            value={filters.severity ?? ''}
            onChange={(e) => { clearBulkSelection(); const f = { ...filters, severity: (e.target.value as IncidentSeverity) || undefined }; setFilters(f); loadIncidents(1, tabFilters(tab, f)); }}
            className="px-2 py-1.5 border rounded-lg text-xs bg-white dark:bg-gray-700 dark:border-gray-600"
          >
            <option value="">Severidade</option>
            {SEVERITY_OPTIONS.map((s) => <option key={s} value={s}>{INCIDENT_SEVERITY_CONFIG[s].label}</option>)}
          </select>
          <select
            value={filters.service ?? ''}
            onChange={(e) => { clearBulkSelection(); const f = { ...filters, service: (e.target.value as IncidentService) || undefined }; setFilters(f); loadIncidents(1, tabFilters(tab, f)); }}
            className="px-2 py-1.5 border rounded-lg text-xs bg-white dark:bg-gray-700 dark:border-gray-600"
          >
            <option value="">Serviço</option>
            {SERVICE_OPTIONS.map((s) => <option key={s} value={s}>{INCIDENT_SERVICE_LABELS[s]}</option>)}
          </select>
          <select
            value={filters.impactScope ?? ''}
            onChange={(e) => { clearBulkSelection(); const f = { ...filters, impactScope: (e.target.value as ImpactScope) || undefined }; setFilters(f); loadIncidents(1, tabFilters(tab, f)); }}
            className="px-2 py-1.5 border rounded-lg text-xs bg-white dark:bg-gray-700 dark:border-gray-600"
          >
            <option value="">Impacto</option>
            {IMPACT_SCOPE_OPTIONS.map((s) => <option key={s} value={s}>{IMPACT_SCOPE_CONFIG[s].label}</option>)}
          </select>
          <select
            value={filters.acknowledged === true ? 'yes' : filters.acknowledged === false ? 'no' : ''}
            onChange={(e) => {
              const val = e.target.value;
              clearBulkSelection();
              const f = { ...filters, acknowledged: val === 'yes' ? true : val === 'no' ? false : undefined };
              setFilters(f); loadIncidents(1, tabFilters(tab, f));
            }}
            className="px-2 py-1.5 border rounded-lg text-xs bg-white dark:bg-gray-700 dark:border-gray-600"
          >
            <option value="">ACK</option>
            <option value="yes">Reconhecido</option>
            <option value="no">Não reconhecido</option>
          </select>
          <select
            value={filters.source ?? ''}
            onChange={(e) => { clearBulkSelection(); const f = { ...filters, source: e.target.value || undefined }; setFilters(f); loadIncidents(1, tabFilters(tab, f)); }}
            className="px-2 py-1.5 border rounded-lg text-xs bg-white dark:bg-gray-700 dark:border-gray-600"
          >
            <option value="">Origem</option>
            {SOURCE_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <button
            onClick={() => {
              const f: IncidentFilters = { limit: 20 };
              clearBulkSelection();
              setFilters(f);
              setSearch('');
              loadIncidents(1, tabFilters(tab, f));
            }}
            className="flex items-center gap-1 px-2 py-1.5 border rounded-lg text-xs hover:bg-gray-100 dark:hover:bg-gray-600 bg-white dark:bg-gray-700 dark:border-gray-600"
          >
            <X className="h-3 w-3" /> Limpar
          </button>
          <button
            onClick={() => loadIncidents(1, tabFilters(tab, filters))}
            className="flex items-center gap-1 px-3 py-1.5 bg-slate-700 text-white rounded-lg text-xs hover:bg-slate-800"
          >
            <Filter className="h-3 w-3" /> Buscar
          </button>
        </div>

        {/* Seleção e ações em massa */}
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b dark:border-gray-700 bg-white dark:bg-gray-800">
          <label className="flex items-center gap-2 text-xs font-medium text-gray-600 dark:text-gray-300">
            <input
              type="checkbox"
              checked={isPageSelected}
              onChange={toggleCurrentPageSelection}
              className="h-4 w-4 rounded border-gray-300"
            />
            Selecionar página
          </label>
          {total > incidents.length && (
            <button
              onClick={selectAllFilteredResults}
              disabled={bulkLoading}
              className="text-xs px-2 py-1 border rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
            >
              Selecionar todos os {Math.min(total, 100)} resultado(s) filtrado(s)
            </button>
          )}
          {selectedCount > 0 && (
            <>
              <span className="text-xs text-gray-500">{selectionLabel}</span>
              <button
                onClick={handleBulkAcknowledge}
                disabled={bulkLoading}
                className="flex items-center gap-1 px-2 py-1 bg-teal-600 text-white rounded-lg text-xs hover:bg-teal-700 disabled:opacity-50"
              >
                <CheckCircle className="h-3.5 w-3.5" /> Reconhecer selecionados
              </button>
              <button
                onClick={() => setBulkModal({ type: 'resolve' })}
                disabled={bulkLoading}
                className="flex items-center gap-1 px-2 py-1 bg-green-600 text-white rounded-lg text-xs hover:bg-green-700 disabled:opacity-50"
              >
                <CheckCircle className="h-3.5 w-3.5" /> Resolver selecionados
              </button>
              <button
                onClick={() => setBulkModal({ type: 'close' })}
                disabled={bulkLoading}
                className="flex items-center gap-1 px-2 py-1 bg-gray-700 text-white rounded-lg text-xs hover:bg-gray-800 disabled:opacity-50"
              >
                <XCircle className="h-3.5 w-3.5" /> Fechar selecionados
              </button>
              <button
                onClick={() => setBulkModal({ type: 'publish' })}
                disabled={bulkLoading}
                className="flex items-center gap-1 px-2 py-1 border border-green-300 text-green-700 rounded-lg text-xs hover:bg-green-50 dark:hover:bg-green-950/20 disabled:opacity-50"
              >
                <Globe className="h-3.5 w-3.5" /> Publicar selecionados
              </button>
              <button
                onClick={clearBulkSelection}
                disabled={bulkLoading}
                className="px-2 py-1 border rounded-lg text-xs hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
              >
                Limpar seleção
              </button>
            </>
          )}
          {bulkLoading && <RefreshCw className="h-4 w-4 animate-spin text-gray-400" />}
          {bulkMessage && <span className="text-xs text-green-600 dark:text-green-400">{bulkMessage}</span>}
          {bulkError && <span className="text-xs text-red-600 dark:text-red-400">{bulkError}</span>}
        </div>

        {/* Lista */}
        {loading && (
          <div className="flex items-center justify-center py-12">
            <RefreshCw className="h-6 w-6 animate-spin text-gray-400" />
          </div>
        )}
        {!loading && incidents.length === 0 && (
          <div className="text-center py-12 text-gray-500 dark:text-gray-400">
            <CheckCircle className="h-10 w-10 mx-auto mb-2 text-green-400" />
            <p className="font-medium">
              {tab === 'active' ? 'Nenhum incidente ativo — sistema operacional ✓' : 'Nenhum incidente encontrado'}
            </p>
            <p className="text-sm">
              {tab === 'active' ? 'Abertos, em investigação e monitoramento aparecem aqui' : 'Sem dados para os filtros atuais'}
            </p>
          </div>
        )}
        {!loading && incidents.length > 0 && (
          <div className="divide-y dark:divide-gray-700">
            {incidents.map((inc) => {
              const needsAction = tab === 'active'
                && !inc.acknowledgedAt
                && (inc.severity === 'critical' || inc.severity === 'high');
              return (
                <div
                  key={inc.id}
                  className={`p-4 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors ${needsAction ? 'border-l-4 border-l-red-500 bg-red-50/40 dark:bg-red-950/10' : ''}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 flex-1 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(inc.id)}
                        onChange={() => toggleIncidentSelection(inc.id)}
                        onClick={(event) => event.stopPropagation()}
                        className="h-4 w-4 rounded border-gray-300 mt-1 shrink-0"
                        aria-label={`Selecionar incidente ${inc.title}`}
                      />
                      {needsAction && (
                        <span title="Exige ação — alta severidade sem ACK">
                          <AlertTriangle className="h-4 w-4 text-red-500 mt-0.5 shrink-0" />
                        </span>
                      )}
                      <ServiceIcon service={inc.service} className="h-5 w-5 text-gray-400 mt-0.5 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span className={`font-medium text-sm truncate ${needsAction ? 'text-red-700 dark:text-red-300' : 'text-gray-900 dark:text-white'}`}>{inc.title}</span>
                          <StatusBadge status={inc.status} />
                          <SeverityBadge severity={inc.severity} />
                          {inc.impactScope && <ImpactScopeBadge scope={inc.impactScope} />}
                          {inc.source && SOURCE_BADGE_CONFIG[inc.source] && <SourceBadge source={inc.source} />}
                          {inc.acknowledgedAt && (
                            <span className="px-2 py-0.5 rounded text-xs font-medium bg-teal-100 text-teal-800 dark:bg-teal-900 dark:text-teal-200 flex items-center gap-0.5">
                              <CheckCircle className="h-3 w-3" /> Reconhecido
                            </span>
                          )}
                          {!inc.acknowledgedAt && (
                            <span className="px-2 py-0.5 rounded text-xs font-medium bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300">
                              Sem reconhecimento
                            </span>
                          )}
                          {inc.isPublic ? (
                            <span className="px-2 py-0.5 rounded text-xs font-medium bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300 flex items-center gap-0.5">
                              <Globe className="h-3 w-3" /> Publicado
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-300">
                              Não publicado
                            </span>
                          )}
                          {needsAction && (
                            <span className="px-2 py-0.5 rounded text-xs font-bold bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300 animate-pulse">
                              Exige ação
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
                          <span>{INCIDENT_SERVICE_LABELS[inc.service]}</span>
                          <span>{formatIncidentAge(inc)}</span>
                          <span>Detectado: {formatDate(inc.detectedAt)}</span>
                          {inc.acknowledgedBy && <span>Reconhecido por: {inc.acknowledgedBy}</span>}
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
                      <Eye className="h-3.5 w-3.5" /> Investigar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination */}
        {total > 0 && (
          <div className="flex items-center justify-between px-4 py-3 border-t dark:border-gray-700 text-xs text-gray-500">
            <span>{total} incidente(s)</span>
            <div className="flex gap-1">
              <button disabled={page <= 1} onClick={() => loadIncidents(page - 1, tabFilters(tab, filters))} className="px-2 py-1 border rounded disabled:opacity-40">‹</button>
              <span className="px-2 py-1">{page}</span>
              <button disabled={page * 20 >= total} onClick={() => loadIncidents(page + 1, tabFilters(tab, filters))} className="px-2 py-1 border rounded disabled:opacity-40">›</button>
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
                  {selected.impactScope && <ImpactScopeBadge scope={selected.impactScope} />}
                  {selected.source && SOURCE_BADGE_CONFIG[selected.source] && <SourceBadge source={selected.source} />}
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
              <div><p className="font-medium text-gray-400 mb-0.5">Idade</p><p>{formatIncidentAge(selected)}</p></div>
              <div><p className="font-medium text-gray-400 mb-0.5">Status público</p><p>{selected.isPublic ? 'Publicado' : 'Não publicado'}</p></div>
              {selected.resolvedAt && <div><p className="font-medium text-gray-400 mb-0.5">Resolvido</p><p>{formatDate(selected.resolvedAt)}</p></div>}
              {selected.closedAt && <div><p className="font-medium text-gray-400 mb-0.5">Fechado</p><p>{formatDate(selected.closedAt)}</p></div>}
              {selected.createdByEmail && <div><p className="font-medium text-gray-400 mb-0.5">Criado por</p><p>{selected.createdByEmail}</p></div>}
              {selected.assignedToEmail && <div><p className="font-medium text-gray-400 mb-0.5">Atribuído a</p><p>{selected.assignedToEmail}</p></div>}
              {selected.source && <div><p className="font-medium text-gray-400 mb-0.5">Origem</p><p>{selected.source}</p></div>}
              {selected.affectedRoutes && selected.affectedRoutes.length > 0 && (
                <div><p className="font-medium text-gray-400 mb-0.5">Rotas afetadas</p><p>{selected.affectedRoutes.join(', ')}</p></div>
              )}
              {selected.activeColor && <div><p className="font-medium text-gray-400 mb-0.5">Cor ativa</p><p className="uppercase">{selected.activeColor}</p></div>}
              {selected.activeCommit && <div><p className="font-medium text-gray-400 mb-0.5">Commit ativo</p><p className="font-mono truncate">{selected.activeCommit}</p></div>}
              {selected.firstSeenRelease && <div><p className="font-medium text-gray-400 mb-0.5">Release inicial</p><p>{selected.firstSeenRelease}</p></div>}
            </div>

            {/* ACK */}
            <div className="p-5 border-b dark:border-gray-700">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1 flex items-center gap-1">
                    <CheckCircle className="h-3.5 w-3.5 text-teal-500" /> Reconhecimento
                  </p>
                  {selected.acknowledgedAt ? (
                    <p className="text-xs text-teal-700 dark:text-teal-300">
                      Reconhecido por <strong>{selected.acknowledgedBy}</strong> em {formatDate(selected.acknowledgedAt)}
                    </p>
                  ) : (
                    <p className="text-xs text-red-600 dark:text-red-400 font-medium">Sem reconhecimento — ninguém confirmou estar tratando este incidente.</p>
                  )}
                  {ackMessage && <p className="text-xs mt-1 text-blue-600 dark:text-blue-400">{ackMessage}</p>}
                </div>
                {!selected.acknowledgedAt && (
                  <button
                    onClick={handleAcknowledge}
                    disabled={ackLoading}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-lg text-xs font-medium"
                  >
                    {ackLoading ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle className="h-3.5 w-3.5" />}
                    Reconhecer incidente
                  </button>
                )}
              </div>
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

            {/* Runbook */}
            {(runbookLoading || selectedRunbook || selected.recommendedAction) && (
              <div className="p-5 border-b dark:border-gray-700">
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-3 flex items-center gap-1">
                  <BookOpen className="h-3.5 w-3.5 text-orange-500" /> Runbook / Ação Recomendada
                </p>
                {runbookLoading && (
                  <div className="flex items-center gap-2 text-xs text-gray-400">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Carregando runbook...
                  </div>
                )}
                {!runbookLoading && selectedRunbook && (
                  <RunbookPanel
                    runbook={selectedRunbook}
                    recommendedAction={selected.recommendedAction}
                    collapsed={false}
                  />
                )}
                {!runbookLoading && !selectedRunbook && selected.recommendedAction && (
                  <div className="flex items-start gap-2 p-3 bg-orange-50 dark:bg-orange-950/20 border border-orange-200 dark:border-orange-800 rounded-lg">
                    <AlertTriangle className="h-4 w-4 text-orange-500 shrink-0 mt-0.5" />
                    <p className="text-sm text-orange-800 dark:text-orange-200">{selected.recommendedAction}</p>
                  </div>
                )}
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
              {selected.isPublic ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 px-3 py-2 bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded-lg">
                    <Globe className="h-4 w-4 text-green-600" />
                    <span className="text-sm text-green-700 dark:text-green-400 font-medium">Incidente visível publicamente</span>
                  </div>
                  <p className="text-xs text-gray-500">Título público: <span className="font-medium">{selected.publicTitle ?? '—'}</span></p>
                  <p className="text-xs text-gray-500">Status público: <span className="font-medium">{selected.publicStatus ?? '—'}</span></p>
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

      {/* Bulk Action Modal */}
      {bulkModal && (
        <div className="fixed inset-0 bg-black/60 z-60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 w-full max-w-md shadow-2xl">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">
              {bulkModal.type === 'resolve'
                ? 'Resolver incidentes selecionados'
                : bulkModal.type === 'close'
                  ? 'Fechar incidentes selecionados'
                  : 'Publicar incidentes selecionados'}
            </h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">
              {selectedCount} incidente(s) serão processados.
            </p>
            <textarea
              value={bulkReason}
              onChange={(e) => setBulkReason(e.target.value)}
              rows={3}
              placeholder={bulkModal.type === 'publish' ? 'Mensagem pública amigável...' : 'Motivo operacional...'}
              className="w-full px-3 py-2 border rounded-lg text-sm mb-4 dark:bg-gray-700 dark:border-gray-600"
            />
            {bulkModal.type === 'resolve' && (
              <p className="text-xs text-yellow-600 dark:text-yellow-400 mb-3">
                Apenas incidentes ativos e já reconhecidos podem ser resolvidos.
              </p>
            )}
            {bulkModal.type === 'close' && (
              <p className="text-xs text-yellow-600 dark:text-yellow-400 mb-3">
                Apenas incidentes com status resolvido podem ser fechados.
              </p>
            )}
            {bulkModal.type === 'publish' && (
              <p className="text-xs text-yellow-600 dark:text-yellow-400 mb-3">
                A mensagem será visível para clientes na Status Page pública.
              </p>
            )}
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => { setBulkModal(null); setBulkReason(''); }}
                className="px-4 py-2 border rounded-lg text-sm"
              >
                Cancelar
              </button>
              <button
                onClick={handleBulkReasonAction}
                disabled={bulkLoading}
                className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg text-sm disabled:opacity-50"
              >
                {bulkLoading ? <RefreshCw className="h-4 w-4 animate-spin" /> : 'Confirmar'}
              </button>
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
