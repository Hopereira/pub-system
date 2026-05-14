import { TenantPlano } from '../../common/tenant/entities/tenant.entity';

export type SlaStatus =
  | 'not_started'
  | 'waiting_first_response'
  | 'first_response_met'
  | 'first_response_breached'
  | 'waiting_resolution'
  | 'resolution_met'
  | 'resolution_breached'
  | 'paused'
  | 'cancelled';

export type SupportTier = 'standard' | 'priority' | 'enterprise';

export interface SlaPolicy {
  planCode: string;
  firstResponseHours: number;
  resolutionHours: number;
  priorityBoost: boolean;
  supportTier: SupportTier;
  label: string;
}

export interface SlaCalculation {
  planCode: string;
  slaTier: SupportTier;
  slaPolicy: string;
  firstResponseDueAt: Date;
  resolutionDueAt: Date;
  priorityBoost: boolean;
  priorityLabel: string;
}

/**
 * Política de SLA por plano.
 * Todos os tenants podem abrir tickets — planos superiores recebem SLA melhor.
 */
export const SLA_POLICIES: Record<TenantPlano, SlaPolicy> = {
  [TenantPlano.FREE]: {
    planCode: 'FREE',
    firstResponseHours: 72,
    resolutionHours: 120,
    priorityBoost: false,
    supportTier: 'standard',
    label: 'Suporte Padrão (72h)',
  },
  [TenantPlano.BASIC]: {
    planCode: 'BASIC',
    firstResponseHours: 24,
    resolutionHours: 72,
    priorityBoost: false,
    supportTier: 'standard',
    label: 'Suporte Básico (24h)',
  },
  [TenantPlano.PRO]: {
    planCode: 'PRO',
    firstResponseHours: 8,
    resolutionHours: 48,
    priorityBoost: true,
    supportTier: 'priority',
    label: 'Suporte Prioritário (8h)',
  },
  [TenantPlano.ENTERPRISE]: {
    planCode: 'ENTERPRISE',
    firstResponseHours: 2,
    resolutionHours: 24,
    priorityBoost: true,
    supportTier: 'enterprise',
    label: 'Suporte Enterprise (2h)',
  },
};

/**
 * Categorias consideradas críticas — recebem boost de prioridade em planos PRO+.
 */
const CRITICAL_CATEGORIES = new Set(['caixa', 'pagamento', 'login', 'websocket', 'performance']);

/**
 * Calcula o SLA para um ticket baseado no plano e na data de criação.
 */
export function calculateSla(
  planCode: string | null | undefined,
  category: string,
  requestedPriority: string,
  createdAt: Date = new Date(),
): SlaCalculation {
  const plano = (planCode ?? TenantPlano.FREE).toUpperCase() as TenantPlano;
  const policy = SLA_POLICIES[plano] ?? SLA_POLICIES[TenantPlano.FREE];

  const firstResponseDueAt = addHours(createdAt, policy.firstResponseHours);
  const resolutionDueAt = addHours(createdAt, policy.resolutionHours);

  const priorityBoost =
    policy.priorityBoost &&
    (CRITICAL_CATEGORIES.has(category) || requestedPriority === 'critical' || requestedPriority === 'high');

  const priorityLabel = buildPriorityLabel(policy, priorityBoost, requestedPriority);

  return {
    planCode: policy.planCode,
    slaTier: policy.supportTier,
    slaPolicy: policy.label,
    firstResponseDueAt,
    resolutionDueAt,
    priorityBoost,
    priorityLabel,
  };
}

/**
 * Retorna a política de SLA para um plano (sem cálculo de datas).
 */
export function getSlaPolicy(planCode: string | null | undefined): SlaPolicy {
  const plano = (planCode ?? TenantPlano.FREE).toUpperCase() as TenantPlano;
  return SLA_POLICIES[plano] ?? SLA_POLICIES[TenantPlano.FREE];
}

/**
 * Avalia se a primeira resposta foi cumprida ou violada.
 */
export function evaluateFirstResponse(
  firstRespondedAt: Date,
  firstResponseDueAt: Date,
): 'first_response_met' | 'first_response_breached' {
  return firstRespondedAt <= firstResponseDueAt
    ? 'first_response_met'
    : 'first_response_breached';
}

/**
 * Avalia se a resolução foi cumprida ou violada.
 */
export function evaluateResolution(
  resolvedAt: Date,
  resolutionDueAt: Date,
): 'resolution_met' | 'resolution_breached' {
  return resolvedAt <= resolutionDueAt ? 'resolution_met' : 'resolution_breached';
}

/**
 * Verifica se um ticket está próximo de vencer (warning window = 20% do prazo restante).
 * Retorna true se restar menos de warningHours.
 */
export function isSlaWarning(dueAt: Date, warningHours = 2): boolean {
  const now = new Date();
  const diffMs = dueAt.getTime() - now.getTime();
  return diffMs > 0 && diffMs < warningHours * 60 * 60 * 1000;
}

/**
 * Verifica se um SLA foi violado (dueAt já passou).
 */
export function isSlaBreached(dueAt: Date): boolean {
  return new Date() > dueAt;
}

// ─── Helpers internos ──────────────────────────────────────────────────────────

function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 60 * 60 * 1000);
}

function buildPriorityLabel(policy: SlaPolicy, boosted: boolean, requested: string): string {
  if (policy.supportTier === 'enterprise') return 'Enterprise Support';
  if (boosted) return 'Prioritário';
  if (requested === 'critical') return 'Crítico';
  if (requested === 'high') return 'Alto';
  return policy.label;
}
