'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'next/navigation';
import * as Sentry from '@sentry/nextjs';
import { Bug, CheckCircle, AlertTriangle, Info, Send, Zap, Eye, EyeOff } from 'lucide-react';

export default function SentryTestPage() {
  const { user } = useAuth();
  const router = useRouter();

  const [uncaughtSent, setUncaughtSent] = useState(false);
  const [manualSent, setManualSent] = useState(false);
  const [showDsnHint, setShowDsnHint] = useState(false);

  const dsnConfigured = !!process.env.NEXT_PUBLIC_SENTRY_DSN;
  const environment = process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? '(não definido)';

  useEffect(() => {
    if (user && user.cargo !== 'SUPER_ADMIN') {
      router.push('/dashboard');
    }
  }, [user, router]);

  if (!user || user.cargo !== 'SUPER_ADMIN') return null;

  const handleUncaughtError = () => {
    setUncaughtSent(true);
    setTimeout(() => {
      throw new Error('Teste Sentry frontend Pub System — uncaught');
    }, 0);
  };

  const handleManualCapture = () => {
    Sentry.captureException(new Error('Teste Sentry frontend Pub System — manual'));
    setManualSent(true);
  };

  return (
    <div className="p-6 max-w-2xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 bg-orange-100 rounded-xl flex items-center justify-center">
          <Bug className="w-5 h-5 text-orange-600" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-gray-900">Teste de Integração Sentry</h1>
          <p className="text-sm text-gray-500">
            Rota temporária — apenas para validar envio de eventos ao Sentry
          </p>
        </div>
      </div>

      {/* Aviso */}
      <div className="flex items-start gap-3 p-4 bg-amber-50 border border-amber-200 rounded-xl">
        <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
        <div className="text-sm text-amber-800">
          <p className="font-semibold mb-1">Esta página é apenas para testes de integração.</p>
          <p>
            Os erros disparados aqui são sintéticos e não representam falhas reais. Após validar
            a integração, esta rota pode ser removida.
          </p>
        </div>
      </div>

      {/* Status da configuração */}
      <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
        <p className="font-semibold text-sm text-gray-700 flex items-center gap-2">
          <Info className="w-4 h-4 text-blue-500" />
          Status da configuração
        </p>

        <div className="space-y-2 text-sm">
          <div className="flex items-center gap-2">
            {dsnConfigured ? (
              <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-500 flex-shrink-0" />
            )}
            <span className="text-gray-700">
              <span className="font-medium">NEXT_PUBLIC_SENTRY_DSN:</span>{' '}
              {dsnConfigured ? (
                <span className="text-green-700">configurado</span>
              ) : (
                <span className="text-red-600">não configurado — eventos não serão enviados</span>
              )}
            </span>
          </div>

          {dsnConfigured && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowDsnHint((v) => !v)}
                className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600"
              >
                {showDsnHint ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                {showDsnHint ? 'ocultar dica' : 'mostrar dica'}
              </button>
              {showDsnHint && (
                <span className="text-xs text-gray-400 font-mono">
                  https://****@****.ingest.sentry.io/****
                </span>
              )}
            </div>
          )}

          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-blue-400 flex-shrink-0" />
            <span className="text-gray-700">
              <span className="font-medium">Ambiente:</span>{' '}
              <code className="bg-gray-100 px-1.5 py-0.5 rounded text-xs">{environment}</code>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0" />
            <span className="text-gray-700">
              <span className="font-medium">sendDefaultPii:</span>{' '}
              <span className="text-green-700">false</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0" />
            <span className="text-gray-700">
              <span className="font-medium">Tracing / Replay / Logs:</span>{' '}
              <span className="text-green-700">desativados</span>
            </span>
          </div>
        </div>
      </div>

      {/* Botões de teste */}
      <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
        <p className="font-semibold text-sm text-gray-700">Disparar erro de teste</p>

        {/* Erro uncaught via setTimeout */}
        <div className="space-y-2">
          <p className="text-xs text-gray-500">
            <strong>Método 1 — uncaught exception</strong> (via{' '}
            <code className="bg-gray-100 px-1 rounded">setTimeout</code>): dispara um erro não
            tratado, capturado pelo handler global do Sentry.
          </p>
          <button
            onClick={handleUncaughtError}
            disabled={uncaughtSent}
            className="flex items-center gap-2 px-4 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700 disabled:opacity-60 disabled:cursor-not-allowed text-sm font-medium transition-colors"
          >
            <Send className="w-4 h-4" />
            {uncaughtSent ? 'Erro disparado ✓' : 'Disparar erro não tratado'}
          </button>
          {uncaughtSent && (
            <p className="text-xs text-orange-700 bg-orange-50 border border-orange-200 rounded p-2">
              Erro sintético disparado. Verifique{' '}
              <strong>Sentry → Issues</strong> e busque por{' '}
              <code className="bg-orange-100 px-1 rounded">
                Teste Sentry frontend Pub System
              </code>
              .
            </p>
          )}
        </div>

        <hr className="border-gray-100" />

        {/* Captura manual */}
        <div className="space-y-2">
          <p className="text-xs text-gray-500">
            <strong>Método 2 — captura manual</strong> (via{' '}
            <code className="bg-gray-100 px-1 rounded">Sentry.captureException()</code>): envia o
            erro diretamente ao Sentry sem lançar exceção na UI.
          </p>
          <button
            onClick={handleManualCapture}
            disabled={manualSent}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed text-sm font-medium transition-colors"
          >
            <Zap className="w-4 h-4" />
            {manualSent ? 'Capturado manualmente ✓' : 'Capturar manualmente (captureException)'}
          </button>
          {manualSent && (
            <p className="text-xs text-blue-700 bg-blue-50 border border-blue-200 rounded p-2">
              Evento enviado via <code>captureException</code>. Verifique{' '}
              <strong>Sentry → Issues</strong>.
            </p>
          )}
        </div>
      </div>

      {/* Instruções */}
      <div className="bg-gray-50 border border-gray-200 rounded-xl p-5 space-y-2 text-sm text-gray-600">
        <p className="font-semibold text-gray-700">Como verificar no Sentry</p>
        <ol className="list-decimal list-inside space-y-1 text-xs text-gray-500">
          <li>
            Acesse{' '}
            <span className="font-mono bg-gray-100 px-1 rounded">
              sentry.io → codechips → javascript-nextjs → Issues
            </span>
          </li>
          <li>
            Filtre por:{' '}
            <code className="bg-gray-100 px-1 rounded">Teste Sentry frontend Pub System</code>
          </li>
          <li>Se o evento aparecer, a integração está validada.</li>
          <li>
            Se não aparecer em 30s, verifique se{' '}
            <code className="bg-gray-100 px-1 rounded">NEXT_PUBLIC_SENTRY_DSN</code> está
            configurado na Vercel.
          </li>
        </ol>
      </div>

      {/* Segurança */}
      <div className="text-xs text-gray-400 bg-gray-50 border border-gray-100 rounded-lg p-3 space-y-1">
        <p className="font-medium text-gray-500">Dados NÃO enviados ao Sentry nesta página:</p>
        <p>❌ DSN completo — ❌ JWT / tokens — ❌ cookies — ❌ localStorage — ❌ sessionStorage</p>
      </div>
    </div>
  );
}
