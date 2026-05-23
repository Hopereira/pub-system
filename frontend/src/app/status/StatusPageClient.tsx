'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  getPublicStatus,
  PublicStatusResponse,
  STATUS_CONFIG,
  COMPONENT_STATUS_CONFIG,
  PUBLIC_INCIDENT_STATUS_LABELS,
} from '@/services/publicStatusService';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  MinusCircle,
  RefreshCw,
  ExternalLink,
  Clock,
  Activity,
} from 'lucide-react';
import Link from 'next/link';

function StatusDot({ status }: { status: string }) {
  const cfg = COMPONENT_STATUS_CONFIG[status as keyof typeof COMPONENT_STATUS_CONFIG] ?? COMPONENT_STATUS_CONFIG.operational;
  return (
    <span className="relative flex h-2.5 w-2.5 shrink-0">
      {status === 'operational' && (
        <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${cfg.dot} opacity-50`} />
      )}
      <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${cfg.dot}`} />
    </span>
  );
}

function OverallIcon({ status }: { status: string }) {
  const cls = 'h-8 w-8';
  if (status === 'operational') return <CheckCircle2 className={`${cls} text-green-500`} />;
  if (status === 'major_outage') return <XCircle className={`${cls} text-red-500`} />;
  if (status === 'partial_outage') return <AlertTriangle className={`${cls} text-orange-500`} />;
  return <MinusCircle className={`${cls} text-yellow-500`} />;
}

function formatDatePT(iso: string | null | undefined) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

export default function StatusPageClient() {
  const [data, setData] = useState<PublicStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(false);
      const result = await getPublicStatus();
      setData(result);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const interval = setInterval(load, 60_000);
    return () => clearInterval(interval);
  }, [load]);

  const cfg = data ? STATUS_CONFIG[data.overallStatus] : null;

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      {/* Header */}
      <header className="bg-white dark:bg-gray-900 border-b dark:border-gray-800 px-6 py-4">
        <div className="max-w-3xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Activity className="h-6 w-6 text-amber-500" />
            <div>
              <h1 className="text-lg font-bold text-gray-900 dark:text-white">Status do Pub System</h1>
              <p className="text-xs text-gray-500 dark:text-gray-400">Disponibilidade dos serviços em tempo real</p>
            </div>
          </div>
          <button
            onClick={load}
            disabled={loading}
            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border hover:bg-gray-50 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-400 disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-6 py-8 space-y-6">

        {/* Error fallback */}
        {error && !loading && (
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 text-center">
            <AlertTriangle className="h-10 w-10 text-yellow-400 mx-auto mb-3" />
            <p className="text-gray-700 dark:text-gray-300 font-medium">
              Não foi possível carregar o status agora.
            </p>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Tente novamente em instantes.</p>
            <button
              onClick={load}
              className="mt-4 text-sm px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-lg transition-colors"
            >
              Tentar novamente
            </button>
          </div>
        )}

        {/* Loading skeleton */}
        {loading && !data && (
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 animate-pulse">
            <div className="h-8 bg-gray-200 dark:bg-gray-700 rounded w-1/2 mx-auto mb-4" />
            <div className="h-4 bg-gray-100 dark:bg-gray-800 rounded w-3/4 mx-auto" />
          </div>
        )}

        {data && (
          <>
            {/* Overall status banner */}
            <div className={`rounded-xl border p-6 flex items-center gap-4 ${cfg!.bg}`}>
              <OverallIcon status={data.overallStatus} />
              <div>
                <p className={`text-lg font-bold ${cfg!.color}`}>{cfg!.label}</p>
                <p className="text-sm text-gray-600 dark:text-gray-400 mt-0.5">{data.message}</p>
              </div>
            </div>

            {/* Components */}
            <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 overflow-hidden">
              <div className="px-5 py-3 border-b dark:border-gray-700">
                <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300">Componentes</h2>
              </div>
              <div className="divide-y dark:divide-gray-800">
                {data.components.map((comp) => {
                  const cCfg = COMPONENT_STATUS_CONFIG[comp.status];
                  return (
                    <div key={comp.key} className="px-5 py-3 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <StatusDot status={comp.status} />
                        <span className="text-sm text-gray-800 dark:text-gray-200">{comp.name}</span>
                      </div>
                      <span className={`text-xs font-medium ${cCfg.color}`}>{cCfg.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Active incidents */}
            {data.activeIncidents.length > 0 && (
              <div className="rounded-xl border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/30 overflow-hidden">
                <div className="px-5 py-3 border-b border-orange-200 dark:border-orange-800">
                  <h2 className="text-sm font-semibold text-orange-800 dark:text-orange-300 flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4" />
                    Incidentes em andamento ({data.activeIncidents.length})
                  </h2>
                </div>
                <div className="divide-y divide-orange-200 dark:divide-orange-800/50">
                  {data.activeIncidents.map((inc) => (
                    <div key={inc.id} className="px-5 py-4 space-y-1">
                      <div className="flex items-start justify-between gap-3">
                        <p className="font-medium text-sm text-gray-900 dark:text-white">{inc.publicTitle}</p>
                        {inc.publicStatus && (
                          <span className="shrink-0 text-xs px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-900/50 text-orange-700 dark:text-orange-300">
                            {PUBLIC_INCIDENT_STATUS_LABELS[inc.publicStatus] ?? inc.publicStatus}
                          </span>
                        )}
                      </div>
                      {inc.publicMessage && (
                        <p className="text-sm text-gray-600 dark:text-gray-400">{inc.publicMessage}</p>
                      )}
                      <div className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-500 mt-1">
                        <Clock className="h-3 w-3" />
                        Iniciado em {formatDatePT(inc.publicStartedAt)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Recent incidents (resolved) */}
            {data.recentIncidents.length > 0 && (
              <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 overflow-hidden">
                <div className="px-5 py-3 border-b dark:border-gray-700">
                  <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300">Histórico recente (últimos 30 dias)</h2>
                </div>
                <div className="divide-y dark:divide-gray-800">
                  {data.recentIncidents.map((inc) => (
                    <div key={inc.id} className="px-5 py-3 flex items-start gap-3">
                      <CheckCircle2 className="h-4 w-4 text-green-500 mt-0.5 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-gray-800 dark:text-gray-200 font-medium">{inc.publicTitle}</p>
                        {inc.publicMessage && (
                          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 line-clamp-2">{inc.publicMessage}</p>
                        )}
                        <div className="flex gap-3 mt-1 text-xs text-gray-400 dark:text-gray-500">
                          <span>Início: {formatDatePT(inc.publicStartedAt)}</span>
                          {inc.publicResolvedAt && <span>Resolvido: {formatDatePT(inc.publicResolvedAt)}</span>}
                        </div>
                      </div>
                      <span className="shrink-0 text-xs px-2 py-0.5 rounded-full bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-400">
                        Resolvido
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* All clear (no incidents) */}
            {data.activeIncidents.length === 0 && data.recentIncidents.length === 0 && (
              <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 text-center">
                <CheckCircle2 className="h-10 w-10 text-green-400 mx-auto mb-2" />
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  Nenhum incidente nos últimos 30 dias.
                </p>
              </div>
            )}

            {/* Last updated */}
            <p className="text-center text-xs text-gray-400 dark:text-gray-600">
              Última atualização: {formatDatePT(data.lastUpdatedAt)}
              {' · '}Atualiza automaticamente a cada minuto
            </p>
          </>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t dark:border-gray-800 py-6 mt-8">
        <div className="max-w-3xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-sm text-gray-500 dark:text-gray-400">
          <span>© {new Date().getFullYear()} Pub System</span>
          <div className="flex items-center gap-4">
            <Link href="/suporte" className="hover:text-gray-700 dark:hover:text-gray-300 flex items-center gap-1 transition-colors">
              <ExternalLink className="h-3.5 w-3.5" />
              Reportar problema
            </Link>
            <Link href="/central-ajuda" className="hover:text-gray-700 dark:hover:text-gray-300 transition-colors">
              Central de Ajuda
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
