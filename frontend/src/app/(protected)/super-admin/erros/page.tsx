'use client';

import { useEffect, useState, useCallback } from 'react';
import { formatDateTimeBR } from '@/lib/date-br';
import superAdminClientErrorService, {
  ClientErrorReport,
  ListErrorsFilters,
  SEVERITY_COLORS,
  SEVERITY_LABELS,
  SOURCE_LABELS,
} from '@/services/superAdminClientErrorService';
import {
  Bug,
  Search,
  RefreshCw,
  ChevronLeft,
  Loader2,
  AlertTriangle,
  Clock,
  Layers,
  Eye,
  Link2,
  X,
} from 'lucide-react';
import { RunbookPanel } from '@/components/runbooks/RunbookPanel';
import runbooksService, { RunbookDefinition } from '@/services/runbooksService';
import superAdminIncidentService from '@/services/superAdminIncidentService';

type View = 'list' | 'detail';

const SEVERITIES = ['info', 'warning', 'error', 'critical'];

export default function SuperAdminErrosPage() {
  const [view, setView] = useState<View>('list');
  const [errors, setErrors] = useState<ClientErrorReport[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const limit = 20;

  const [filters, setFilters] = useState<ListErrorsFilters>({});
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [detail, setDetail] = useState<ClientErrorReport | null>(null);

  const [linkTicketId, setLinkTicketId] = useState('');
  const [linkLoading, setLinkLoading] = useState(false);
  const [suggestedRunbook, setSuggestedRunbook] = useState<RunbookDefinition | null>(null);
  const [runbookLoading, setRunbookLoading] = useState(false);
  const [convertLoading, setConvertLoading] = useState(false);
  const [convertedIncidentId, setConvertedIncidentId] = useState<string | null>(null);
  const [convertMessage, setConvertMessage] = useState<string | null>(null);

  const loadErrors = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await superAdminClientErrorService.listErrors({
        ...filters,
        search: search || undefined,
        page,
        limit,
      });
      setErrors(result.data);
      setTotal(result.total);
    } catch {
      setError('Não foi possível carregar os erros.');
    } finally {
      setLoading(false);
    }
  }, [filters, search, page]);

  useEffect(() => { loadErrors(); }, [loadErrors]);

  const openDetail = async (id: string) => {
    setLoading(true);
    setSuggestedRunbook(null);
    try {
      const d = await superAdminClientErrorService.getError(id);
      setDetail(d);
      setView('detail');
      // Tentar sugerir runbook baseado na rota e severidade do erro
      if (d.severity === 'critical' || d.severity === 'error') {
        setRunbookLoading(true);
        try {
          const rb = await runbooksService.recommend({
            source: d.route ?? d.source ?? '',
            service: 'frontend',
            severity: d.severity,
          });
          setSuggestedRunbook(rb);
        } catch {
          // silent
        } finally {
          setRunbookLoading(false);
        }
      }
    } catch {
      setError('Não foi possível carregar o erro.');
    } finally {
      setLoading(false);
    }
  };

  const handleConvertToIncident = async () => {
    if (!detail) return;
    setConvertLoading(true);
    setConvertMessage(null);
    try {
      const result = await superAdminIncidentService.createFromClientError(detail.id);
      setConvertedIncidentId(result.incident.id);
      setConvertMessage(result.message);
    } catch (e: any) {
      setConvertMessage(e?.response?.data?.message || 'Erro ao converter em incidente');
    } finally {
      setConvertLoading(false);
    }
  };

  const handleLinkTicket = async () => {
    if (!detail || !linkTicketId.trim()) return;
    setLinkLoading(true);
    try {
      await superAdminClientErrorService.linkErrorToTicket(detail.id, linkTicketId.trim());
      setDetail((prev) => prev ? { ...prev, supportTicketId: linkTicketId.trim() } : prev);
      setLinkTicketId('');
    } catch {
      setError('Erro ao vincular ticket.');
    } finally {
      setLinkLoading(false);
    }
  };

  const totalPages = Math.ceil(total / limit);

  const severityBadge = (s: string) => (
    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${SEVERITY_COLORS[s] ?? 'bg-gray-100 text-gray-600'}`}>
      {SEVERITY_LABELS[s] ?? s}
    </span>
  );

  return (
    <div className="p-6 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-center gap-4">
        <div className="p-3 bg-red-100 dark:bg-red-900/30 rounded-xl">
          <Bug className="h-6 w-6 text-red-600" />
        </div>
        <div>
          <h1 className="text-2xl font-bold">Erros Frontend</h1>
          <p className="text-muted-foreground text-sm">
            {view === 'list' ? `${total} erro(s) registrados` : 'Detalhes do erro'}
          </p>
        </div>
        {view === 'list' && (
          <button onClick={loadErrors} className="ml-auto p-2 rounded-lg hover:bg-gray-100" title="Atualizar">
            <RefreshCw className="h-4 w-4 text-gray-500" />
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm flex items-center gap-2">
          <AlertTriangle className="h-4 w-4" />
          {error}
          <button onClick={() => setError(null)} className="ml-auto"><X className="h-4 w-4" /></button>
        </div>
      )}

      {/* ── LIST ── */}
      {view === 'list' && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="bg-white dark:bg-gray-800 rounded-xl border p-4 grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="col-span-2 md:col-span-4 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
              <input
                type="text"
                placeholder="Buscar na mensagem ou rota..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                className="w-full pl-9 pr-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <select
              value={filters.severity ?? ''}
              onChange={(e) => { setFilters({ ...filters, severity: e.target.value || undefined }); setPage(1); }}
              className="px-3 py-2 border rounded-lg text-sm"
            >
              <option value="">Toda severidade</option>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>{SEVERITY_LABELS[s] ?? s}</option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Rota (ex: /dashboard)"
              value={filters.route ?? ''}
              onChange={(e) => { setFilters({ ...filters, route: e.target.value || undefined }); setPage(1); }}
              className="px-3 py-2 border rounded-lg text-sm"
            />
            <input
              type="text"
              placeholder="Tenant ID"
              value={filters.tenantId ?? ''}
              onChange={(e) => { setFilters({ ...filters, tenantId: e.target.value || undefined }); setPage(1); }}
              className="px-3 py-2 border rounded-lg text-sm"
            />
            <input
              type="text"
              placeholder="Trace ID"
              value={filters.frontendTraceId ?? ''}
              onChange={(e) => { setFilters({ ...filters, frontendTraceId: e.target.value || undefined }); setPage(1); }}
              className="px-3 py-2 border rounded-lg text-sm"
            />
          </div>

          {loading ? (
            <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>
          ) : errors.length === 0 ? (
            <div className="text-center py-12 text-gray-400">
              <Bug className="h-12 w-12 mx-auto mb-3 opacity-30" />
              <p>Nenhum erro registrado</p>
            </div>
          ) : (
            <div className="bg-white dark:bg-gray-800 rounded-xl border overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-700 border-b">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Mensagem</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Rota</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Severidade</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Fonte</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Ocorr.</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Última vez</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {errors.map((e) => (
                    <tr key={e.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                      <td className="px-4 py-3">
                        <p className="font-medium truncate max-w-[240px]">{e.message}</p>
                        {e.errorType && <p className="text-xs text-gray-400">{e.errorType}</p>}
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-500 font-mono truncate max-w-[140px]">
                        {e.route ?? '—'}
                      </td>
                      <td className="px-4 py-3">{severityBadge(e.severity)}</td>
                      <td className="px-4 py-3 text-xs text-gray-500">
                        {SOURCE_LABELS[e.source ?? ''] ?? e.source ?? '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span className="flex items-center gap-1 text-xs font-medium">
                          <Layers className="h-3 w-3 text-gray-400" />
                          {e.occurrenceCount}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-400">
                        <div className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatDateTimeBR(e.lastSeenAt)}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          onClick={() => openDetail(e.id)}
                          className="p-1.5 rounded-lg hover:bg-red-50 hover:text-red-600"
                          title="Ver detalhes"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {totalPages > 1 && (
                <div className="flex items-center justify-between p-4 border-t text-sm">
                  <span className="text-gray-500">{total} erros no total</span>
                  <div className="flex gap-2">
                    <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1 border rounded-lg disabled:opacity-40">Anterior</button>
                    <span className="px-3 py-1 text-gray-600">{page}/{totalPages}</span>
                    <button disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1 border rounded-lg disabled:opacity-40">Próxima</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── DETAIL ── */}
      {view === 'detail' && detail && (
        <div className="space-y-4">
          <button onClick={() => { setView('list'); setDetail(null); }} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700">
            <ChevronLeft className="h-4 w-4" />
            Voltar
          </button>

          <div className="grid md:grid-cols-3 gap-4">
            {/* Main */}
            <div className="md:col-span-2 space-y-4">
              <div className="bg-white dark:bg-gray-800 rounded-xl border p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold">{detail.message}</h2>
                  {severityBadge(detail.severity)}
                </div>
                <div className="flex flex-wrap gap-3 text-xs text-gray-500">
                  {detail.source && <span>Fonte: <strong>{SOURCE_LABELS[detail.source] ?? detail.source}</strong></span>}
                  {detail.errorType && <span>Tipo: <strong>{detail.errorType}</strong></span>}
                  {detail.route && <span>Rota: <code className="bg-gray-50 px-1 rounded">{detail.route}</code></span>}
                  {detail.browser && <span>Navegador: {detail.browser}</span>}
                  {detail.os && <span>OS: {detail.os}</span>}
                  {detail.apiStatusCode && <span>Status API: <strong>{detail.apiStatusCode}</strong></span>}
                  {detail.apiUrl && <span>URL API: <code className="bg-gray-50 px-1 rounded truncate max-w-[200px] inline-block">{detail.apiUrl}</code></span>}
                </div>
                <div className="flex gap-4 text-xs text-gray-400">
                  <span><Layers className="h-3 w-3 inline mr-1" />{detail.occurrenceCount} ocorrência(s)</span>
                  <span>Primeiro: {formatDateTimeBR(detail.firstSeenAt)}</span>
                  <span>Último: {formatDateTimeBR(detail.lastSeenAt)}</span>
                </div>
              </div>

              {/* Stack trace */}
              {detail.stack && (
                <div className="bg-gray-900 rounded-xl p-4">
                  <p className="text-xs text-gray-400 mb-2 font-medium">Stack trace</p>
                  <pre className="text-xs text-green-400 overflow-auto max-h-64 leading-relaxed whitespace-pre-wrap break-all">
                    {detail.stack}
                  </pre>
                </div>
              )}

              {/* Frontend trace */}
              {detail.frontendTraceId && (
                <div className="bg-blue-50 dark:bg-blue-900/20 rounded-xl p-4 text-xs text-blue-800 dark:text-blue-200">
                  <p className="font-semibold mb-1">Frontend Trace ID</p>
                  <code className="font-mono">{detail.frontendTraceId}</code>
                </div>
              )}
            </div>

            {/* Sidebar */}
            <div className="space-y-4">
              <div className="bg-white dark:bg-gray-800 rounded-xl border p-4 space-y-3">
                <p className="text-sm font-medium">Informações</p>
                <div className="text-xs text-gray-500 space-y-1">
                  <p>ID: <code className="bg-gray-50 px-1 rounded">{detail.id.slice(0, 8)}…</code></p>
                  <p>Tenant: <code className="bg-gray-50 px-1 rounded">{detail.tenantId?.slice(0, 8) ?? '—'}…</code></p>
                  {detail.funcionarioEmail && <p>Usuário: {detail.funcionarioEmail}</p>}
                  {detail.role && <p>Cargo: {detail.role}</p>}
                  {detail.component && <p>Componente: {detail.component}</p>}
                  {detail.supportTicketId && (
                    <p className="text-blue-600 font-medium">Ticket vinculado: {detail.supportTicketId.slice(0, 8)}…</p>
                  )}
                </div>
              </div>

              {/* Runbook sugerido */}
              {(runbookLoading || suggestedRunbook) && (
                <div className="space-y-2">
                  {runbookLoading && (
                    <div className="flex items-center gap-2 text-xs text-gray-400 py-2">
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Buscando runbook...
                    </div>
                  )}
                  {!runbookLoading && suggestedRunbook && (
                    <RunbookPanel
                      runbook={suggestedRunbook}
                      collapsed={true}
                    />
                  )}
                </div>
              )}

              {/* Converter em Incidente */}
              {(detail.severity === 'critical' || detail.severity === 'error') && (
                <div className="bg-white dark:bg-gray-800 rounded-xl border border-orange-200 dark:border-orange-800 p-4 space-y-3">
                  <p className="text-sm font-medium flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 text-orange-500" /> Converter em Incidente
                  </p>
                  <p className="text-xs text-gray-500">
                    Cria ou vincula um incidente operacional a partir deste erro, com impacto e runbook sugeridos automaticamente.
                  </p>
                  {convertMessage && (
                    <p className={`text-xs ${convertedIncidentId ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                      {convertMessage}
                      {convertedIncidentId && (
                        <a href="/super-admin/incidentes" className="ml-1 underline">Ver incidentes →</a>
                      )}
                    </p>
                  )}
                  <button
                    onClick={handleConvertToIncident}
                    disabled={convertLoading || !!convertedIncidentId}
                    className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700 disabled:opacity-40 text-sm"
                  >
                    {convertLoading ? <RefreshCw className="h-4 w-4 animate-spin" /> : <AlertTriangle className="h-4 w-4" />}
                    {convertedIncidentId ? 'Já convertido' : 'Criar incidente'}
                  </button>
                </div>
              )}

              {/* Link to ticket */}
              <div className="bg-white dark:bg-gray-800 rounded-xl border p-4 space-y-3">
                <p className="text-sm font-medium">Vincular a ticket</p>
                <input
                  type="text"
                  value={linkTicketId}
                  onChange={(e) => setLinkTicketId(e.target.value)}
                  placeholder="UUID do ticket"
                  className="w-full px-3 py-2 border rounded-lg text-xs font-mono"
                />
                <button
                  onClick={handleLinkTicket}
                  disabled={linkLoading || !linkTicketId.trim()}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-40 text-sm"
                >
                  {linkLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
                  Vincular
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
