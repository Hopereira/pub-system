'use client';

import { useEffect, useState, useCallback } from 'react';
import superAdminSupportService, { ListTicketsFilters } from '@/services/superAdminSupportService';
import type { SupportTicketDetail, SupportAttachment } from '@/services/supportService';
import {
  CATEGORY_LABELS,
  PRIORITY_LABELS,
  STATUS_LABELS,
  STATUS_COLORS,
  PRIORITY_COLORS,
  TICKET_STATUSES,
  TICKET_PRIORITIES,
  TICKET_CATEGORIES,
  ATTACHMENT_ALLOWED_MIME_TYPES,
  ATTACHMENT_MAX_FILE_MB,
  ATTACHMENT_MAX_FILES,
} from '@/services/supportService';
import type { TicketCategory, TicketPriority, TicketStatus, SupportTicket } from '@/services/supportService';
import superAdminClientErrorService from '@/services/superAdminClientErrorService';
import type { ClientErrorReport } from '@/services/superAdminClientErrorService';
import { SEVERITY_COLORS, SEVERITY_LABELS, SOURCE_LABELS } from '@/services/superAdminClientErrorService';
import {
  LifeBuoy,
  ChevronLeft,
  Loader2,
  AlertTriangle,
  MessageSquare,
  Send,
  CheckCircle,
  XCircle,
  Lock,
  Search,
  RefreshCw,
  Clock,
  UserCircle2,
  Bug,
  Tag,
  Crown,
  Eye,
  ShieldCheck,
  ShieldAlert,
  ShieldX,
  Bell,
  Paperclip,
  Download,
  FileText,
  Image,
  X,
  Plus,
} from 'lucide-react';
import type { SlaStatus } from '@/services/supportService';
import Link from 'next/link';

type View = 'list' | 'detail';

const STATUSES_LIST = TICKET_STATUSES as unknown as string[];
const PRIORITIES_LIST = TICKET_PRIORITIES as unknown as string[];
const CATEGORIES_LIST = TICKET_CATEGORIES as unknown as string[];

export default function SuperAdminSupportPage() {
  const [view, setView] = useState<View>('list');
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const limit = 20;

  const [filters, setFilters] = useState<ListTicketsFilters>({});
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [detail, setDetail] = useState<SupportTicketDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [attachments, setAttachments] = useState<SupportAttachment[]>([]);
  const [attachLoading, setAttachLoading] = useState(false);

  const [comment, setComment] = useState('');
  const [internalComment, setInternalComment] = useState(false);
  const [commentLoading, setCommentLoading] = useState(false);

  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [reasonInput, setReasonInput] = useState('');
  const [relatedErrors, setRelatedErrors] = useState<ClientErrorReport[]>([]);
  const [relatedLoading, setRelatedLoading] = useState(false);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await superAdminSupportService.listTickets({ ...filters, search: search || undefined, page, limit });
      setTickets(result.data);
      setTotal(result.total);
    } catch {
      setError('Não foi possível carregar os tickets.');
    } finally {
      setLoading(false);
    }
  }, [filters, search, page]);

  useEffect(() => { loadTickets(); }, [loadTickets]);

  const openDetail = async (id: string) => {
    setDetailLoading(true);
    setError(null);
    setRelatedErrors([]);
    try {
      const [data, atts] = await Promise.all([
        superAdminSupportService.getTicket(id),
        superAdminSupportService.listAttachments(id).catch(() => [] as SupportAttachment[]),
      ]);
      setDetail(data);
      setAttachments(atts);
      setView('detail');
      setRelatedLoading(true);
      superAdminClientErrorService.getRelatedErrors(id)
        .then(setRelatedErrors)
        .catch(() => {})
        .finally(() => setRelatedLoading(false));
    } catch {
      setError('Não foi possível carregar o ticket.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleStatusChange = async (status: string) => {
    if (!detail) return;
    setActionLoading('status');
    try {
      await superAdminSupportService.updateTicket(detail.id, { status });
      setDetail((prev) => prev ? { ...prev, status: status as TicketStatus } : prev);
    } catch {
      setError('Erro ao atualizar status.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleResolve = async () => {
    if (!detail) return;
    setActionLoading('resolve');
    try {
      const updated = await superAdminSupportService.resolveTicket(detail.id, reasonInput);
      setDetail((prev) => prev ? { ...prev, ...updated } : prev);
      setReasonInput('');
    } catch {
      setError('Erro ao resolver ticket.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleClose = async () => {
    if (!detail) return;
    setActionLoading('close');
    try {
      const updated = await superAdminSupportService.closeTicket(detail.id, reasonInput);
      setDetail((prev) => prev ? { ...prev, ...updated } : prev);
      setReasonInput('');
    } catch {
      setError('Erro ao fechar ticket.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleAddComment = async () => {
    if (!detail || comment.trim().length < 2) return;
    setCommentLoading(true);
    try {
      const added = await superAdminSupportService.addComment(detail.id, comment.trim(), internalComment);
      setDetail((prev) => prev ? { ...prev, comments: [...(prev.comments ?? []), added] } : prev);
      setComment('');
    } catch {
      setError('Erro ao adicionar comentário.');
    } finally {
      setCommentLoading(false);
    }
  };

  const statusBadge = (status: string) => {
    const color = STATUS_COLORS[status as TicketStatus] ?? 'bg-gray-100 text-gray-600';
    const label = STATUS_LABELS[status as TicketStatus] ?? status;
    return <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${color}`}>{label}</span>;
  };

  const priorityBadge = (priority: string) => {
    const color = PRIORITY_COLORS[priority as TicketPriority] ?? 'bg-gray-100 text-gray-600';
    const label = PRIORITY_LABELS[priority as TicketPriority] ?? priority;
    return <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${color}`}>{label}</span>;
  };

  const slaBadge = (slaStatus: SlaStatus | string | null | undefined, slaPolicy?: string | null) => {
    if (!slaStatus || slaStatus === 'not_started') return null;
    const breached = slaStatus === 'first_response_breached' || slaStatus === 'resolution_breached';
    const met = slaStatus === 'first_response_met' || slaStatus === 'resolution_met';
    const waiting = slaStatus === 'waiting_first_response' || slaStatus === 'waiting_resolution';
    if (breached) return (
      <span className="flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium bg-red-100 text-red-700">
        <ShieldX className="h-3 w-3" />SLA violado
      </span>
    );
    if (met) return (
      <span className="flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium bg-green-100 text-green-700">
        <ShieldCheck className="h-3 w-3" />SLA cumprido
      </span>
    );
    if (waiting) return (
      <span className="flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium bg-amber-100 text-amber-700">
        <ShieldAlert className="h-3 w-3" />{slaPolicy ?? 'SLA ativo'}
      </span>
    );
    return null;
  };

  const slaTierBadge = (tier: string | null | undefined) => {
    if (!tier) return null;
    const map: Record<string, string> = { enterprise: 'bg-purple-100 text-purple-700', priority: 'bg-blue-100 text-blue-700', standard: 'bg-gray-100 text-gray-600' };
    return <span className={`px-1.5 py-0.5 rounded text-xs font-medium ${map[tier] ?? 'bg-gray-100 text-gray-600'}`}>{tier}</span>;
  };

  const totalPages = Math.ceil(total / limit);

  return (
    <div className="p-6 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-center gap-4">
        <div className="p-3 bg-blue-100 dark:bg-blue-900/30 rounded-xl">
          <LifeBuoy className="h-6 w-6 text-blue-600" />
        </div>
        <div>
          <h1 className="text-2xl font-bold">Central de Suporte</h1>
          <p className="text-muted-foreground text-sm">
            {view === 'list' ? `${total} ticket(s) no total` : 'Detalhes do ticket'}
          </p>
        </div>
        {view === 'list' && (
          <div className="ml-auto flex items-center gap-2">
            <Link
              href="/super-admin/notificacoes"
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg"
            >
              <Bell className="h-4 w-4" />
              Notificações
            </Link>
            <button onClick={loadTickets} className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700" title="Atualizar">
              <RefreshCw className="h-4 w-4 text-gray-500" />
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm flex items-center gap-2">
          <AlertTriangle className="h-4 w-4" />
          {error}
          <button onClick={() => setError(null)} className="ml-auto text-red-400 hover:text-red-700">✕</button>
        </div>
      )}

      {/* ── LIST VIEW ── */}
      {view === 'list' && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="bg-white dark:bg-gray-800 rounded-xl border p-4 grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="col-span-2 md:col-span-4 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
              <input
                type="text"
                placeholder="Buscar por título ou email..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                className="w-full pl-9 pr-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <select
              value={filters.status ?? ''}
              onChange={(e) => { setFilters({ ...filters, status: e.target.value || undefined }); setPage(1); }}
              className="px-3 py-2 border rounded-lg text-sm"
            >
              <option value="">Todos os status</option>
              {STATUSES_LIST.map((s) => (
                <option key={s} value={s}>{STATUS_LABELS[s as TicketStatus] ?? s}</option>
              ))}
            </select>
            <select
              value={filters.priority ?? ''}
              onChange={(e) => { setFilters({ ...filters, priority: e.target.value || undefined }); setPage(1); }}
              className="px-3 py-2 border rounded-lg text-sm"
            >
              <option value="">Todas as prioridades</option>
              {PRIORITIES_LIST.map((p) => (
                <option key={p} value={p}>{PRIORITY_LABELS[p as TicketPriority] ?? p}</option>
              ))}
            </select>
            <select
              value={filters.category ?? ''}
              onChange={(e) => { setFilters({ ...filters, category: e.target.value || undefined }); setPage(1); }}
              className="px-3 py-2 border rounded-lg text-sm"
            >
              <option value="">Todas as categorias</option>
              {CATEGORIES_LIST.map((c) => (
                <option key={c} value={c}>{CATEGORY_LABELS[c as TicketCategory] ?? c}</option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Plano (FREE, PRO...)"
              value={filters.planCode ?? ''}
              onChange={(e) => { setFilters({ ...filters, planCode: e.target.value || undefined }); setPage(1); }}
              className="px-3 py-2 border rounded-lg text-sm"
            />
            <select
              value={(filters as any).slaStatus ?? ''}
              onChange={(e) => { setFilters({ ...filters, slaStatus: e.target.value || undefined } as any); setPage(1); }}
              className="px-3 py-2 border rounded-lg text-sm"
            >
              <option value="">SLA: todos</option>
              <option value="waiting_first_response">Aguardando resposta</option>
              <option value="first_response_breached">1ª resposta violada</option>
              <option value="first_response_met">1ª resposta cumprida</option>
              <option value="resolution_breached">Resolução violada</option>
              <option value="resolution_met">Resolução cumprida</option>
            </select>
            <select
              value={(filters as any).slaTier ?? ''}
              onChange={(e) => { setFilters({ ...filters, slaTier: e.target.value || undefined } as any); setPage(1); }}
              className="px-3 py-2 border rounded-lg text-sm"
            >
              <option value="">Tier SLA: todos</option>
              <option value="standard">Standard</option>
              <option value="priority">Priority</option>
              <option value="enterprise">Enterprise</option>
            </select>
            <label className="flex items-center gap-1.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={(filters as any).slaOverdue === 'true'}
                onChange={(e) => { setFilters({ ...filters, slaOverdue: e.target.checked ? 'true' : undefined } as any); setPage(1); }}
                className="rounded"
              />
              Apenas SLA vencido
            </label>
          </div>

          {/* Table */}
          {loading ? (
            <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>
          ) : tickets.length === 0 ? (
            <div className="text-center py-12 text-gray-400">
              <LifeBuoy className="h-12 w-12 mx-auto mb-3 opacity-30" />
              <p>Nenhum ticket encontrado</p>
            </div>
          ) : (
            <div className="bg-white dark:bg-gray-800 rounded-xl border overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-700 border-b">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Título</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Categoria</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Prioridade</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Status</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">SLA</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Plano/Tier</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Data</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {tickets.map((t) => {
                    const isBreached = t.slaStatus === 'first_response_breached' || t.slaStatus === 'resolution_breached';
                    return (
                    <tr key={t.id} className={`hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors ${isBreached ? 'bg-red-50/50 dark:bg-red-900/10' : ''}`}>
                      <td className="px-4 py-3">
                        <p className="font-medium truncate max-w-[200px]">{t.title}</p>
                        <p className="text-xs text-gray-400 truncate">{t.createdByEmail}</p>
                      </td>
                      <td className="px-4 py-3 text-gray-500 text-xs">
                        {CATEGORY_LABELS[t.category as TicketCategory] ?? t.category}
                      </td>
                      <td className="px-4 py-3">{priorityBadge(t.priority)}</td>
                      <td className="px-4 py-3">{statusBadge(t.status)}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-1">
                          {slaBadge(t.slaStatus, t.slaPolicy)}
                          {t.firstResponseDueAt && !t.firstRespondedAt && (() => {
                            const due = new Date(t.firstResponseDueAt);
                            const diffH = (due.getTime() - Date.now()) / 3600000;
                            if (diffH < 0) return <span className="text-xs text-red-600">1ª resp. {Math.abs(Math.round(diffH))}h atrasada</span>;
                            if (diffH < 2) return <span className="text-xs text-orange-600">1ª resp. em {Math.round(diffH * 60)}min</span>;
                            return <span className="text-xs text-gray-400">{due.toLocaleDateString('pt-BR')}</span>;
                          })()}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-0.5">
                          {t.planCode ? (
                            <span className={`flex items-center gap-1 text-xs ${t.planCode === 'ENTERPRISE' ? 'text-amber-600 font-semibold' : 'text-gray-400'}`}>
                              {t.planCode === 'ENTERPRISE' && <Crown className="h-3 w-3" />}
                              {t.planCode}
                            </span>
                          ) : <span className="text-gray-300 text-xs">—</span>}
                          {slaTierBadge(t.slaTier)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-400">
                        <div className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {new Date(t.createdAt).toLocaleDateString('pt-BR')}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          onClick={() => openDetail(t.id)}
                          className="p-1.5 rounded-lg hover:bg-blue-50 hover:text-blue-600 transition-colors"
                          title="Ver detalhes"
                        >
                          {detailLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between p-4 border-t text-sm">
                  <span className="text-gray-500">{total} tickets no total</span>
                  <div className="flex gap-2">
                    <button
                      disabled={page <= 1}
                      onClick={() => setPage((p) => p - 1)}
                      className="px-3 py-1 border rounded-lg disabled:opacity-40 hover:bg-gray-50"
                    >
                      Anterior
                    </button>
                    <span className="px-3 py-1 text-gray-600">{page}/{totalPages}</span>
                    <button
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => p + 1)}
                      className="px-3 py-1 border rounded-lg disabled:opacity-40 hover:bg-gray-50"
                    >
                      Próxima
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── DETAIL VIEW ── */}
      {view === 'detail' && detail && (
        <div className="space-y-4">
          <button
            onClick={() => { setView('list'); setDetail(null); loadTickets(); }}
            className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700"
          >
            <ChevronLeft className="h-4 w-4" />
            Voltar para lista
          </button>

          <div className="grid md:grid-cols-3 gap-4">
            {/* Main content */}
            <div className="md:col-span-2 space-y-4">
              {/* Ticket info */}
              <div className="bg-white dark:bg-gray-800 rounded-xl border p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold text-lg">{detail.title}</h2>
                  <div className="flex flex-col items-end gap-1">
                    {statusBadge(detail.status)}
                    {priorityBadge(detail.priority)}
                  </div>
                </div>
                <div className="flex flex-wrap gap-3 text-xs text-gray-500">
                  <span className="flex items-center gap-1"><Tag className="h-3 w-3" />{CATEGORY_LABELS[detail.category as TicketCategory] ?? detail.category}</span>
                  <span className="flex items-center gap-1"><UserCircle2 className="h-3 w-3" />{detail.createdByEmail ?? '—'}</span>
                  {detail.planCode && (
                    <span className={`flex items-center gap-1 ${detail.planCode === 'ENTERPRISE' ? 'text-amber-600 font-semibold' : ''}`}>
                      {detail.planCode === 'ENTERPRISE' && <Crown className="h-3 w-3" />}
                      {detail.planCode}
                    </span>
                  )}
                  <span className="flex items-center gap-1"><Clock className="h-3 w-3" />{new Date(detail.createdAt).toLocaleString('pt-BR')}</span>
                </div>
                {detail.description && (
                  <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">{detail.description}</p>
                )}
                {/* Context */}
                {(detail.route || detail.browser || detail.os) && (
                  <div className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-3 text-xs text-gray-500 space-y-1">
                    <p className="font-medium text-gray-700 dark:text-gray-300">Contexto capturado automaticamente</p>
                    {detail.route && <p>Rota: <code className="bg-white dark:bg-gray-700 px-1 rounded">{detail.route}</code></p>}
                    {detail.browser && <p>Navegador: {detail.browser}</p>}
                    {detail.os && <p>Sistema: {detail.os}</p>}
                    {detail.frontendTraceId && <p>Trace ID: {detail.frontendTraceId}</p>}
                  </div>
                )}
              </div>

              {/* Comments */}
              <div className="bg-white dark:bg-gray-800 rounded-xl border">
                <div className="p-4 border-b flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-gray-500" />
                  <span className="font-medium text-sm">Conversa</span>
                  <span className="ml-auto text-xs text-gray-400">{(detail.comments ?? []).length} mensagem(ns)</span>
                </div>
                <div className="p-4 space-y-3 max-h-96 overflow-y-auto">
                  {(detail.comments ?? []).length === 0 ? (
                    <p className="text-sm text-gray-400 text-center py-4">Sem mensagens ainda.</p>
                  ) : (
                    (detail.comments ?? []).map((c) => (
                      <div key={c.id} className={`flex gap-3 ${c.authorType === 'tenant' ? 'flex-row-reverse' : 'flex-row'}`}>
                        <div className={`flex-1 p-3 rounded-xl text-sm max-w-[80%] ${
                          c.internal
                            ? 'bg-amber-50 dark:bg-amber-900/20 border border-amber-200 text-amber-900 dark:text-amber-100'
                            : c.authorType === 'tenant'
                            ? 'bg-blue-50 dark:bg-blue-900/20 text-blue-900 dark:text-blue-100'
                            : 'bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-200'
                        }`}>
                          {c.internal && <p className="text-xs font-semibold text-amber-600 mb-1 flex items-center gap-1"><Lock className="h-3 w-3" />Nota interna</p>}
                          <p className="leading-relaxed">{c.message}</p>
                          <p className="text-xs opacity-60 mt-1">
                            {c.authorType === 'tenant' ? 'Tenant' : 'Suporte'} · {c.authorName ?? ''} · {new Date(c.createdAt).toLocaleString('pt-BR')}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
                <div className="p-4 border-t space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="internal"
                      checked={internalComment}
                      onChange={(e) => setInternalComment(e.target.checked)}
                      className="rounded"
                    />
                    <label htmlFor="internal" className="text-xs text-amber-700 flex items-center gap-1">
                      <Lock className="h-3 w-3" />
                      Nota interna (invisível para o tenant)
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleAddComment()}
                      placeholder={internalComment ? 'Nota interna para a equipe...' : 'Responder ao tenant...'}
                      className={`flex-1 px-3 py-2 border rounded-lg text-sm ${internalComment ? 'border-amber-300 bg-amber-50' : ''}`}
                      maxLength={5000}
                    />
                    <button
                      onClick={handleAddComment}
                      disabled={commentLoading || comment.trim().length < 2}
                      className="p-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
                    >
                      {commentLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </div>

              {/* Attachments */}
              <div className="bg-white dark:bg-gray-800 rounded-xl border">
                <div className="p-4 border-b flex items-center gap-2">
                  <Paperclip className="h-4 w-4 text-gray-500" />
                  <span className="font-medium text-sm">Anexos</span>
                  <span className="ml-auto text-xs text-gray-400">{attachments.length}/{ATTACHMENT_MAX_FILES}</span>
                </div>
                <div className="p-4 space-y-2">
                  {attachments.length === 0 ? (
                    <p className="text-xs text-gray-400 text-center py-2">Nenhum anexo neste ticket.</p>
                  ) : (
                    attachments.map((att) => (
                      <div key={att.id} className="flex items-center gap-2 text-sm">
                        {att.mimeType.startsWith('image/') ? <Image className="h-4 w-4 text-blue-500 shrink-0" /> : <FileText className="h-4 w-4 text-gray-500 shrink-0" />}
                        <span className="truncate flex-1">{att.originalFileName}</span>
                        <span className="text-xs text-gray-400">{(att.sizeBytes / 1024).toFixed(0)}KB</span>
                        <button
                          onClick={async () => {
                            try {
                              const { signedUrl, originalFileName } = await superAdminSupportService.getAttachmentDownloadUrl(att.ticketId, att.id);
                              const a = document.createElement('a');
                              a.href = signedUrl;
                              a.download = originalFileName;
                              a.target = '_blank';
                              a.rel = 'noopener noreferrer';
                              a.click();
                            } catch {}
                          }}
                          className="p-1 text-blue-600 hover:text-blue-800"
                          title="Baixar"
                        >
                          <Download className="h-4 w-4" />
                        </button>
                        <button
                          onClick={async () => {
                            try {
                              await superAdminSupportService.deleteAttachment(att.ticketId, att.id);
                              setAttachments((prev) => prev.filter((a) => a.id !== att.id));
                            } catch {}
                          }}
                          className="p-1 text-gray-400 hover:text-red-500"
                          title="Remover"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ))
                  )}
                  {attachments.length < ATTACHMENT_MAX_FILES && (
                    <label className="mt-2 cursor-pointer inline-flex items-center gap-2 px-3 py-2 border border-dashed rounded-lg text-xs text-gray-500 hover:bg-gray-50 transition-colors">
                      {attachLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                      Adicionar anexo
                      <input
                        type="file"
                        className="hidden"
                        accept={ATTACHMENT_ALLOWED_MIME_TYPES.join(',')}
                        disabled={attachLoading}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          if (!ATTACHMENT_ALLOWED_MIME_TYPES.includes(file.type)) return;
                          if (file.size > ATTACHMENT_MAX_FILE_MB * 1024 * 1024) return;
                          setAttachLoading(true);
                          try {
                            const att = await superAdminSupportService.uploadAttachment(detail!.id, file);
                            setAttachments((prev) => [...prev, att]);
                          } catch {} finally {
                            setAttachLoading(false);
                            e.target.value = '';
                          }
                        }}
                      />
                    </label>
                  )}
                </div>
              </div>

              {/* Events */}
              {(detail.events ?? []).length > 0 && (
                <div className="bg-white dark:bg-gray-800 rounded-xl border">
                  <div className="p-4 border-b text-sm font-medium text-gray-600">Histórico de eventos</div>
                  <div className="p-4 space-y-2 max-h-48 overflow-y-auto">
                    {(detail.events ?? []).map((ev) => (
                      <div key={ev.id} className="flex items-start gap-2 text-xs text-gray-500">
                        <span className="w-1.5 h-1.5 rounded-full bg-gray-300 mt-1.5 flex-shrink-0" />
                        <div>
                          <span className="font-medium">{ev.type}</span>
                          {ev.message && <span> — {ev.message}</span>}
                          <span className="opacity-60 ml-2">{new Date(ev.createdAt).toLocaleString('pt-BR')}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {/* Related client errors */}
              <div className="bg-white dark:bg-gray-800 rounded-xl border">
                <div className="p-4 border-b flex items-center gap-2">
                  <Bug className="h-4 w-4 text-red-500" />
                  <span className="font-medium text-sm">Erros relacionados</span>
                  {relatedLoading && <Loader2 className="h-3 w-3 animate-spin text-gray-400 ml-auto" />}
                  {!relatedLoading && <span className="ml-auto text-xs text-gray-400">{relatedErrors.length} erro(s)</span>}
                </div>
                <div className="p-4 space-y-2 max-h-56 overflow-y-auto">
                  {relatedLoading ? (
                    <p className="text-xs text-gray-400 text-center py-2">Carregando...</p>
                  ) : relatedErrors.length === 0 ? (
                    <p className="text-xs text-gray-400 text-center py-2">Nenhum erro relacionado encontrado.</p>
                  ) : (
                    relatedErrors.map((e) => (
                      <div key={e.id} className="flex items-start gap-2 p-2 rounded-lg bg-gray-50 dark:bg-gray-700/50 text-xs">
                        <span className={`px-1.5 py-0.5 rounded text-xs font-medium flex-shrink-0 ${SEVERITY_COLORS[e.severity] ?? 'bg-gray-100 text-gray-600'}`}>
                          {SEVERITY_LABELS[e.severity] ?? e.severity}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="truncate font-medium text-gray-700 dark:text-gray-200">{e.message}</p>
                          <p className="text-gray-400 mt-0.5">
                            {SOURCE_LABELS[e.source ?? ''] ?? e.source ?? '—'} · {e.route ?? '—'} · {e.occurrenceCount}x · {new Date(e.lastSeenAt).toLocaleString('pt-BR')}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Sidebar actions */}
            <div className="space-y-4">
              <div className="bg-white dark:bg-gray-800 rounded-xl border p-4 space-y-3">
                <p className="text-sm font-medium">Ações</p>

                <div>
                  <label className="text-xs text-gray-500 mb-1 block">Alterar status</label>
                  <select
                    value={detail.status}
                    onChange={(e) => handleStatusChange(e.target.value)}
                    disabled={actionLoading === 'status'}
                    className="w-full px-3 py-2 border rounded-lg text-sm"
                  >
                    {STATUSES_LIST.map((s) => (
                      <option key={s} value={s}>{STATUS_LABELS[s as TicketStatus] ?? s}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs text-gray-500 mb-1 block">Motivo (para resolver/fechar)</label>
                  <input
                    type="text"
                    value={reasonInput}
                    onChange={(e) => setReasonInput(e.target.value)}
                    placeholder="Opcional"
                    className="w-full px-3 py-2 border rounded-lg text-sm"
                  />
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={handleResolve}
                    disabled={!!actionLoading || detail.status === 'resolved' || detail.status === 'closed'}
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-40 text-sm"
                  >
                    {actionLoading === 'resolve' ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />}
                    Resolver
                  </button>
                  <button
                    onClick={handleClose}
                    disabled={!!actionLoading || detail.status === 'closed'}
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 disabled:opacity-40 text-sm"
                  >
                    {actionLoading === 'close' ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                    Fechar
                  </button>
                </div>
              </div>

              {/* Ticket metadata */}
              <div className="bg-white dark:bg-gray-800 rounded-xl border p-4 space-y-2 text-xs text-gray-500">
                <p className="font-medium text-gray-700 dark:text-gray-300 text-sm">Informações</p>
                <p>ID: <code className="bg-gray-50 dark:bg-gray-700 px-1 rounded text-gray-600">{detail.id.slice(0, 8)}…</code></p>
                <p>Tenant: <code className="bg-gray-50 dark:bg-gray-700 px-1 rounded text-gray-600">{detail.tenantId?.slice(0, 8) ?? '—'}…</code></p>
                {detail.resolvedAt && <p>Resolvido: {new Date(detail.resolvedAt).toLocaleDateString('pt-BR')}</p>}
                {detail.closedAt && <p>Fechado: {new Date(detail.closedAt).toLocaleDateString('pt-BR')}</p>}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
