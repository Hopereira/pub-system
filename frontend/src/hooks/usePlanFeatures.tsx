'use client';

import { useState, useEffect, useCallback } from 'react';
import api from '@/services/api';

/**
 * Features disponíveis na plataforma
 */
export enum Feature {
  // Básicas (todos os planos)
  PEDIDOS = 'pedidos',
  COMANDAS = 'comandas',
  MESAS = 'mesas',
  PRODUTOS = 'produtos',
  FUNCIONARIOS = 'funcionarios',
  CARDAPIO_DIGITAL = 'cardapio_digital',
  
  // Intermediárias (BASIC+)
  CLIENTES = 'clientes',
  AVALIACOES = 'avaliacoes',
  EVENTOS = 'eventos',
  PONTOS_ENTREGA = 'pontos_entrega',
  
  // Avançadas configuráveis pela Gestão de Planos
  ANALYTICS = 'analytics',
  RELATORIOS_AVANCADOS = 'relatorios_avancados',
  MEDALHAS = 'medalhas',
  TURNOS = 'turnos',
  CAIXA_AVANCADO = 'caixa_avancado',
  
  // Recursos corporativos configuráveis pela Gestão de Planos
  API_EXTERNA = 'api_externa',
  WEBHOOKS = 'webhooks',
  WHITE_LABEL = 'white_label',
  MULTI_UNIDADE = 'multi_unidade',
  SUPORTE_PRIORITARIO = 'suporte_prioritario',

  // Configurações avançadas configuráveis por plano
  SLUG_URL = 'slug_url',
  BACKUP_EXPORT = 'backup_export',
  MEDIA_MANAGER = 'media_manager',
}

export interface PlanLimits {
  maxMesas: number;
  maxFuncionarios: number;
  maxProdutos: number;
  maxAmbientes: number;
  maxEventos: number;
  storageGB: number;
}

export interface PlanInfo {
  plano: string;
  features: Record<string, boolean>;
  limits: PlanLimits;
  allFeatures: string[];
  tenantId?: string;
  tenantNome?: string;
}

const FEATURE_LABELS: Record<string, string> = {
  [Feature.CAIXA_AVANCADO]: 'Relatórios financeiros avançados',
  [Feature.ANALYTICS]: 'Relatórios e analytics',
  [Feature.EVENTOS]: 'Eventos',
  [Feature.PONTOS_ENTREGA]: 'Pontos de entrega',
  [Feature.MEDIA_MANAGER]: 'Mídias e fotos',
  [Feature.BACKUP_EXPORT]: 'Exportação manual de dados JSON',
  [Feature.SLUG_URL]: 'Slug e URL pública',
};

// Cache de módulo: evita que Sidebar + MobileMenu façam 2 chamadas simultâneas
let _planFeaturesCache: { data: PlanInfo; timestamp: number } | null = null;
let _planFeaturesInflight: Promise<PlanInfo> | null = null;
const PLAN_CACHE_TTL = 60000; // 60 segundos

const PLAN_FALLBACK: PlanInfo = {
  plano: 'FREE',
  features: { pedidos: true, comandas: true, mesas: true, produtos: true, funcionarios: true, cardapio_digital: true },
  limits: { maxMesas: 5, maxFuncionarios: 2, maxProdutos: 30, maxAmbientes: 1, maxEventos: 0, storageGB: 1 },
  allFeatures: ['pedidos', 'comandas', 'mesas', 'produtos', 'funcionarios'],
};

/** Invalida o cache do plano — use na página de plano para garantir dado fresco */
export function invalidatePlanFeaturesCache(): void {
  _planFeaturesCache = null;
  _planFeaturesInflight = null;
}

async function fetchPlanFeatures(): Promise<PlanInfo> {
  const now = Date.now();
  if (_planFeaturesCache && (now - _planFeaturesCache.timestamp < PLAN_CACHE_TTL)) {
    return _planFeaturesCache.data;
  }
  if (_planFeaturesInflight) {
    return _planFeaturesInflight;
  }
  _planFeaturesInflight = api.get('/plan/features')
    .then(res => {
      _planFeaturesCache = { data: res.data, timestamp: Date.now() };
      _planFeaturesInflight = null;
      return res.data as PlanInfo;
    })
    .catch(err => {
      _planFeaturesInflight = null;
      throw err;
    });
  return _planFeaturesInflight;
}

/**
 * Hook para verificar features disponíveis no plano atual
 * 
 * @example
 * const { hasFeature, isLoading } = usePlanFeatures();
 * 
 * if (!hasFeature(Feature.ANALYTICS)) {
 *   return <FeatureGate feature={Feature.ANALYTICS}>...</FeatureGate>;
 * }
 */
export function usePlanFeatures() {
  const [planInfo, setPlanInfo] = useState<PlanInfo | null>(
    _planFeaturesCache?.data ?? null // usa cache imediatamente se disponível
  );
  const [loading, setLoading] = useState(!_planFeaturesCache);
  const [error, setError] = useState<string | null>(null);

  // Carregar features do plano
  useEffect(() => {
    const loadFeatures = async () => {
      try {
        setLoading(true);
        const data = await fetchPlanFeatures();
        setPlanInfo(data);
      } catch (err: any) {
        setError(err.response?.data?.message || 'Erro ao carregar plano');
        setPlanInfo(PLAN_FALLBACK);
      } finally {
        setLoading(false);
      }
    };

    loadFeatures();
  }, []);

  /**
   * Verifica se uma feature está disponível no plano atual
   */
  const hasFeature = useCallback(
    (feature: Feature | string): boolean => {
      if (!planInfo) return false;
      return planInfo.features[feature] === true;
    },
    [planInfo]
  );

  /**
   * Verifica se um limite foi atingido
   */
  const checkLimit = useCallback(
    (limitType: keyof PlanLimits, currentCount: number): boolean => {
      if (!planInfo) return false;
      const limit = planInfo.limits[limitType];
      if (limit === -1) return true; // Ilimitado
      return currentCount < limit;
    },
    [planInfo]
  );

  /**
   * Retorna o limite de um tipo específico
   */
  const getLimit = useCallback(
    (limitType: keyof PlanLimits): number => {
      if (!planInfo) return 0;
      return planInfo.limits[limitType];
    },
    [planInfo]
  );

  /**
   * Retorna o plano atual
   */
  const currentPlan = planInfo?.plano || 'FREE';

  /**
   * Verifica se é plano gratuito
   */
  const isFree = currentPlan === 'FREE';

  /**
   * Verifica se é plano pago
   */
  const isPaid = ['BASIC', 'PRO', 'ENTERPRISE'].includes(currentPlan);

  /**
   * Verifica se é plano PRO ou superior
   */
  const isPro = ['PRO', 'ENTERPRISE'].includes(currentPlan);

  /**
   * Verifica se é plano ENTERPRISE
   */
  const isEnterprise = currentPlan === 'ENTERPRISE';

  return {
    planInfo,
    loading,
    error,
    hasFeature,
    checkLimit,
    getLimit,
    currentPlan,
    isFree,
    isPaid,
    isPro,
    isEnterprise,
  };
}

/**
 * Componente para mostrar prompt de upgrade quando feature não está disponível
 */
export function FeatureGate({
  feature,
  children,
  fallback,
}: {
  feature: Feature | string;
  children: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  const { hasFeature, loading } = usePlanFeatures();
  const featureLabel = FEATURE_LABELS[String(feature)] ?? String(feature);
  const isCaixaAvancado = feature === Feature.CAIXA_AVANCADO;

  if (loading) {
    return null;
  }

  if (!hasFeature(feature)) {
    if (fallback) {
      return <>{fallback}</>;
    }
    
    return (
      <div className="p-6 rounded-lg border border-amber-200 bg-amber-50">
        <div className="text-center max-w-xl mx-auto">
          <h3 className="text-lg font-semibold text-gray-900 mb-2">
            {isCaixaAvancado
              ? 'Relatórios financeiros avançados não estão disponíveis para este plano.'
              : 'Recurso indisponível no plano atual.'}
          </h3>
          <p className="text-gray-600 mb-4">
            {isCaixaAvancado
              ? 'A liberação deste recurso depende da configuração do plano pelo Super Admin.'
              : (
                <>
                  <strong>{featureLabel}</strong> está sujeito à configuração do plano atual pela Gestão de Planos.
                </>
              )}
          </p>
          <button
            onClick={() => window.location.href = '/dashboard/configuracoes/plano'}
            className="px-4 py-2 bg-gray-900 text-white rounded-lg hover:bg-gray-800 transition"
          >
            Ver configuração do plano
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

export default usePlanFeatures;
