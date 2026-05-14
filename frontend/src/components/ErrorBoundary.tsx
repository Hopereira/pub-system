'use client';

import React from 'react';
import { reportClientError } from '@/lib/client-error-reporter';
import { AlertTriangle, RefreshCw, LifeBuoy } from 'lucide-react';
import Link from 'next/link';

interface Props {
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

interface State {
  hasError: boolean;
  traceId: string | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, traceId: null };
  }

  static getDerivedStateFromError(): State {
    const traceId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    return { hasError: true, traceId };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    const traceId = this.state.traceId ?? undefined;
    reportClientError({
      message: error.message ?? 'React component error',
      stack: error.stack,
      component: info.componentStack?.split('\n')[1]?.trim() ?? undefined,
      errorType: error.name,
      source: 'react-error-boundary',
      severity: 'error',
      frontendTraceId: traceId,
    });
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <ErrorFallback
          traceId={this.state.traceId}
          onRetry={() => this.setState({ hasError: false, traceId: null })}
        />
      );
    }
    return this.props.children;
  }
}

function ErrorFallback({ traceId, onRetry }: { traceId: string | null; onRetry: () => void }) {
  const supportUrl = traceId
    ? `/dashboard/suporte?traceId=${traceId}`
    : '/dashboard/suporte';

  return (
    <div className="min-h-[300px] flex items-center justify-center p-8">
      <div className="max-w-md w-full text-center space-y-6">
        <div className="flex justify-center">
          <div className="p-4 bg-red-100 dark:bg-red-900/20 rounded-full">
            <AlertTriangle className="h-8 w-8 text-red-600" />
          </div>
        </div>

        <div className="space-y-2">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">
            Algo deu errado
          </h2>
          <p className="text-gray-500 dark:text-gray-400 text-sm leading-relaxed">
            Ocorreu um erro inesperado nesta tela. Nosso time foi notificado automaticamente.
          </p>
          {process.env.NODE_ENV === 'development' && traceId && (
            <p className="text-xs text-gray-400 font-mono mt-2">Trace: {traceId}</p>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <button
            onClick={onRetry}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm transition-colors"
          >
            <RefreshCw className="h-4 w-4" />
            Tentar novamente
          </button>
          <Link
            href={supportUrl}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 border rounded-lg text-gray-600 hover:bg-gray-50 text-sm transition-colors"
          >
            <LifeBuoy className="h-4 w-4" />
            Reportar problema
          </Link>
        </div>
      </div>
    </div>
  );
}
