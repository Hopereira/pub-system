import { TENANT_RECOVERY_ENTITY_REGISTRY } from './tenant-recovery-entity.registry';

/**
 * This set is intentionally narrower than the capture registry. Restore is
 * admitted only for supported operational slices with explicit credential and
 * ledger boundaries. This matrix defines the policy intended for future preview
 * and executor enforcement; it is currently non-enforcing.
 */
export const TENANT_RECOVERY_RESTORABLE_ENTITY_NAMES = Object.freeze([
  'Tenant',
  'Cliente',
  'Empresa',
  'Ambiente',
  'PaginaEvento',
  'Funcionario',
  'Mesa',
  'Produto',
  'PontoEntrega',
  'Evento',
  'TurnoFuncionario',
] as const);

const RESTORABLE = new Set<string>(TENANT_RECOVERY_RESTORABLE_ENTITY_NAMES);
const IMMUTABLE_CLASSIFICATIONS = new Set(['FINANCIAL', 'ACCOUNTING', 'COMMERCIAL', 'CONTRACTUAL']);
const IMMUTABLE_ENTITIES = new Set([
  'AberturaCaixa', 'MovimentacaoCaixa', 'Sangria', 'FechamentoCaixa',
  'Pedido', 'ItemPedido', 'Subscription', 'PaymentTransaction',
]);

const EXPLICIT_GAP_REASONS: Readonly<Record<string, string>> = Object.freeze({
  Funcionario: 'Only existing tenant identities can be restored; access and credential state remains current.',
  TurnoFuncionario: 'Requires employee identity; current database references must remain intact.',
  TenantLifecycleNotificationRecipient: 'References employee identity and notification authorization state.',
  AberturaCaixa: 'Cash opening values are accounting records and remain immutable.',
  MovimentacaoCaixa: 'Cash movements are financial/accounting records and remain immutable.',
  Sangria: 'Cash withdrawals are financial/accounting records and remain immutable.',
  FechamentoCaixa: 'Cash closing totals and differences are accounting records and remain immutable.',
  Comanda: 'Operational status can imply payment state; employee attribution and payment reconciliation are unresolved.',
  ComandaAgregado: 'Depends on Comanda and contains guest personal data requiring a separate restore policy.',
  Pedido: 'Historical order total and payment state must remain immutable.',
  ItemPedido: 'Historical unit price and order accounting must remain immutable.',
  RetiradaItem: 'Depends on immutable order items and employee identity.',
  MedalhaGarcom: 'Award assignment references employee identity.',
  Avaliacao: 'Contains spend history and personal data linked to a Comanda.',
  SupportTicket: 'Captured as a reference snapshot and is not executable restore data.',
});

const RESTORE_POLICY_NOTES: Readonly<Record<string, string>> = Object.freeze({
  Funcionario: 'Profile-only merge for existing tenant identities; never creates or deletes accounts or restores email, role, status, login state, or password hashes.',
  TurnoFuncionario: 'Non-destructive upsert; shifts absent from the recovery point remain to protect references from excluded accounting records.',
});

export type TenantRecoveryRestoreCoverageStatus = 'RESTORABLE' | 'PRESERVED_IMMUTABLE' | 'EXCLUDED_BY_POLICY' | 'REJECTED_UNSUPPORTED';
export type TenantRecoveryRestoreDisposition = 'RESTORE' | 'PRESERVE_CURRENT' | 'REJECT_SNAPSHOT';

export type TenantRecoveryRestoreCoverageEntry = Readonly<{
  entityName: string;
  tableName: string;
  status: TenantRecoveryRestoreCoverageStatus;
  disposition: TenantRecoveryRestoreDisposition;
  dependencies: readonly string[];
  reason: string | null;
}>;

/** Registry-derived capability matrix. Unsupported rows remain fail-closed. */
export function getTenantRecoveryRestoreCoverage(): readonly TenantRecoveryRestoreCoverageEntry[] {
  return Object.freeze(TENANT_RECOVERY_ENTITY_REGISTRY.map((entry) => {
    let status: TenantRecoveryRestoreCoverageStatus;
    let reason: string | null = null;
    if (entry.includePolicy === 'EXCLUDE') {
      status = 'EXCLUDED_BY_POLICY';
      reason = entry.justification;
    } else if (IMMUTABLE_ENTITIES.has(entry.entityName)
      || entry.dataClassification.some((classification) => IMMUTABLE_CLASSIFICATIONS.has(classification))) {
      status = 'PRESERVED_IMMUTABLE';
      reason = IMMUTABLE_ENTITIES.has(entry.entityName)
        ? 'Restore policy preserves current rows; snapshot rows cannot overwrite immutable operational or accounting state.'
        : `Immutable classification: ${entry.dataClassification.filter((item) => IMMUTABLE_CLASSIFICATIONS.has(item)).join(', ')}`;
    } else if (RESTORABLE.has(entry.entityName)) {
      status = 'RESTORABLE';
      reason = RESTORE_POLICY_NOTES[entry.entityName] ?? null;
    } else {
      status = 'REJECTED_UNSUPPORTED';
      const unsupportedDependencies = entry.dependencies.filter((dependency) => !RESTORABLE.has(dependency));
      reason = EXPLICIT_GAP_REASONS[entry.entityName]
        ?? (unsupportedDependencies.length ? `Unsupported dependencies: ${unsupportedDependencies.join(', ')}` : null)
        ?? (entry.includePolicy === 'REFERENCE_SNAPSHOT' ? 'Reference-only snapshot cannot be executed.' : 'No approved restore executor policy exists.');
    }
    return Object.freeze({
      entityName: entry.entityName,
      tableName: entry.tableName,
      status,
      disposition: status === 'RESTORABLE'
        ? 'RESTORE'
        : status === 'PRESERVED_IMMUTABLE'
          ? 'PRESERVE_CURRENT'
          : 'REJECT_SNAPSHOT',
      dependencies: Object.freeze([...entry.dependencies]),
      reason,
    });
  }));
}
