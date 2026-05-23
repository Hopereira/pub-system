'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import supportService, {
  SupportTicket,
  SupportTicketDetail,
  SupportAttachment,
  TenantSupportNotification,
  CreateTicketPayload,
  TicketCategory,
  TicketPriority,
  CATEGORY_LABELS,
  PRIORITY_LABELS,
  STATUS_LABELS,
  STATUS_COLORS,
  PRIORITY_COLORS,
  ATTACHMENT_ALLOWED_MIME_TYPES,
  ATTACHMENT_MAX_FILE_MB,
  ATTACHMENT_MAX_FILES,
} from '@/services/supportService';
import {
  LifeBuoy,
  Plus,
  ChevronLeft,
  Loader2,
  AlertTriangle,
  MessageSquare,
  Send,
  Crown,
  Clock,
  ShieldCheck,
  ShieldAlert,
  ShieldX,
  Paperclip,
  X,
  Download,
  FileText,
  Image,
  Bell,
  CheckCheck,
} from 'lucide-react';
import type { SlaStatus } from '@/services/supportService';

type View = 'list' | 'new' | 'detail';

const CATEGORIES: { value: TicketCategory; label: string }[] = (Object.keys(CATEGORY_LABELS) as TicketCategory[]).map(
  (k) => ({ value: k, label: CATEGORY_LABELS[k] }),
);

const PRIORITIES: { value: TicketPriority; label: string }[] = (Object.keys(PRIORITY_LABELS) as TicketPriority[]).map(
  (k) => ({ value: k, label: PRIORITY_LABELS[k] }),
);

export default function SuportePage() {
  const { user } = useAuth();
  const [view, setView] = useState<View>('list');
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [selectedTicket, setSelectedTicket] = useState<SupportTicketDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState<CreateTicketPayload>({ title: '', category: 'outro', priority: 'medium' });
  const [formLoading, setFormLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [comment, setComment] = useState('');
  const [commentLoading, setCommentLoading] = useState(false);

  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<SupportAttachment[]>([]);
  const [attachLoading, setAttachLoading] = useState(false);

  const [notifications, setNotifications] = useState<TenantSupportNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifLoading, setNotifLoading] = useState(false);

  const loadNotifications = async () => {
    setNotifLoading(true);
    try {
      const res = await supportService.listNotifications(1, 10);
      setNotifications(res.data);
      setUnreadCount(res.unread);
    } catch {
      // silently ignore
    } finally {
      setNotifLoading(false);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await supportService.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // silently ignore
    }
  };

  const isPrioritario = (user as any)?.planCode === 'ENTERPRISE';

  const loadTickets = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await supportService.listMyTickets();
      setTickets(data);
    } catch {
      setError('Não foi possível carregar seus chamados. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTickets();
    loadNotifications();
  }, []);

  const openDetail = async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const [data, atts] = await Promise.all([
        supportService.getTicket(id),
        supportService.listAttachments(id).catch(() => [] as SupportAttachment[]),
      ]);
      setSelectedTicket(data);
      setAttachments(atts);
      setView('detail');
      const related = notifications.filter((n) => !n.isRead && n.supportTicketId === id);
      if (related.length > 0) {
        await Promise.all(related.map((n) => supportService.markNotificationRead(n.id).catch(() => {})));
        setNotifications((prev) => prev.map((n) => n.supportTicketId === id ? { ...n, isRead: true } : n));
        setUnreadCount((prev) => Math.max(0, prev - related.length));
      }
    } catch {
      setError('Não foi possível abrir o chamado.');
    } finally {
      setLoading(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    const files = Array.from(e.target.files ?? []);
    for (const f of files) {
      if (!ATTACHMENT_ALLOWED_MIME_TYPES.includes(f.type)) {
        setFileError(`Tipo não permitido: ${f.type}. Use PNG, JPEG, WebP, PDF ou TXT.`);
        return;
      }
      if (f.size > ATTACHMENT_MAX_FILE_MB * 1024 * 1024) {
        setFileError(`Arquivo "${f.name}" excede ${ATTACHMENT_MAX_FILE_MB}MB.`);
        return;
      }
    }
    const next = [...pendingFiles, ...files].slice(0, ATTACHMENT_MAX_FILES);
    setPendingFiles(next);
    e.target.value = '';
  };

  const removePending = (idx: number) => setPendingFiles((prev) => prev.filter((_, i) => i !== idx));

  const handleDownload = async (att: SupportAttachment) => {
    try {
      const { signedUrl, originalFileName } = await supportService.getAttachmentDownloadUrl(att.ticketId, att.id);
      const a = document.createElement('a');
      a.href = signedUrl;
      a.download = originalFileName;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    } catch {
      // silently ignore
    }
  };

  const handleDeleteAttachment = async (att: SupportAttachment) => {
    try {
      await supportService.deleteAttachment(att.ticketId, att.id);
      setAttachments((prev) => prev.filter((a) => a.id !== att.id));
    } catch {
      // silently ignore
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.title.trim().length < 5) {
      setFormError('O título precisa ter pelo menos 5 caracteres.');
      return;
    }
    setFormLoading(true);
    setFormError(null);
    try {
      const ticket = await supportService.createTicket(form);
      for (const file of pendingFiles) {
        await supportService.uploadAttachment(ticket.id, file).catch(() => {});
      }
      setForm({ title: '', category: 'outro', priority: 'medium' });
      setPendingFiles([]);
      await loadTickets();
      setView('list');
    } catch (err: any) {
      setFormError(err?.response?.data?.message || 'Não foi possível enviar. Tente novamente.');
    } finally {
      setFormLoading(false);
    }
  };

  const handleAddComment = async () => {
    if (!selectedTicket || comment.trim().length < 2) return;
    setCommentLoading(true);
    try {
      const added = await supportService.addComment(selectedTicket.id, comment.trim());
      setSelectedTicket((prev) =>
        prev ? { ...prev, comments: [...(prev.comments ?? []), added] } : prev,
      );
      setComment('');
    } catch {
      // silently fail
    } finally {
      setCommentLoading(false);
    }
  };

  const statusBadge = (status: string) => {
    const color = STATUS_COLORS[status as keyof typeof STATUS_COLORS] ?? 'bg-gray-100 text-gray-600';
    const label = STATUS_LABELS[status as keyof typeof STATUS_LABELS] ?? status;
    return <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${color}`}>{label}</span>;
  };

  const priorityBadge = (priority: string) => {
    const color = PRIORITY_COLORS[priority as keyof typeof PRIORITY_COLORS] ?? 'bg-gray-100 text-gray-600';
    const label = PRIORITY_LABELS[priority as keyof typeof PRIORITY_LABELS] ?? priority;
    return <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${color}`}>{label}</span>;
  };

  const slaBadge = (slaStatus: SlaStatus | null | undefined, slaPolicy: string | null | undefined) => {
    if (!slaStatus || slaStatus === 'not_started') return null;
    const breached = slaStatus === 'first_response_breached' || slaStatus === 'resolution_breached';
    const met = slaStatus === 'first_response_met' || slaStatus === 'resolution_met';
    if (breached) return (
      <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">
        <ShieldX className="h-3 w-3" />SLA violado
      </span>
    );
    if (met) return (
      <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700">
        <ShieldCheck className="h-3 w-3" />SLA cumprido
      </span>
    );
    return (
      <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-700">
        <ShieldAlert className="h-3 w-3" />{slaPolicy ?? 'SLA ativo'}
      </span>
    );
  };

  const formatDue = (isoDate: string | null | undefined) => {
    if (!isoDate) return null;
    const d = new Date(isoDate);
    const now = new Date();
    const diffH = (d.getTime() - now.getTime()) / 3600000;
    if (diffH < 0) return <span className="text-red-600 font-medium">Venceu {d.toLocaleString('pt-BR')}</span>;
    if (diffH < 2) return <span className="text-orange-600 font-medium">Vence em {Math.round(diffH * 60)}min</span>;
    return <span>{d.toLocaleString('pt-BR')}</span>;
  };

  return (
    <div className="p-6 space-y-6 max-w-3xl mx-auto">
      {/* Header */}
      <div className="flex items-center gap-4">
        <div className="p-3 bg-blue-100 dark:bg-blue-900/30 rounded-xl">
          <LifeBuoy className="h-6 w-6 text-blue-600" />
        </div>
        <div>
          <h1 className="text-2xl font-bold">Suporte</h1>
          <p className="text-muted-foreground text-sm">
            {view === 'list' && 'Seus chamados abertos e histórico'}
            {view === 'new' && 'Abrir novo chamado'}
            {view === 'detail' && 'Detalhes do chamado'}
          </p>
        </div>
        {isPrioritario && (
          <div className="ml-auto flex items-center gap-1.5 px-3 py-1.5 bg-amber-100 text-amber-800 rounded-full text-xs font-medium">
            <Crown className="h-3.5 w-3.5" />
            Suporte Prioritário
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm flex items-center gap-2">
          <AlertTriangle className="h-4 w-4" />
          {error}
        </div>
      )}

      {/* ── LIST VIEW ── */}
      {view === 'list' && (
        <div className="space-y-4">
          <button
            onClick={() => setView('new')}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm"
          >
            <Plus className="h-4 w-4" />
            Reportar problema
          </button>

          {/* Painel de notificações */}
          {(notifications.length > 0 || notifLoading) && (
            <div className="bg-white dark:bg-gray-800 rounded-xl border">
              <div className="p-3 border-b flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-blue-500" />
                  <span className="font-medium text-sm">Notificações do suporte</span>
                  {unreadCount > 0 && (
                    <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-xs font-bold text-white">
                      {unreadCount}
                    </span>
                  )}
                </div>
                {unreadCount > 0 && (
                  <button
                    onClick={handleMarkAllRead}
                    className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    Marcar todas como lidas
                  </button>
                )}
              </div>
              <div className="divide-y">
                {notifLoading && notifications.length === 0 ? (
                  <div className="flex justify-center py-4"><Loader2 className="h-4 w-4 animate-spin text-gray-400" /></div>
                ) : (
                  notifications.map((n) => (
                    <button
                      key={n.id}
                      onClick={() => n.supportTicketId ? openDetail(n.supportTicketId) : undefined}
                      className={`w-full text-left px-4 py-3 flex items-start gap-3 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors ${
                        !n.isRead ? 'bg-blue-50 dark:bg-blue-900/10' : ''
                      }`}
                    >
                      <Bell className={`h-4 w-4 mt-0.5 shrink-0 ${
                        n.severity === 'success' ? 'text-green-500' :
                        n.severity === 'warning' ? 'text-amber-500' : 'text-blue-500'
                      }`} />
                      <div className="flex-1 min-w-0">
                        <p className={`text-sm ${!n.isRead ? 'font-semibold' : 'font-medium'}`}>{n.title}</p>
                        {n.message && <p className="text-xs text-gray-500 mt-0.5 truncate">{n.message}</p>}
                        <p className="text-xs text-gray-400 mt-0.5">{new Date(n.createdAt).toLocaleString('pt-BR')}</p>
                      </div>
                      {!n.isRead && <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0 mt-1.5" />}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {loading ? (
            <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>
          ) : tickets.length === 0 ? (
            <div className="text-center py-12 text-gray-400">
              <LifeBuoy className="h-12 w-12 mx-auto mb-3 opacity-30" />
              <p className="font-medium">Nenhum chamado aberto</p>
              <p className="text-sm mt-1">Quando precisar de ajuda, clique em "Reportar problema".</p>
            </div>
          ) : (
            <div className="space-y-2">
              {tickets.map((t) => {
                const hasUnread = notifications.some((n) => !n.isRead && n.supportTicketId === t.id);
                return (
                <button
                  key={t.id}
                  onClick={() => openDetail(t.id)}
                  className={`w-full text-left p-4 bg-white dark:bg-gray-800 rounded-xl border hover:shadow-md transition-all ${
                    hasUnread ? 'border-blue-400 ring-1 ring-blue-300' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate">{t.title}</p>
                      <p className="text-xs text-gray-500 mt-0.5">{CATEGORY_LABELS[t.category as TicketCategory] ?? t.category}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      {statusBadge(t.status)}
                      {priorityBadge(t.priority)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 mt-2 text-xs text-gray-400">
                    <Clock className="h-3 w-3" />
                    {new Date(t.createdAt).toLocaleDateString('pt-BR')}
                    {hasUnread && (
                      <span className="ml-auto flex items-center gap-1 text-blue-600 font-medium">
                        <Bell className="h-3 w-3" />
                        Nova resposta
                      </span>
                    )}
                  </div>
                </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── NEW TICKET VIEW ── */}
      {view === 'new' && (
        <div className="space-y-4">
          <button
            onClick={() => setView('list')}
            className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700"
          >
            <ChevronLeft className="h-4 w-4" />
            Voltar
          </button>

          <div className="bg-blue-50 dark:bg-blue-900/20 rounded-xl p-4 text-sm text-blue-800 dark:text-blue-300">
            <strong>Conte o que aconteceu.</strong> Não precisa usar termos técnicos.
            O sistema vai enviar automaticamente algumas informações da sua tela para ajudar o suporte.
          </div>

          <form onSubmit={handleSubmit} className="bg-white dark:bg-gray-800 rounded-xl border p-5 space-y-4">
            {formError && (
              <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" />
                {formError}
              </div>
            )}

            <div>
              <label className="block text-sm font-medium mb-1">Resumo do problema *</label>
              <input
                type="text"
                placeholder="Ex: Não consigo abrir uma comanda"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg text-sm"
                maxLength={120}
                required
              />
              <p className="text-xs mt-1">
                {form.title.trim().length > 0 && form.title.trim().length < 5
                  ? <span className="text-red-500">Mínimo 5 caracteres ({form.title.trim().length}/5)</span>
                  : <span className="text-gray-400">{form.title.length}/120</span>
                }
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Qual área do sistema? *</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as TicketCategory })}
                className="w-full px-3 py-2 border rounded-lg text-sm"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Qual a urgência?</label>
              <select
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value as TicketPriority })}
                className="w-full px-3 py-2 border rounded-lg text-sm"
              >
                {PRIORITIES.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Descreva com mais detalhes (opcional)</label>
              <textarea
                value={form.description ?? ''}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Descreva o passo a passo do que aconteceu, mensagem de erro, etc."
                rows={4}
                className="w-full px-3 py-2 border rounded-lg text-sm resize-none"
                maxLength={5000}
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1 flex items-center gap-1.5">
                <Paperclip className="h-4 w-4" />
                Anexar arquivos (opcional, máx. {ATTACHMENT_MAX_FILES})
              </label>
              <label className="cursor-pointer inline-flex items-center gap-2 px-3 py-2 border border-dashed rounded-lg text-sm text-gray-500 hover:bg-gray-50 transition-colors">
                <Plus className="h-4 w-4" />
                Selecionar arquivo
                <input type="file" className="hidden" accept={ATTACHMENT_ALLOWED_MIME_TYPES.join(',')} multiple onChange={handleFileSelect} />
              </label>
              <p className="text-xs text-gray-400 mt-1">PNG, JPEG, WebP, PDF, TXT — máx. {ATTACHMENT_MAX_FILE_MB}MB cada</p>
              {fileError && (
                <p className="text-xs text-red-600 mt-1 flex items-center gap-1"><AlertTriangle className="h-3 w-3" />{fileError}</p>
              )}
              {pendingFiles.length > 0 && (
                <div className="mt-2 space-y-1">
                  {pendingFiles.map((f, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs bg-gray-50 rounded px-2 py-1">
                      {f.type.startsWith('image/') ? <Image className="h-3.5 w-3.5 text-blue-500" /> : <FileText className="h-3.5 w-3.5 text-gray-500" />}
                      <span className="truncate flex-1">{f.name}</span>
                      <span className="text-gray-400">{(f.size / 1024).toFixed(0)}KB</span>
                      <button type="button" onClick={() => removePending(i)} className="text-gray-400 hover:text-red-500"><X className="h-3.5 w-3.5" /></button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <p className="text-xs text-gray-400">
              ℹ️ Serão enviados automaticamente: endereço da tela atual, navegador e sistema operacional.
              Nenhuma senha, cookie ou dado pessoal é enviado.
            </p>

            {!formLoading && form.title.trim().length < 5 && (
              <p className="text-xs text-amber-600 flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5" />
                Preencha o resumo do problema para habilitar o envio.
              </p>
            )}

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setView('list')}
                className="flex-1 px-4 py-2 border rounded-lg hover:bg-gray-50 text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={formLoading || form.title.trim().length < 5}
                className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 text-sm flex items-center justify-center gap-2"
              >
                {formLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                {formLoading ? 'Enviando...' : 'Enviar chamado'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── DETAIL VIEW ── */}
      {view === 'detail' && selectedTicket && (
        <div className="space-y-4">
          <button
            onClick={() => { setView('list'); setSelectedTicket(null); }}
            className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700"
          >
            <ChevronLeft className="h-4 w-4" />
            Voltar
          </button>

          <div className="bg-white dark:bg-gray-800 rounded-xl border p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-semibold text-lg">{selectedTicket.title}</h2>
              <div className="flex flex-col items-end gap-1">
                {statusBadge(selectedTicket.status)}
                {priorityBadge(selectedTicket.priority)}
                {slaBadge(selectedTicket.slaStatus, selectedTicket.slaPolicy)}
              </div>
            </div>
            <div className="flex flex-wrap gap-3 text-xs text-gray-500">
              <span>Categoria: <strong>{CATEGORY_LABELS[selectedTicket.category as TicketCategory] ?? selectedTicket.category}</strong></span>
              <span>Aberto em: <strong>{new Date(selectedTicket.createdAt).toLocaleDateString('pt-BR')}</strong></span>
              {selectedTicket.resolvedAt && (
                <span>Resolvido em: <strong>{new Date(selectedTicket.resolvedAt).toLocaleDateString('pt-BR')}</strong></span>
              )}
            </div>
            {selectedTicket.slaPolicy && (
              <div className="bg-blue-50 dark:bg-blue-900/20 rounded-lg p-3 text-xs space-y-1.5">
                <p className="font-medium text-blue-800 dark:text-blue-300 flex items-center gap-1">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Nível de suporte: {selectedTicket.slaPolicy}
                </p>
                {selectedTicket.firstResponseDueAt && !selectedTicket.firstRespondedAt && (
                  <p className="text-blue-700 dark:text-blue-400">
                    Prazo de primeira resposta: {formatDue(selectedTicket.firstResponseDueAt)}
                  </p>
                )}
                {selectedTicket.firstRespondedAt && (
                  <p className="text-green-700 dark:text-green-400 flex items-center gap-1">
                    <ShieldCheck className="h-3 w-3" />
                    Primeira resposta em {new Date(selectedTicket.firstRespondedAt).toLocaleString('pt-BR')}
                  </p>
                )}
                {selectedTicket.resolutionDueAt && !selectedTicket.resolvedAt && (
                  <p className="text-blue-700 dark:text-blue-400">
                    Prazo de resolução: {formatDue(selectedTicket.resolutionDueAt)}
                  </p>
                )}
              </div>
            )}
            {selectedTicket.description && (
              <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">{selectedTicket.description}</p>
            )}
          </div>

          {/* Attachments */}
          {attachments.length > 0 && (
            <div className="bg-white dark:bg-gray-800 rounded-xl border">
              <div className="p-4 border-b flex items-center gap-2">
                <Paperclip className="h-4 w-4 text-gray-500" />
                <span className="font-medium text-sm">Anexos ({attachments.length})</span>
              </div>
              <div className="p-4 space-y-2">
                {attachments.map((att) => (
                  <div key={att.id} className="flex items-center gap-2 text-sm">
                    {att.mimeType.startsWith('image/') ? <Image className="h-4 w-4 text-blue-500 shrink-0" /> : <FileText className="h-4 w-4 text-gray-500 shrink-0" />}
                    <span className="truncate flex-1">{att.originalFileName}</span>
                    <span className="text-xs text-gray-400">{(att.sizeBytes / 1024).toFixed(0)}KB</span>
                    <button
                      onClick={() => handleDownload(att)}
                      className="p-1 text-blue-600 hover:text-blue-800"
                      title="Baixar"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                    {selectedTicket?.status !== 'closed' && selectedTicket?.status !== 'cancelled' && (
                      <button
                        onClick={() => handleDeleteAttachment(att)}
                        className="p-1 text-gray-400 hover:text-red-500"
                        title="Remover"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Upload anexo em ticket existente */}
          {selectedTicket?.status !== 'closed' && selectedTicket?.status !== 'cancelled' && attachments.length < ATTACHMENT_MAX_FILES && (
            <div className="bg-white dark:bg-gray-800 rounded-xl border p-4">
              <label className="block text-sm font-medium mb-2 flex items-center gap-1.5">
                <Paperclip className="h-4 w-4" />
                Adicionar anexo
              </label>
              <label className="cursor-pointer inline-flex items-center gap-2 px-3 py-2 border border-dashed rounded-lg text-sm text-gray-500 hover:bg-gray-50 transition-colors">
                {attachLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                Selecionar arquivo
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
                      const att = await supportService.uploadAttachment(selectedTicket!.id, file);
                      setAttachments((prev) => [...prev, att]);
                    } catch {
                      // silently ignore
                    } finally {
                      setAttachLoading(false);
                      e.target.value = '';
                    }
                  }}
                />
              </label>
              <p className="text-xs text-gray-400 mt-1">PNG, JPEG, WebP, PDF, TXT — máx. {ATTACHMENT_MAX_FILE_MB}MB</p>
            </div>
          )}

          {/* Comments */}
          <div className="bg-white dark:bg-gray-800 rounded-xl border">
            <div className="p-4 border-b flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-gray-500" />
              <span className="font-medium text-sm">Conversa</span>
            </div>
            <div className="p-4 space-y-3 max-h-96 overflow-y-auto">
              {(selectedTicket.comments ?? []).length === 0 ? (
                <p className="text-sm text-gray-400 text-center py-4">Nenhuma mensagem ainda. Nosso suporte responderá em breve.</p>
              ) : (
                (selectedTicket.comments ?? []).map((c) => (
                  <div
                    key={c.id}
                    className={`flex gap-3 ${c.authorType === 'tenant' ? 'flex-row-reverse' : 'flex-row'}`}
                  >
                    <div className={`flex-1 p-3 rounded-xl text-sm max-w-[80%] ${
                      c.authorType === 'tenant'
                        ? 'bg-blue-50 dark:bg-blue-900/20 text-blue-900 dark:text-blue-100'
                        : 'bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-200'
                    }`}>
                      <p className="leading-relaxed">{c.message}</p>
                      <p className="text-xs opacity-60 mt-1">
                        {c.authorType === 'tenant' ? 'Você' : 'Suporte'} · {new Date(c.createdAt).toLocaleString('pt-BR')}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
            {selectedTicket.status !== 'closed' && selectedTicket.status !== 'cancelled' && (
              <div className="p-4 border-t flex gap-2">
                <input
                  type="text"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddComment()}
                  placeholder="Escreva uma mensagem..."
                  className="flex-1 px-3 py-2 border rounded-lg text-sm"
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
            )}
          </div>
        </div>
      )}
    </div>
  );
}
