'use client';

import { useEffect, useState, useCallback } from 'react';
import { formatDateTimeBR } from '@/lib/date-br';
import superAdminAuditService, {
  AuditLogItem,
  AuditLogFilters,
  AUDIT_ACTION_LABELS,
  AUDIT_SEVERITY_CONFIG,
} from '@/services/superAdminAuditService';
import {
  ShieldCheck,
  Search,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Loader2,
  AlertTriangle,
  Clock,
  User,
  Eye,
  X,
  Server,
  ArrowRight,
} from 'lucide-react';
import { useRouter } from 'next/navigation';

const SEVERITIES = ['info', 'success', 'warning', 'error', 'critical'];
const LIMIT = 50;

function JsonBlock({ data }: { data: unknown }) {
  if (!data) return <span className="text-gray-400 text-xs">—</span>;
  return (
    <pre className="text-xs bg-gray-50 rounded p-2 overflow-auto max-h-48 whitespace-pre-wrap break-all border">
      {JSON.stringify(data, null, 2)}
    </pre>
  );
}

export default function SuperAdminAuditoriaPage() {
  const router = useRouter();
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<AuditLogFilters>({});
  const [selectedLog, setSelectedLog] = useState<AuditLogItem | null>(null);

  const totalPages = Math.ceil(total / LIMIT);

  const load = useCallback(async (currentPage: number, currentFilters: AuditLogFilters, currentSearch: string) => {
    setLoading(true);
    setLoadErr(null);
    try {
      const result = await superAdminAuditService.listAuditLogs({
        ...currentFilters,
        search: currentSearch || undefined,
        page: currentPage,
        limit: LIMIT,
      });
      setLogs(result.items);
      setTotal(result.total);
    } catch {
      setLoadErr('Erro ao carregar audit logs.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(page, filters, search);
  }, [page, filters, load]);

  const handleSearch = () => {
    setPage(1);
    load(1, filters, search);
  };

  const handleFilterChange = (key: keyof AuditLogFilters, value: string) => {
    const next = { ...filters, [key]: value || undefined };
    setFilters(next);
    setPage(1);
    load(1, next, search);
  };

  const severityConfig = (s: string) => AUDIT_SEVERITY_CONFIG[s] ?? { label: s, className: 'bg-gray-100 text-gray-700' };
  const actionLabel = (a: string) => AUDIT_ACTION_LABELS[a] ?? a;

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-900 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Auditoria</h1>
            <p className="text-sm text-gray-500">Log forense de todas as ações críticas</p>
          </div>
        </div>
        <button
          onClick={() => load(page, filters, search)}
          className="flex items-center gap-2 text-sm text-gray-600 hover:text-gray-900 border rounded-lg px-3 py-2"
        >
          <RefreshCw className="w-4 h-4" />
          Atualizar
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border p-4 flex flex-wrap gap-3">
        {/* Search */}
        <div className="flex items-center gap-2 border rounded-lg px-3 py-2 flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-gray-400" />
          <input
            className="text-sm outline-none w-full"
            placeholder="Buscar por ação, email, entidade..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          />
          {search && (
            <button onClick={() => { setSearch(''); load(1, filters, ''); }}>
              <X className="w-3 h-3 text-gray-400" />
            </button>
          )}
        </div>

        {/* Severity */}
        <select
          className="border rounded-lg px-3 py-2 text-sm text-gray-700 bg-white"
          value={filters.severity ?? ''}
          onChange={(e) => handleFilterChange('severity', e.target.value)}
        >
          <option value="">Todas severidades</option>
          {SEVERITIES.map((s) => (
            <option key={s} value={s}>{AUDIT_SEVERITY_CONFIG[s]?.label ?? s}</option>
          ))}
        </select>

        {/* Source */}
        <select
          className="border rounded-lg px-3 py-2 text-sm text-gray-700 bg-white"
          value={filters.source ?? ''}
          onChange={(e) => handleFilterChange('source', e.target.value)}
        >
          <option value="">Todas origens</option>
          <option value="support">Suporte</option>
          <option value="client_errors">Erros Frontend</option>
          <option value="timeline">Timeline</option>
          <option value="super_admin">Super Admin</option>
        </select>

        {/* dateFrom */}
        <input
          type="date"
          className="border rounded-lg px-3 py-2 text-sm text-gray-700"
          value={filters.dateFrom ?? ''}
          onChange={(e) => handleFilterChange('dateFrom', e.target.value)}
        />
        <input
          type="date"
          className="border rounded-lg px-3 py-2 text-sm text-gray-700"
          value={filters.dateTo ?? ''}
          onChange={(e) => handleFilterChange('dateTo', e.target.value)}
        />

        <button
          onClick={handleSearch}
          className="bg-slate-900 text-white text-sm rounded-lg px-4 py-2 hover:bg-slate-700"
        >
          Buscar
        </button>
      </div>

      {/* Error */}
      {loadErr && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-center gap-2 text-red-700 text-sm">
          <AlertTriangle className="w-4 h-4" />
          {loadErr}
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-xl border overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16 gap-3 text-gray-500">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>Carregando...</span>
          </div>
        ) : logs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-2 text-gray-400">
            <ShieldCheck className="w-10 h-10" />
            <p className="text-sm">Nenhum registro encontrado</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b">
                <tr>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Data/Hora</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Ação</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Entidade</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Ator</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Severidade</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Tenant</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {logs.map((log) => {
                  const sv = severityConfig(log.severity);
                  return (
                    <tr key={log.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 text-gray-500 whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatDateTimeBR(log.createdAt)}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-medium text-gray-900">{actionLabel(log.action)}</td>
                      <td className="px-4 py-3 text-gray-600">
                        {log.entityName}
                        {log.entityId && (
                          <span className="text-xs text-gray-400 ml-1 font-mono">{log.entityId.slice(0, 8)}…</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-gray-600">
                        <div className="flex items-center gap-1">
                          <User className="w-3 h-3" />
                          {log.funcionarioEmail ?? '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${sv.className}`}>
                          {sv.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-500 text-xs font-mono">
                        {log.tenantId ? (
                          <button
                            onClick={() => router.push(`/super-admin/tenants?highlight=${log.tenantId}`)}
                            className="text-blue-600 hover:underline"
                          >
                            {log.tenantId.slice(0, 8)}…
                          </button>
                        ) : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          onClick={() => setSelectedLog(log)}
                          className="text-gray-400 hover:text-gray-700"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-sm text-gray-600">
          <span>{total} registros</span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="flex items-center gap-1 border rounded-lg px-3 py-2 disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" /> Anterior
            </button>
            <span>{page} / {totalPages}</span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="flex items-center gap-1 border rounded-lg px-3 py-2 disabled:opacity-40"
            >
              Próximo <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {selectedLog && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between p-5 border-b sticky top-0 bg-white rounded-t-2xl">
              <div className="flex items-center gap-3">
                <ShieldCheck className="w-5 h-5 text-slate-700" />
                <div>
                  <p className="font-semibold text-gray-900">{actionLabel(selectedLog.action)}</p>
                  <p className="text-xs text-gray-500" title="Horário de Brasília">{formatDateTimeBR(selectedLog.createdAt)}</p>
                </div>
              </div>
              <button onClick={() => setSelectedLog(null)} className="text-gray-400 hover:text-gray-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {/* Meta */}
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-xs text-gray-500 mb-1">Ator</p>
                  <p className="font-medium flex items-center gap-1">
                    <User className="w-3 h-3 text-gray-400" />
                    {selectedLog.funcionarioEmail ?? '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 mb-1">Severidade</p>
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${severityConfig(selectedLog.severity).className}`}>
                    {severityConfig(selectedLog.severity).label}
                  </span>
                </div>
                <div>
                  <p className="text-xs text-gray-500 mb-1">Entidade</p>
                  <p className="font-medium">{selectedLog.entityName}</p>
                  {selectedLog.entityId && <p className="text-xs text-gray-400 font-mono">{selectedLog.entityId}</p>}
                </div>
                <div>
                  <p className="text-xs text-gray-500 mb-1">Tenant</p>
                  <p className="text-xs font-mono text-gray-700">{selectedLog.tenantId ?? '—'}</p>
                </div>
                {selectedLog.ipAddress && (
                  <div>
                    <p className="text-xs text-gray-500 mb-1">IP</p>
                    <p className="text-xs font-mono">{selectedLog.ipAddress}</p>
                  </div>
                )}
                {selectedLog.endpoint && (
                  <div>
                    <p className="text-xs text-gray-500 mb-1">Endpoint</p>
                    <p className="text-xs font-mono">{selectedLog.method} {selectedLog.endpoint}</p>
                  </div>
                )}
                {selectedLog.requestId && (
                  <div className="col-span-2">
                    <p className="text-xs text-gray-500 mb-1">Request ID</p>
                    <p className="text-xs font-mono text-gray-700">{selectedLog.requestId}</p>
                  </div>
                )}
              </div>

              {/* Motivo */}
              {selectedLog.reason && (
                <div>
                  <p className="text-xs text-gray-500 mb-1 uppercase tracking-wide">Motivo</p>
                  <p className="text-sm text-gray-700 bg-gray-50 rounded-lg p-3">{selectedLog.reason}</p>
                </div>
              )}

              {/* Description */}
              {selectedLog.description && (
                <div>
                  <p className="text-xs text-gray-500 mb-1 uppercase tracking-wide">Descrição</p>
                  <p className="text-sm text-gray-700 bg-gray-50 rounded-lg p-3">{selectedLog.description}</p>
                </div>
              )}

              {/* User Agent */}
              {selectedLog.userAgent && (
                <div>
                  <p className="text-xs text-gray-500 mb-1 uppercase tracking-wide flex items-center gap-1">
                    <Server className="w-3 h-3" /> User Agent
                  </p>
                  <p className="text-xs text-gray-600 bg-gray-50 rounded-lg p-2 break-all">{selectedLog.userAgent}</p>
                </div>
              )}

              {/* Before / After */}
              {(selectedLog.oldData || selectedLog.newData) && (
                <div>
                  <p className="text-xs text-gray-500 mb-2 uppercase tracking-wide flex items-center gap-1">
                    <ArrowRight className="w-3 h-3" /> Antes / Depois
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs text-gray-400 mb-1">Antes</p>
                      <JsonBlock data={selectedLog.oldData} />
                    </div>
                    <div>
                      <p className="text-xs text-gray-400 mb-1">Depois</p>
                      <JsonBlock data={selectedLog.newData} />
                    </div>
                  </div>
                </div>
              )}

              {/* Tenant link */}
              {selectedLog.tenantId && (
                <button
                  onClick={() => {
                    setSelectedLog(null);
                    router.push(`/super-admin/tenants?highlight=${selectedLog.tenantId}`);
                  }}
                  className="w-full flex items-center justify-center gap-2 text-sm text-blue-600 border border-blue-200 rounded-lg py-2 hover:bg-blue-50"
                >
                  Abrir tenant <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
