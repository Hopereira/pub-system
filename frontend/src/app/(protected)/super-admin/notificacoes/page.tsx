'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { formatDateTimeBR } from '@/lib/date-br';
import superAdminNotificationService, {
  SuperAdminNotification,
  ListNotificationsResult,
} from '@/services/superAdminNotificationService';
import {
  Bell,
  BellOff,
  ChevronLeft,
  Loader2,
  AlertTriangle,
  ShieldX,
  ShieldAlert,
  ShieldCheck,
  RefreshCw,
  CheckCheck,
  Clock,
  ExternalLink,
} from 'lucide-react';

const SEVERITY_CONFIG: Record<string, { bg: string; border: string; icon: React.ReactNode; label: string }> = {
  critical: {
    bg: 'bg-red-50 dark:bg-red-900/10',
    border: 'border-red-200 dark:border-red-800',
    icon: <ShieldX className="h-4 w-4 text-red-600" />,
    label: 'Crítico',
  },
  warning: {
    bg: 'bg-amber-50 dark:bg-amber-900/10',
    border: 'border-amber-200 dark:border-amber-800',
    icon: <ShieldAlert className="h-4 w-4 text-amber-600" />,
    label: 'Aviso',
  },
  info: {
    bg: 'bg-blue-50 dark:bg-blue-900/10',
    border: 'border-blue-200 dark:border-blue-800',
    icon: <ShieldCheck className="h-4 w-4 text-blue-600" />,
    label: 'Info',
  },
};

const TYPE_LABELS: Record<string, string> = {
  sla_warning: 'SLA próximo de vencer',
  sla_breached: 'SLA violado',
  sla_first_response_breached: 'Primeira resposta violada',
  sla_resolution_breached: 'Resolução violada',
  ticket_critical: 'Ticket crítico',
  ticket_enterprise: 'Ticket Enterprise',
  backup_failed: 'Falha no backup',
  backup_recovered: 'Backup recuperado',
  restore_test_failed: 'Restore test falhou',
  restore_test_recovered: 'Restore test recuperado',
  client_errors_spike: 'Spike de erros frontend',
  api_5xx_spike: 'Spike de erros de API',
  trial_expiring_no_activity: 'Trial expirando',
  trial_suspended: 'Trial suspenso',
  lead_stale: 'Lead sem contato',
  upload_413: 'Falha de upload de produto',
};

const ACTION_ROUTE_LABELS: Record<string, string> = {
  '/super-admin/backups': 'Ver backups',
  '/super-admin/suporte': 'Ver ticket',
  '/super-admin/erros': 'Ver erros',
  '/super-admin/tenants': 'Ver tenant',
  '/super-admin/leads': 'Ver leads',
  '/super-admin/incidentes': 'Ver incidentes',
};

function timeAgo(isoDate: string): string {
  const diff = Date.now() - new Date(isoDate).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'agora mesmo';
  if (m < 60) return `há ${m}min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `há ${h}h`;
  const d = Math.floor(h / 24);
  return `há ${d}d`;
}

export default function NotificacoesPage() {
  const [result, setResult] = useState<ListNotificationsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const limit = 30;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await superAdminNotificationService.list(page, limit);
      setResult(data);
    } catch {
      setError('Não foi possível carregar as notificações.');
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => { load(); }, [load]);

  const handleMarkRead = async (id: string) => {
    setMarkingId(id);
    try {
      await superAdminNotificationService.markRead(id);
      setResult((prev) =>
        prev
          ? {
              ...prev,
              data: prev.data.map((n) => (n.id === id ? { ...n, readAt: new Date().toISOString() } : n)),
              unread: Math.max(0, prev.unread - 1),
            }
          : prev,
      );
    } catch {
      setError('Erro ao marcar como lida.');
    } finally {
      setMarkingId(null);
    }
  };

  const handleMarkAllRead = async () => {
    setMarkingAll(true);
    try {
      await superAdminNotificationService.markAllRead();
      const now = new Date().toISOString();
      setResult((prev) =>
        prev
          ? { ...prev, data: prev.data.map((n) => ({ ...n, readAt: n.readAt ?? now })), unread: 0 }
          : prev,
      );
    } catch {
      setError('Erro ao marcar todas como lidas.');
    } finally {
      setMarkingAll(false);
    }
  };

  const totalPages = result ? Math.ceil(result.total / limit) : 1;

  return (
    <div className="p-6 space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Link
          href="/super-admin/suporte"
          className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700"
        >
          <ChevronLeft className="h-4 w-4 text-gray-500" />
        </Link>
        <div className="p-3 bg-amber-100 dark:bg-amber-900/30 rounded-xl">
          <Bell className="h-6 w-6 text-amber-600" />
        </div>
        <div>
          <h1 className="text-2xl font-bold">Notificações</h1>
          <p className="text-muted-foreground text-sm">
            {result
              ? `${result.total} notificação(ões) — ${result.unread} não lida(s)`
              : 'Alertas de SLA e tickets críticos'}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {result && result.unread > 0 && (
            <button
              onClick={handleMarkAllRead}
              disabled={markingAll}
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-green-50 hover:bg-green-100 text-green-700 border border-green-200 rounded-lg disabled:opacity-50"
            >
              {markingAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCheck className="h-3.5 w-3.5" />}
              Marcar todas como lidas
            </button>
          )}
          <button
            onClick={load}
            disabled={loading}
            className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700"
            title="Atualizar"
          >
            <RefreshCw className={`h-4 w-4 text-gray-500 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm flex items-center gap-2">
          <AlertTriangle className="h-4 w-4" />
          {error}
          <button onClick={() => setError(null)} className="ml-auto">✕</button>
        </div>
      )}

      {loading && !result ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
        </div>
      ) : !result || result.data.length === 0 ? (
        <div className="text-center py-16 text-gray-400">
          <BellOff className="h-12 w-12 mx-auto mb-3 opacity-30" />
          <p className="font-medium">Nenhuma notificação</p>
          <p className="text-sm mt-1">Alertas de SLA e tickets críticos aparecerão aqui.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {result.data.map((n: SuperAdminNotification) => {
            const cfg = SEVERITY_CONFIG[n.severity] ?? SEVERITY_CONFIG.info;
            const isRead = !!n.readAt;
            return (
              <div
                key={n.id}
                className={`rounded-xl border p-4 transition-opacity ${cfg.bg} ${cfg.border} ${isRead ? 'opacity-60' : ''}`}
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex-shrink-0">{cfg.icon}</div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm">{n.title}</span>
                      {!isRead && (
                        <span className="inline-block w-2 h-2 rounded-full bg-blue-500 flex-shrink-0" />
                      )}
                      <span className="text-xs text-gray-400 ml-auto whitespace-nowrap">
                        {timeAgo(n.createdAt)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                      <span className="text-xs text-gray-500">
                        {TYPE_LABELS[n.type] ?? n.type}
                      </span>
                      {n.severity !== 'info' && (
                        <span className={`text-xs font-medium ${n.severity === 'critical' ? 'text-red-600' : 'text-amber-600'}`}>
                          {cfg.label}
                        </span>
                      )}
                    </div>
                    {n.message && (
                      <p className="text-xs text-gray-600 dark:text-gray-400 mt-1 leading-relaxed">
                        {n.message}
                      </p>
                    )}
                    <div className="flex items-center gap-3 mt-2">
                      {n.actionRoute && (
                        <Link
                          href={n.actionRoute}
                          className="flex items-center gap-1 text-xs text-blue-600 hover:underline"
                        >
                          <ExternalLink className="h-3 w-3" />
                          {ACTION_ROUTE_LABELS[n.actionRoute] ?? 'Ver detalhes'}
                        </Link>
                      )}
                      {!n.actionRoute && n.sourceId && (
                        <Link
                          href="/super-admin/suporte"
                          className="flex items-center gap-1 text-xs text-blue-600 hover:underline"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Ver ticket
                        </Link>
                      )}
                      {isRead ? (
                        <span className="flex items-center gap-1 text-xs text-gray-400">
                          <Clock className="h-3 w-3" />
                          Lida em {formatDateTimeBR(n.readAt!)}
                        </span>
                      ) : (
                        <button
                          onClick={() => handleMarkRead(n.id)}
                          disabled={markingId === n.id}
                          className="text-xs text-gray-500 hover:text-gray-700 flex items-center gap-1 disabled:opacity-50"
                        >
                          {markingId === n.id
                            ? <Loader2 className="h-3 w-3 animate-spin" />
                            : <CheckCheck className="h-3 w-3" />}
                          Marcar como lida
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-sm">
              <span className="text-gray-500">{result.total} no total</span>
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
  );
}
