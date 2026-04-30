'use client';

import { AlertCircle, TrendingUp } from 'lucide-react';
import Link from 'next/link';
import { PlanLimits } from '@/hooks/usePlanFeatures';

interface PlanUsageBannerProps {
  /** Tipo de limite do plano (ex: 'maxFuncionarios') */
  limitType: keyof PlanLimits;
  /** Contagem atual de itens */
  current: number;
  /** Limite máximo do plano (-1 = ilimitado) */
  max: number;
  /** Label amigável no singular (ex: 'funcionário') */
  label: string;
  /** Label no plural (ex: 'funcionários') */
  labelPlural?: string;
}

const PLAN_UPGRADE_URL = '/dashboard/configuracoes/plano';

/**
 * Banner que exibe o uso atual vs. limite do plano.
 * - Verde/neutro: abaixo de 80%
 * - Amarelo/aviso: entre 80% e 99%
 * - Vermelho/crítico: no limite (100%)
 * 
 * Quando o limite é -1 (ilimitado), o banner não é renderizado.
 */
export function PlanUsageBanner({
  current,
  max,
  label,
  labelPlural,
}: PlanUsageBannerProps) {
  if (max === -1 || max === 0) return null;

  const plural = labelPlural ?? `${label}s`;
  const atLimit = current >= max;
  const nearLimit = !atLimit && current >= Math.floor(max * 0.8);

  if (!atLimit && !nearLimit) return null;

  if (atLimit) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 mb-4">
        <div className="flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>
            Limite atingido: <strong>{current}/{max}</strong> {plural}. Não é possível adicionar mais.
          </span>
        </div>
        <Link
          href={PLAN_UPGRADE_URL}
          className="shrink-0 rounded-md bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-700 transition-colors"
        >
          Ver planos
        </Link>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-yellow-200 bg-yellow-50 px-4 py-3 text-sm text-yellow-800 mb-4">
      <div className="flex items-center gap-2">
        <TrendingUp className="h-4 w-4 shrink-0" />
        <span>
          Quase no limite: <strong>{current}/{max}</strong> {plural} utilizados.
        </span>
      </div>
      <Link
        href={PLAN_UPGRADE_URL}
        className="shrink-0 rounded-md bg-yellow-600 px-3 py-1 text-xs font-semibold text-white hover:bg-yellow-700 transition-colors"
      >
        Ver planos
      </Link>
    </div>
  );
}
