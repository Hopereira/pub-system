/**
 * tenantLifecycle.ts
 *
 * Fonte única de apresentação de status/lifecycle de tenants no Super Admin.
 * REGRA FUNDAMENTAL: DEMO_INTERNAL sobrepõe qualquer outro status/trial.
 *
 * Nunca calcule status ou trial diretamente nas páginas.
 * Sempre importe e use estas funções.
 */

export interface TenantLifecycleInput {
  status: 'ATIVO' | 'TRIAL' | 'SUSPENSO' | 'INATIVO';
  lifecycleType: 'NORMAL' | 'DEMO_INTERNAL';
  trialEndsAt?: string | null;
  trialExpiresAt?: string | null;
  scheduledDeletionAt?: string | null;
}

export type TenantDisplayVariant =
  | 'demo'
  | 'ativo'
  | 'trial'
  | 'trial_expired'
  | 'suspenso'
  | 'inativo'
  | 'pending_deletion';

export interface TenantDisplayStatus {
  label: string;
  variant: TenantDisplayVariant;
  badgeClass: string;
  showTrialDays: boolean;
  trialLabel: string;
  canSuspend: boolean;
  canDelete: boolean;
  canHardDelete: boolean;
  canChangePlan: boolean;
  rowClass: string;
}

/** Retorna a data de expiração do trial como Date ou null */
function getTrialDate(t: TenantLifecycleInput): Date | null {
  const raw = t.trialEndsAt ?? t.trialExpiresAt ?? null;
  if (!raw) return null;
  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d;
}

/** Verifica se o trial está vencido (ignora DEMO_INTERNAL) */
export function isTrialExpired(t: TenantLifecycleInput): boolean {
  if (t.lifecycleType === 'DEMO_INTERNAL') return false;
  if (t.status !== 'TRIAL') return false;
  const d = getTrialDate(t);
  if (!d) return false;
  return new Date() > d;
}

/** Verifica se o tenant é Demo Interno */
export function isTenantDemo(t: TenantLifecycleInput): boolean {
  return t.lifecycleType === 'DEMO_INTERNAL';
}

/**
 * Retorna o label de trial para exibição na coluna Trial.
 * Retorna '—' para DEMO_INTERNAL ou tenants sem trial.
 */
export function getTenantTrialDisplay(t: TenantLifecycleInput): string {
  if (t.lifecycleType === 'DEMO_INTERNAL') return '—';
  if (t.status !== 'TRIAL') return '—';
  const d = getTrialDate(t);
  if (!d) return '—';
  const daysLeft = Math.ceil((d.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  if (daysLeft < 0) return 'Expirado';
  if (daysLeft === 0) return 'Expira hoje';
  return `${daysLeft}d`;
}

/** Classe CSS do badge de trial */
export function getTrialLabelClass(t: TenantLifecycleInput): string {
  if (t.lifecycleType === 'DEMO_INTERNAL') return 'text-purple-400 text-xs';
  const label = getTenantTrialDisplay(t);
  if (label === 'Expirado') return 'text-red-600 font-medium text-xs';
  if (label === 'Expira hoje') return 'text-orange-500 font-medium text-xs';
  const days = parseInt(label);
  if (!isNaN(days) && days <= 3) return 'text-orange-500 font-medium text-xs';
  return 'text-yellow-600 text-xs';
}

/** Classe CSS para a linha da tabela */
export function getTenantRowClassName(t: TenantLifecycleInput): string {
  if (t.lifecycleType === 'DEMO_INTERNAL') {
    return 'bg-purple-50/50 dark:bg-purple-900/10';
  }
  if (t.scheduledDeletionAt) {
    return 'bg-red-50/30 dark:bg-red-900/10';
  }
  if (isTrialExpired(t)) {
    return 'bg-orange-50/30 dark:bg-orange-900/10';
  }
  return '';
}

/**
 * Retorna o objeto completo de apresentação do tenant.
 * PRIORIDADE: DEMO_INTERNAL > PENDENTE_EXCLUSÃO > SUSPENSO > TRIAL_VENCIDO > TRIAL > ATIVO > INATIVO
 */
export function getTenantDisplayStatus(t: TenantLifecycleInput): TenantDisplayStatus {
  if (t.lifecycleType === 'DEMO_INTERNAL') {
    return {
      label: 'DEMO',
      variant: 'demo',
      badgeClass: 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-300',
      showTrialDays: false,
      trialLabel: '—',
      canSuspend: false,
      canDelete: false,
      canHardDelete: false,
      canChangePlan: false,
      rowClass: 'bg-purple-50/50 dark:bg-purple-900/10',
    };
  }

  if (t.scheduledDeletionAt) {
    return {
      label: 'PENDENTE EXCLUSÃO',
      variant: 'pending_deletion',
      badgeClass: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300',
      showTrialDays: false,
      trialLabel: '—',
      canSuspend: false,
      canDelete: true,
      canHardDelete: true,
      canChangePlan: false,
      rowClass: 'bg-red-50/30 dark:bg-red-900/10',
    };
  }

  if (t.status === 'SUSPENSO') {
    return {
      label: 'SUSPENSO',
      variant: 'suspenso',
      badgeClass: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300',
      showTrialDays: false,
      trialLabel: '—',
      canSuspend: false,
      canDelete: true,
      canHardDelete: false,
      canChangePlan: true,
      rowClass: '',
    };
  }

  if (t.status === 'TRIAL') {
    const expired = isTrialExpired(t);
    if (expired) {
      return {
        label: 'TRIAL VENCIDO',
        variant: 'trial_expired',
        badgeClass: 'bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-300',
        showTrialDays: true,
        trialLabel: getTenantTrialDisplay(t),
        canSuspend: true,
        canDelete: false,
        canHardDelete: false,
        canChangePlan: true,
        rowClass: 'bg-orange-50/30 dark:bg-orange-900/10',
      };
    }
    return {
      label: 'TRIAL',
      variant: 'trial',
      badgeClass: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-300',
      showTrialDays: true,
      trialLabel: getTenantTrialDisplay(t),
      canSuspend: true,
      canDelete: false,
      canHardDelete: false,
      canChangePlan: true,
      rowClass: '',
    };
  }

  if (t.status === 'INATIVO') {
    return {
      label: 'INATIVO',
      variant: 'inativo',
      badgeClass: 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400',
      showTrialDays: false,
      trialLabel: '—',
      canSuspend: false,
      canDelete: true,
      canHardDelete: false,
      canChangePlan: false,
      rowClass: '',
    };
  }

  // ATIVO (default)
  return {
    label: 'ATIVO',
    variant: 'ativo',
    badgeClass: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300',
    showTrialDays: false,
    trialLabel: '—',
    canSuspend: true,
    canDelete: false,
    canHardDelete: false,
    canChangePlan: true,
    rowClass: '',
  };
}

/**
 * Filtra uma lista de tenants conforme o valor do filtro unificado de lifecycle.
 *
 * Valores aceitos:
 * 'all' | 'ATIVO' | 'TRIAL_ATIVO' | 'TRIAL_VENCIDO' | 'SUSPENSO' | 'INATIVO' | 'DEMO' | 'PENDENTE_EXCLUSAO'
 */
export function applyLifecycleFilter(
  tenants: TenantLifecycleInput[],
  filter: string,
): TenantLifecycleInput[] {
  if (filter === 'all' || !filter) return tenants;

  return tenants.filter((t) => {
    switch (filter) {
      case 'DEMO':
        return t.lifecycleType === 'DEMO_INTERNAL';
      case 'TRIAL_ATIVO':
        return t.status === 'TRIAL' && t.lifecycleType !== 'DEMO_INTERNAL' && !isTrialExpired(t);
      case 'TRIAL_VENCIDO':
        return t.status === 'TRIAL' && t.lifecycleType !== 'DEMO_INTERNAL' && isTrialExpired(t);
      case 'SUSPENSO':
        return t.status === 'SUSPENSO' && t.lifecycleType !== 'DEMO_INTERNAL';
      case 'INATIVO':
        return t.status === 'INATIVO' && t.lifecycleType !== 'DEMO_INTERNAL';
      case 'ATIVO':
        return t.status === 'ATIVO' && t.lifecycleType !== 'DEMO_INTERNAL';
      case 'PENDENTE_EXCLUSAO':
        return !!t.scheduledDeletionAt;
      default:
        return true;
    }
  });
}
