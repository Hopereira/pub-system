import { Type } from '@nestjs/common';
import { EntityMetadata } from 'typeorm';
import { PasswordReset } from '../../auth/entities/password-reset.entity';
import { RefreshToken } from '../../auth/entities/refresh-token.entity';
import { Tenant } from '../../common/tenant/entities/tenant.entity';
import { TenantHardDeleteAuthorization } from '../../common/tenant/entities/tenant-hard-delete-authorization.entity';
import { TenantLifecycleNotificationOutbox } from '../../common/tenant/entities/tenant-lifecycle-notification-outbox.entity';
import { TenantLifecycleNotificationRecipientOperation } from '../../common/tenant/entities/tenant-lifecycle-notification-recipient-operation.entity';
import { TenantLifecycleNotificationRecipient } from '../../common/tenant/entities/tenant-lifecycle-notification-recipient.entity';
import { Ambiente } from '../ambiente/entities/ambiente.entity'; import { AuditLog } from '../audit/entities/audit-log.entity'; import { Avaliacao } from '../avaliacao/entities/avaliacao.entity';
import { BackupCoverageBatch } from '../backup-monitor/entities/backup-coverage-batch.entity'; import { BackupCoverageMembership } from '../backup-monitor/entities/backup-coverage-membership.entity'; import { BackupRecord } from '../backup-monitor/entities/backup-record.entity'; import { BackupValidationEvent } from '../backup-monitor/entities/backup-validation-event.entity';
import { AberturaCaixa } from '../caixa/entities/abertura-caixa.entity'; import { FechamentoCaixa } from '../caixa/entities/fechamento-caixa.entity'; import { MovimentacaoCaixa } from '../caixa/entities/movimentacao-caixa.entity'; import { Sangria } from '../caixa/entities/sangria.entity';
import { ClientErrorReport } from '../client-errors/entities/client-error-report.entity'; import { Cliente } from '../cliente/entities/cliente.entity'; import { ComandaAgregado } from '../comanda/entities/comanda-agregado.entity'; import { Comanda } from '../comanda/entities/comanda.entity'; import { CommercialLead } from '../commercial-lead/entities/commercial-lead.entity'; import { Empresa } from '../empresa/entities/empresa.entity'; import { Evento } from '../evento/entities/evento.entity'; import { Funcionario } from '../funcionario/entities/funcionario.entity';
import { IncidentAffectedTenant } from '../incidents/entities/incident-affected-tenant.entity'; import { IncidentEvent } from '../incidents/entities/incident-event.entity'; import { Incident } from '../incidents/entities/incident.entity'; import { MedalhaGarcom } from '../medalha/entities/medalha-garcom.entity'; import { Medalha } from '../medalha/entities/medalha.entity'; import { Mesa } from '../mesa/entities/mesa.entity'; import { PaginaEvento } from '../pagina-evento/entities/pagina-evento.entity';
import { PaymentConfig } from '../payment/entities/payment-config.entity'; import { PaymentTransaction } from '../payment/entities/payment-transaction.entity'; import { Subscription } from '../payment/entities/subscription.entity'; import { ItemPedido } from '../pedido/entities/item-pedido.entity'; import { Pedido } from '../pedido/entities/pedido.entity'; import { RetiradaItem } from '../pedido/entities/retirada-item.entity'; import { Plan } from '../plan/entities/plan.entity'; import { PontoEntrega } from '../ponto-entrega/entities/ponto-entrega.entity'; import { Produto } from '../produto/entities/produto.entity';
import { SuperAdminNotification } from '../support/entities/super-admin-notification.entity'; import { SupportAttachment } from '../support/entities/support-attachment.entity'; import { SupportTicketComment } from '../support/entities/support-ticket-comment.entity'; import { SupportTicketEvent } from '../support/entities/support-ticket-event.entity'; import { SupportTicket } from '../support/entities/support-ticket.entity'; import { TenantSupportNotification } from '../support/entities/tenant-support-notification.entity'; import { TenantTimelineEvent } from '../tenant-timeline/entities/tenant-timeline-event.entity'; import { TurnoFuncionario } from '../turno/entities/turno-funcionario.entity';
import { TenantRecoveryPackage } from './entities/tenant-recovery-package.entity';

export type TenantRecoveryEntityClassification = 'TENANT_ROOT' | 'TENANT_DIRECT' | 'TENANT_INDIRECT' | 'GLOBAL_REFERENCE' | 'PLATFORM_CONTROL' | 'SHARED' | 'STORAGE_METADATA' | 'DERIVED' | 'SENSITIVE_EXCLUDED';
export type TenantRecoveryIncludePolicy = 'INCLUDE' | 'REFERENCE_SNAPSHOT' | 'EXCLUDE';
export type TenantRecoveryScopeStrategy = 'ROOT_ID' | 'TENANT_COLUMN' | 'RELATION_PATH' | 'GLOBAL' | 'PLATFORM' | 'STORAGE';
export type TenantRecoveryReferencePolicy = 'PRESERVAR_REFERÊNCIA' | 'SNAPSHOT_DE_REFERÊNCIA' | 'REDACTAR' | 'NULLABLE_NO_RESTORE' | 'MAPEAR_NO_RESTORE';
export type TenantRecoveryExclusionPolicy = 'EXCLUIR_COM_JUSTIFICATIVA' | 'SESSÃO_NÃO_RESTAURÁVEL' | 'CONTROLE_DE_PLATAFORMA' | 'HISTÓRICO_FORENSE_FORA_DO_PACOTE' | 'ARQUIVO_DE_NEGÓCIO_FORA_DO_ESCOPO' | 'DERIVADO_RECONSTRUÍVEL';
export type TenantRecoveryColumnCapturePolicy = 'CAPTURE' | 'REDACT' | 'EXCLUDE' | 'SNAPSHOT';
export type TenantRecoveryNullBehavior = 'PRESERVE_NULL' | 'OMIT_IF_NULL' | 'REJECT_IF_NULL';
export type TenantRecoveryNormalizedType = 'uuid' | 'string' | 'boolean' | 'integer' | 'decimal-string' | 'iso-utc' | 'json' | 'enum';

export interface TenantRecoveryColumnPolicy {
  propertyName: string;
  databaseName?: string;
  policy: TenantRecoveryColumnCapturePolicy;
  dataClassification: string;
  transformer?: string;
  justification?: string;
  nullBehavior: TenantRecoveryNullBehavior;
  normalizedType: TenantRecoveryNormalizedType;
}

export interface TenantRecoveryRegistryEntry { entityClass: Type<unknown>; entityName: string; tableName: string; classification: TenantRecoveryEntityClassification; scopeStrategy: TenantRecoveryScopeStrategy; tenantColumn?: string; relationPath?: string; dependencies: string[]; includePolicy: TenantRecoveryIncludePolicy; excludedFields: string[]; redactionPolicy: string; dataClassification: string[]; futureCaptureOrder: number; justification: string; exclusionPolicy?: TenantRecoveryExclusionPolicy; columnPolicies?: readonly TenantRecoveryColumnPolicy[]; }
export interface TenantRecoveryReference { originEntity: string; field: string; targetEntity: string; policy: TenantRecoveryReferencePolicy; }
export interface TenantRecoveryExclusion { entityName: string; policy: TenantRecoveryExclusionPolicy; justification: string; }
export type TenantRecoveryColumnMappingIssueCode =
  | 'PERSISTED_COLUMN_UNCLASSIFIED'
  | 'POLICY_WITHOUT_PERSISTED_COLUMN'
  | 'AMBIGUOUS_COLUMN_POLICY'
  | 'DUPLICATE_CANONICAL_KEY'
  | 'DUPLICATE_RAW_ALIAS'
  | 'MULTIPLE_COLUMNS_ONE_POLICY'
  | 'UNSUPPORTED_COLUMN_METADATA'
  | 'INCLUDED_REFERENCE_WITHOUT_COLUMN_POLICY'
  | 'COLUMN_POLICY_WITHOUT_REFERENCE_CONTRACT'
  | 'SENSITIVE_CAPTURE_WITHOUT_JUSTIFICATION'
  | 'REDACT_WITHOUT_JUSTIFICATION'
  | 'EXCLUDE_WITHOUT_JUSTIFICATION'
  | 'SENSITIVE_POLICY_WITH_EMPTY_JUSTIFICATION'
  | 'UNSUPPORTED_SENSITIVE_POLICY';

export interface RecoveryColumnMetadata {
  propertyName: string;
  propertyPath?: string;
  databaseName: string;
  databaseNameWithoutPrefixes?: string;
  givenDatabaseName?: string;
  isVirtual?: boolean;
  isSelect?: boolean;
  isNullable?: boolean;
  relationMetadata?: { propertyName: string; isOwning?: boolean; relationType?: string; inverseEntityMetadata?: { targetName?: string; name?: string } } | null;
  referencedColumn?: { propertyName: string; databaseName?: string } | null;
  embeddedMetadata?: unknown;
  target?: unknown;
}

export interface ProjectedRecoveryColumn { propertyName: string; databaseName: string; alias: string; policy: TenantRecoveryColumnPolicy; }
export interface TenantRecoveryColumnMappingIssue {
  code: TenantRecoveryColumnMappingIssueCode;
  entityName: string;
  tableName?: string;
  propertyName?: string;
  propertyPath?: string;
  databaseName?: string;
  canonicalKey?: string;
  policiesCandidates: string[];
  message: string;
}
export interface TenantRecoveryEntityAuditResult { entityName: string; tableName: string; persistedColumns: number; policies: number; joinColumns: number; projectedColumns: ProjectedRecoveryColumn[]; issues: TenantRecoveryColumnMappingIssue[]; }
export interface TenantRecoveryRegistryAuditResult { auditedEntities: string[]; entities: TenantRecoveryEntityAuditResult[]; issues: TenantRecoveryColumnMappingIssue[]; }

export const rawRecoveryColumnAlias = (propertyName: string): string => `recovery_${propertyName.replace(/[^a-zA-Z0-9_]/g, '_')}`;
export const isSensitiveRecoveryColumnName = (propertyName: string): boolean => /(senha|password|hash|token|secret|credential|gatewayresponse|checkout|idempotency|signed.?url|metadata|payload)/i.test(propertyName);
const uniqueStrings = (values: Array<string | undefined>): string[] => [...new Set(values.filter((value): value is string => typeof value === 'string' && value.length > 0))];
export const recoveryColumnPolicyCandidates = (column: RecoveryColumnMetadata): string[] => {
  const values = [column.propertyName, column.propertyPath];
  if (column.relationMetadata) values.push(column.databaseName, column.databaseNameWithoutPrefixes, column.givenDatabaseName);
  return uniqueStrings(values);
};
const issueMessage = (issue: Omit<TenantRecoveryColumnMappingIssue, 'message'>): string => {
  const column = `${issue.entityName}.${issue.propertyName ?? issue.canonicalKey ?? issue.databaseName ?? '<unknown>'}`;
  switch (issue.code) {
    case 'PERSISTED_COLUMN_UNCLASSIFIED': return `Unclassified persisted recovery column: ${column}`;
    case 'POLICY_WITHOUT_PERSISTED_COLUMN': return `Recovery column policy does not match a persisted column: ${column}`;
    case 'AMBIGUOUS_COLUMN_POLICY': return `Ambiguous recovery column policy: ${column}`;
    case 'DUPLICATE_CANONICAL_KEY': return `Duplicate recovery projected column: ${column}`;
    case 'DUPLICATE_RAW_ALIAS': return `Duplicate recovery raw column alias: ${column}`;
    case 'MULTIPLE_COLUMNS_ONE_POLICY': return `Duplicate recovery column policy match: ${column}`;
    case 'UNSUPPORTED_COLUMN_METADATA': return `Unsupported recovery column metadata: ${column}`;
    case 'INCLUDED_REFERENCE_WITHOUT_COLUMN_POLICY': return `Included recovery reference lacks a column policy: ${column}`;
    case 'COLUMN_POLICY_WITHOUT_REFERENCE_CONTRACT': return `Recovery column policy lacks a reference contract: ${column}`;
    case 'SENSITIVE_CAPTURE_WITHOUT_JUSTIFICATION': return `Sensitive recovery column cannot be captured without justification: ${column}`;
    case 'REDACT_WITHOUT_JUSTIFICATION': return `Sensitive recovery column redaction lacks justification: ${column}`;
    case 'EXCLUDE_WITHOUT_JUSTIFICATION': return `Sensitive recovery column exclusion lacks justification: ${column}`;
    case 'SENSITIVE_POLICY_WITH_EMPTY_JUSTIFICATION': return `Sensitive recovery column policy has empty justification: ${column}`;
    case 'UNSUPPORTED_SENSITIVE_POLICY': return `Unsupported sensitive recovery column policy: ${column}`;
  }
};
const mappingIssue = (issue: Omit<TenantRecoveryColumnMappingIssue, 'message'>): TenantRecoveryColumnMappingIssue => ({ ...issue, message: issueMessage(issue) });
export const resolveRecoveryColumnPolicy = (entityName: string, tableName: string | undefined, column: RecoveryColumnMetadata, policies: readonly TenantRecoveryColumnPolicy[]): { policy?: TenantRecoveryColumnPolicy; candidates: string[]; issue?: TenantRecoveryColumnMappingIssue } => {
  if (column.isVirtual && column.isSelect === false) return { candidates: [], issue: mappingIssue({ code: 'UNSUPPORTED_COLUMN_METADATA', entityName, tableName, propertyName: column.propertyName, propertyPath: column.propertyPath, databaseName: column.databaseName, policiesCandidates: [] }) };
  const policyByProperty = new Map(policies.map((policy) => [policy.propertyName, policy]));
  const policyCandidates = recoveryColumnPolicyCandidates(column);
  const candidates = policyCandidates.filter((candidate) => policyByProperty.has(candidate));
  if (candidates.length === 0) return { candidates, issue: mappingIssue({ code: 'PERSISTED_COLUMN_UNCLASSIFIED', entityName, tableName, propertyName: column.propertyName, propertyPath: column.propertyPath, databaseName: column.databaseName, policiesCandidates: policyCandidates }) };
  if (candidates.length > 1) return { candidates, issue: mappingIssue({ code: 'AMBIGUOUS_COLUMN_POLICY', entityName, tableName, propertyName: column.propertyName, propertyPath: column.propertyPath, databaseName: column.databaseName, policiesCandidates: candidates }) };
  return { policy: policyByProperty.get(candidates[0]), candidates };
};
export const resolveTenantRecoveryColumnMappings = (entityName: string, tableName: string | undefined, columns: readonly RecoveryColumnMetadata[], policies: readonly TenantRecoveryColumnPolicy[]): TenantRecoveryEntityAuditResult => {
  const matchedPolicies = new Map<string, RecoveryColumnMetadata[]>(); const projectedColumns: ProjectedRecoveryColumn[] = []; const canonicalKeys = new Map<string, RecoveryColumnMetadata>(); const aliases = new Map<string, string>(); const issues: TenantRecoveryColumnMappingIssue[] = [];
  for (const column of [...columns].sort((a, b) => `${a.databaseName}:${a.propertyName}`.localeCompare(`${b.databaseName}:${b.propertyName}`))) {
    const resolved = resolveRecoveryColumnPolicy(entityName, tableName, column, policies);
    if (resolved.issue) { issues.push(resolved.issue); continue; }
    const policy = resolved.policy!; const existingMatches = matchedPolicies.get(policy.propertyName) ?? [];
    matchedPolicies.set(policy.propertyName, [...existingMatches, column]);
    if (existingMatches.length > 0) issues.push(mappingIssue({ code: 'MULTIPLE_COLUMNS_ONE_POLICY', entityName, tableName, propertyName: column.propertyName, propertyPath: column.propertyPath, databaseName: column.databaseName, canonicalKey: policy.propertyName, policiesCandidates: resolved.candidates }));
    if (policy.policy === 'EXCLUDE') continue;
    if (canonicalKeys.has(policy.propertyName)) { issues.push(mappingIssue({ code: 'DUPLICATE_CANONICAL_KEY', entityName, tableName, propertyName: column.propertyName, propertyPath: column.propertyPath, databaseName: column.databaseName, canonicalKey: policy.propertyName, policiesCandidates: resolved.candidates })); continue; }
    const alias = rawRecoveryColumnAlias(policy.propertyName); const aliasOwner = aliases.get(alias);
    if (aliasOwner && aliasOwner !== policy.propertyName) { issues.push(mappingIssue({ code: 'DUPLICATE_RAW_ALIAS', entityName, tableName, propertyName: column.propertyName, propertyPath: column.propertyPath, databaseName: column.databaseName, canonicalKey: policy.propertyName, policiesCandidates: resolved.candidates })); continue; }
    aliases.set(alias, policy.propertyName); canonicalKeys.set(policy.propertyName, column); projectedColumns.push({ propertyName: policy.propertyName, databaseName: column.databaseName, alias, policy });
  }
  for (const policy of [...policies].sort((a, b) => a.propertyName.localeCompare(b.propertyName))) if (!matchedPolicies.has(policy.propertyName)) issues.push(mappingIssue({ code: 'POLICY_WITHOUT_PERSISTED_COLUMN', entityName, tableName, propertyName: policy.propertyName, canonicalKey: policy.propertyName, policiesCandidates: [policy.propertyName] }));
  return { entityName, tableName: tableName ?? entityName, persistedColumns: columns.length, policies: policies.length, joinColumns: columns.filter((column) => Boolean(column.relationMetadata)).length, projectedColumns: projectedColumns.sort((a, b) => a.propertyName.localeCompare(b.propertyName)), issues: issues.sort((a, b) => `${a.entityName}:${a.code}:${a.propertyName ?? ''}:${a.databaseName ?? ''}`.localeCompare(`${b.entityName}:${b.code}:${b.propertyName ?? ''}:${b.databaseName ?? ''}`)) };
};
export const assertTenantRecoveryColumnMappings = (entityName: string, tableName: string | undefined, columns: readonly RecoveryColumnMetadata[], policies: readonly TenantRecoveryColumnPolicy[]): ProjectedRecoveryColumn[] => {
  const result = resolveTenantRecoveryColumnMappings(entityName, tableName, columns, policies);
  if (result.issues.length > 0) throw new Error(result.issues[0].message);
  return result.projectedColumns;
};
export const auditTenantRecoverySensitivePolicies = (entityName: string, tableName: string | undefined, policies: readonly TenantRecoveryColumnPolicy[]): TenantRecoveryColumnMappingIssue[] => policies.flatMap((policy) => {
  if (!isSensitiveRecoveryColumnName(policy.propertyName)) return [];
  const justification = policy.justification?.trim();
  const emptyCode = justification === undefined ? undefined : 'SENSITIVE_POLICY_WITH_EMPTY_JUSTIFICATION';
  if (policy.policy === 'CAPTURE' && !justification) return [mappingIssue({ code: emptyCode ?? 'SENSITIVE_CAPTURE_WITHOUT_JUSTIFICATION', entityName, tableName, propertyName: policy.propertyName, canonicalKey: policy.propertyName, policiesCandidates: [policy.propertyName] })];
  if (policy.policy === 'REDACT' && !justification) return [mappingIssue({ code: emptyCode ?? 'REDACT_WITHOUT_JUSTIFICATION', entityName, tableName, propertyName: policy.propertyName, canonicalKey: policy.propertyName, policiesCandidates: [policy.propertyName] })];
  if (policy.policy === 'EXCLUDE' && !justification) return [mappingIssue({ code: emptyCode ?? 'EXCLUDE_WITHOUT_JUSTIFICATION', entityName, tableName, propertyName: policy.propertyName, canonicalKey: policy.propertyName, policiesCandidates: [policy.propertyName] })];
  if (!['CAPTURE', 'REDACT', 'EXCLUDE', 'SNAPSHOT'].includes(policy.policy)) return [mappingIssue({ code: 'UNSUPPORTED_SENSITIVE_POLICY', entityName, tableName, propertyName: policy.propertyName, canonicalKey: policy.propertyName, policiesCandidates: [policy.propertyName] })];
  return [];
}).sort((a, b) => `${a.entityName}:${a.code}:${a.propertyName ?? ''}`.localeCompare(`${b.entityName}:${b.code}:${b.propertyName ?? ''}`));
export const assertTenantRecoverySensitivePolicies = (entityName: string, tableName: string | undefined, policies: readonly TenantRecoveryColumnPolicy[]): void => {
  const issues = auditTenantRecoverySensitivePolicies(entityName, tableName, policies);
  if (issues.length > 0) throw new Error(issues[0].message);
};
export const auditTenantRecoveryRegistryAgainstMetadata = (entries: readonly TenantRecoveryRegistryEntry[], getMetadata: (entry: TenantRecoveryRegistryEntry) => EntityMetadata, getPolicies: (entityName: string) => readonly TenantRecoveryColumnPolicy[], references: readonly TenantRecoveryReference[] = []): TenantRecoveryRegistryAuditResult => {
  const includedEntries = entries.filter((item) => item.includePolicy !== 'EXCLUDE').sort((a, b) => a.futureCaptureOrder - b.futureCaptureOrder || a.entityName.localeCompare(b.entityName)); const includedEntityNames = new Set(includedEntries.map((item) => item.entityName));
  const entities = includedEntries.map((item) => resolveTenantRecoveryColumnMappings(item.entityName, item.tableName, getMetadata(item).columns, getPolicies(item.entityName)));
  const issues = entities.flatMap((entity) => entity.issues).concat(includedEntries.flatMap((item) => auditTenantRecoverySensitivePolicies(item.entityName, item.tableName, getPolicies(item.entityName)))); const policiesByEntity = new Map(includedEntries.map((item) => [item.entityName, new Set(getPolicies(item.entityName).map((policy) => policy.propertyName))]));
  for (const reference of references) {
    if (!includedEntityNames.has(reference.originEntity) || !includedEntityNames.has(reference.targetEntity)) continue;
    if (!policiesByEntity.get(reference.originEntity)?.has(reference.field)) issues.push(mappingIssue({ code: 'INCLUDED_REFERENCE_WITHOUT_COLUMN_POLICY', entityName: reference.originEntity, propertyName: reference.field, canonicalKey: reference.field, policiesCandidates: [reference.field] }));
  }
  return { auditedEntities: includedEntries.map((item) => item.entityName), entities, issues: issues.sort((a, b) => `${a.entityName}:${a.code}:${a.propertyName ?? ''}:${a.databaseName ?? ''}`.localeCompare(`${b.entityName}:${b.code}:${b.propertyName ?? ''}:${b.databaseName ?? ''}`)) };
};

const entry = (value: TenantRecoveryRegistryEntry): TenantRecoveryRegistryEntry => value;
const direct = (entityClass: Type<unknown>, entityName: string, tableName: string, order: number, dependencies: string[] = [], excludedFields: string[] = [], redactionPolicy = 'NONE'): TenantRecoveryRegistryEntry => entry({ entityClass, entityName, tableName, classification: 'TENANT_DIRECT', scopeStrategy: 'TENANT_COLUMN', tenantColumn: 'tenantId', dependencies, includePolicy: 'INCLUDE', excludedFields, redactionPolicy, dataClassification: ['TENANT_OPERATIONAL'], futureCaptureOrder: order, justification: 'Dados operacionais com escopo direto do tenant.' });
const excluded = (entityClass: Type<unknown>, entityName: string, tableName: string, classification: TenantRecoveryEntityClassification, policy: TenantRecoveryExclusionPolicy, justification: string, scopeStrategy: TenantRecoveryScopeStrategy = 'PLATFORM', relationPath?: string): TenantRecoveryRegistryEntry => entry({ entityClass, entityName, tableName, classification, scopeStrategy, relationPath, dependencies: [], includePolicy: 'EXCLUDE', excludedFields: [], redactionPolicy: 'NOT_APPLICABLE', dataClassification: ['EXCLUDED'], futureCaptureOrder: 0, justification, exclusionPolicy: policy });

export const TENANT_RECOVERY_ENTITY_REGISTRY: readonly TenantRecoveryRegistryEntry[] = [
  entry({ entityClass: Tenant, entityName: 'Tenant', tableName: 'tenants', classification: 'TENANT_ROOT', scopeStrategy: 'ROOT_ID', dependencies: [], includePolicy: 'INCLUDE', excludedFields: ['config'], redactionPolicy: 'TENANT_CONFIG_PAYMENT_KEYS_REMOVED', dataClassification: ['TENANT_IDENTITY', 'PII'], futureCaptureOrder: 1, justification: 'Raiz imutável do pacote.' }),
  direct(Empresa, 'Empresa', 'empresas', 10), direct(Ambiente, 'Ambiente', 'ambientes', 20), direct(PaginaEvento, 'PaginaEvento', 'paginas_evento', 21), direct(Medalha, 'Medalha', 'medalhas', 22),
  entry({ entityClass: Cliente, entityName: 'Cliente', tableName: 'clientes', classification: 'SHARED', scopeStrategy: 'TENANT_COLUMN', tenantColumn: 'tenantId', dependencies: ['Ambiente', 'PontoEntrega'], includePolicy: 'INCLUDE', excludedFields: [], redactionPolicy: 'PII_CLASSIFIED', dataClassification: ['PII', 'TENANT_OPERATIONAL'], futureCaptureOrder: 30, justification: 'CPF possui unicidade global, mas o escopo de captura é tenantId.' }),
  direct(Funcionario, 'Funcionario', 'funcionarios', 31, ['Empresa', 'Ambiente'], ['senha'], 'PASSWORD_EXCLUDED'), direct(Mesa, 'Mesa', 'mesas', 32, ['Ambiente']), direct(Produto, 'Produto', 'produtos', 33, ['Ambiente']), direct(PontoEntrega, 'PontoEntrega', 'pontos_entrega', 34, ['Empresa', 'Ambiente', 'Mesa']), direct(Evento, 'Evento', 'eventos', 35, ['PaginaEvento']),
  direct(TurnoFuncionario, 'TurnoFuncionario', 'turnos_funcionario', 40, ['Funcionario', 'Evento']), direct(AberturaCaixa, 'AberturaCaixa', 'aberturas_caixa', 41, ['TurnoFuncionario', 'Funcionario']), direct(Comanda, 'Comanda', 'comandas', 42, ['Mesa', 'Cliente', 'PontoEntrega', 'PaginaEvento', 'Funcionario']), direct(MovimentacaoCaixa, 'MovimentacaoCaixa', 'movimentacoes_caixa', 43, ['AberturaCaixa', 'Funcionario']), direct(Sangria, 'Sangria', 'sangrias', 44, ['AberturaCaixa', 'TurnoFuncionario', 'Funcionario']), direct(FechamentoCaixa, 'FechamentoCaixa', 'fechamentos_caixa', 45, ['AberturaCaixa', 'TurnoFuncionario', 'Funcionario']), direct(MedalhaGarcom, 'MedalhaGarcom', 'medalhas_garcons', 46, ['Funcionario', 'Medalha']), direct(Avaliacao, 'Avaliacao', 'avaliacoes', 47, ['Comanda', 'Cliente']),
  direct(ComandaAgregado, 'ComandaAgregado', 'comanda_agregados', 50, ['Comanda']), direct(Pedido, 'Pedido', 'pedidos', 51, ['Comanda', 'Funcionario']), direct(ItemPedido, 'ItemPedido', 'itens_pedido', 52, ['Pedido', 'Produto', 'Ambiente', 'Funcionario']), direct(RetiradaItem, 'RetiradaItem', 'retiradas_itens', 53, ['ItemPedido', 'Funcionario', 'Ambiente']),
  direct(TenantLifecycleNotificationRecipient, 'TenantLifecycleNotificationRecipient', 'tenant_lifecycle_notification_recipients', 60, ['Funcionario'], [], 'PII_MINIMIZED'),
  entry({ entityClass: Subscription, entityName: 'Subscription', tableName: 'subscriptions', classification: 'TENANT_DIRECT', scopeStrategy: 'TENANT_COLUMN', tenantColumn: 'tenantId', dependencies: ['Tenant'], includePolicy: 'INCLUDE', excludedFields: ['metadata', 'externalSubscriptionId', 'externalCustomerId'], redactionPolicy: 'COMMERCIAL_CONTRACT_REDACTION', dataClassification: ['COMMERCIAL', 'CONTRACTUAL'], futureCaptureOrder: 70, justification: 'Contrato comercial do tenant, sem dados externos desnecessários.' }),
  entry({ entityClass: PaymentTransaction, entityName: 'PaymentTransaction', tableName: 'payment_transactions', classification: 'TENANT_DIRECT', scopeStrategy: 'TENANT_COLUMN', tenantColumn: 'tenantId', dependencies: ['Subscription'], includePolicy: 'INCLUDE', excludedFields: ['gatewayResponse', 'metadata', 'clientIdempotencyKey', 'idempotencyRequestHash', 'checkoutIntentHash', 'checkoutCreationToken', 'ipAddress'], redactionPolicy: 'ACCOUNTING_REDACTION', dataClassification: ['FINANCIAL', 'ACCOUNTING'], futureCaptureOrder: 71, justification: 'Registro contábil redigido; preserva apenas referências internas.' }),
  entry({ entityClass: SupportTicket, entityName: 'SupportTicket', tableName: 'support_tickets', classification: 'TENANT_DIRECT', scopeStrategy: 'TENANT_COLUMN', tenantColumn: 'tenantId', dependencies: [], includePolicy: 'REFERENCE_SNAPSHOT', excludedFields: ['createdByEmail', 'createdByName', 'description', 'url', 'userAgent', 'requestId', 'frontendTraceId', 'metadata'], redactionPolicy: 'SUPPORT_REFERENCE_SNAPSHOT', dataClassification: ['SUPPORT_REFERENCE'], futureCaptureOrder: 72, justification: 'Snapshot operacional mínimo, sem texto livre ou metadata.' }),
  excluded(SupportTicketComment, 'SupportTicketComment', 'support_ticket_comments', 'SENSITIVE_EXCLUDED', 'EXCLUIR_COM_JUSTIFICATIVA', 'Texto interno livre não possui redaction segura.', 'RELATION_PATH', 'ticket.tenantId'),
  excluded(SupportTicketEvent, 'SupportTicketEvent', 'support_ticket_events', 'SENSITIVE_EXCLUDED', 'EXCLUIR_COM_JUSTIFICATIVA', 'Payload histórico interno não possui redaction segura.', 'RELATION_PATH', 'ticket.tenantId'),
  excluded(SupportAttachment, 'SupportAttachment', 'support_attachments', 'STORAGE_METADATA', 'ARQUIVO_DE_NEGÓCIO_FORA_DO_ESCOPO', 'Depende de arquivos de negócio fora do PR 1.', 'RELATION_PATH', 'ticket.tenantId'),
  excluded(RefreshToken, 'RefreshToken', 'refresh_tokens', 'SENSITIVE_EXCLUDED', 'SESSÃO_NÃO_RESTAURÁVEL', 'Sessões e tokens nunca entram no pacote.', 'RELATION_PATH', 'funcionario.tenantId'), excluded(PasswordReset, 'PasswordReset', 'password_resets', 'SENSITIVE_EXCLUDED', 'SESSÃO_NÃO_RESTAURÁVEL', 'Tokens de reset nunca entram no pacote.', 'RELATION_PATH', 'funcionario.tenantId'), excluded(AuditLog, 'AuditLog', 'audit_logs', 'SENSITIVE_EXCLUDED', 'HISTÓRICO_FORENSE_FORA_DO_PACOTE', 'Audit log é evidência forense da plataforma.'), excluded(TenantHardDeleteAuthorization, 'TenantHardDeleteAuthorization', 'tenant_hard_delete_authorizations', 'PLATFORM_CONTROL', 'CONTROLE_DE_PLATAFORMA', 'Autorização temporária não é estado recuperável.'),
  excluded(TenantLifecycleNotificationOutbox, 'TenantLifecycleNotificationOutbox', 'tenant_lifecycle_notification_outbox', 'DERIVED', 'DERIVADO_RECONSTRUÍVEL', 'Outbox não pode ser reemitido por recovery.'), excluded(TenantLifecycleNotificationRecipientOperation, 'TenantLifecycleNotificationRecipientOperation', 'tenant_lifecycle_notification_recipient_operations', 'DERIVED', 'DERIVADO_RECONSTRUÍVEL', 'Idempotência operacional é reconstruível.'), excluded(TenantSupportNotification, 'TenantSupportNotification', 'tenant_support_notifications', 'DERIVED', 'DERIVADO_RECONSTRUÍVEL', 'Estado de leitura é derivado.'), excluded(TenantTimelineEvent, 'TenantTimelineEvent', 'tenant_timeline_events', 'DERIVED', 'DERIVADO_RECONSTRUÍVEL', 'Timeline é projeção operacional.'), excluded(SuperAdminNotification, 'SuperAdminNotification', 'super_admin_notifications', 'DERIVED', 'DERIVADO_RECONSTRUÍVEL', 'Notificação de plataforma é derivada.'),
  excluded(ClientErrorReport, 'ClientErrorReport', 'client_error_reports', 'PLATFORM_CONTROL', 'CONTROLE_DE_PLATAFORMA', 'Erros de cliente pertencem à observabilidade.'), excluded(CommercialLead, 'CommercialLead', 'commercial_leads', 'PLATFORM_CONTROL', 'CONTROLE_DE_PLATAFORMA', 'Lead comercial não é estado operacional do tenant.'), excluded(PaymentConfig, 'PaymentConfig', 'payment_configs', 'PLATFORM_CONTROL', 'CONTROLE_DE_PLATAFORMA', 'Credenciais globais de gateway nunca entram no pacote.'), excluded(BackupRecord, 'BackupRecord', 'backup_records', 'GLOBAL_REFERENCE', 'CONTROLE_DE_PLATAFORMA', 'Registro de backup global.'), excluded(BackupValidationEvent, 'BackupValidationEvent', 'backup_validation_events', 'GLOBAL_REFERENCE', 'CONTROLE_DE_PLATAFORMA', 'Validação de backup global.'), excluded(BackupCoverageBatch, 'BackupCoverageBatch', 'backup_coverage_batches', 'GLOBAL_REFERENCE', 'CONTROLE_DE_PLATAFORMA', 'Evidência C3 global de cobertura de backup; não compõe pacote de recuperação tenant.'), excluded(BackupCoverageMembership, 'BackupCoverageMembership', 'backup_coverage_memberships', 'GLOBAL_REFERENCE', 'CONTROLE_DE_PLATAFORMA', 'Membership C3 global de snapshot; preservado como evidência de backup, não como dado restaurável do tenant.'), excluded(Incident, 'Incident', 'incidents', 'PLATFORM_CONTROL', 'CONTROLE_DE_PLATAFORMA', 'Incidente global de plataforma.'), excluded(IncidentEvent, 'IncidentEvent', 'incident_events', 'PLATFORM_CONTROL', 'CONTROLE_DE_PLATAFORMA', 'Evento de incidente global.'), excluded(IncidentAffectedTenant, 'IncidentAffectedTenant', 'incident_affected_tenants', 'PLATFORM_CONTROL', 'CONTROLE_DE_PLATAFORMA', 'Relação de incidente global.'), excluded(Plan, 'Plan', 'plans', 'GLOBAL_REFERENCE', 'CONTROLE_DE_PLATAFORMA', 'Catálogo dinâmico é referência global.'),
  entry({ entityClass: TenantRecoveryPackage, entityName: 'TenantRecoveryPackage', tableName: 'tenant_recovery_packages', classification: 'PLATFORM_CONTROL', scopeStrategy: 'PLATFORM', dependencies: ['Tenant'], includePolicy: 'EXCLUDE', excludedFields: [], redactionPolicy: 'NOT_APPLICABLE', dataClassification: ['RECOVERY_CONTROL'], futureCaptureOrder: 0, justification: 'O próprio registro de controle não compõe o pacote.', exclusionPolicy: 'CONTROLE_DE_PLATAFORMA' }),
];

export const TENANT_RECOVERY_INCLUDED_REFERENCES: readonly TenantRecoveryReference[] = [
  { originEntity: 'Subscription', field: 'tenantId', targetEntity: 'Tenant', policy: 'PRESERVAR_REFERÊNCIA' },
  { originEntity: 'Funcionario', field: 'empresaId', targetEntity: 'Empresa', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'Funcionario', field: 'ambienteId', targetEntity: 'Ambiente', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'Cliente', field: 'ambienteId', targetEntity: 'Ambiente', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'Cliente', field: 'pontoEntregaId', targetEntity: 'PontoEntrega', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'Mesa', field: 'ambienteId', targetEntity: 'Ambiente', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'Produto', field: 'ambienteId', targetEntity: 'Ambiente', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'PontoEntrega', field: 'mesaProximaId', targetEntity: 'Mesa', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'PontoEntrega', field: 'ambienteAtendimentoId', targetEntity: 'Ambiente', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'PontoEntrega', field: 'ambientePreparoId', targetEntity: 'Ambiente', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'PontoEntrega', field: 'empresaId', targetEntity: 'Empresa', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'Evento', field: 'paginaEventoId', targetEntity: 'PaginaEvento', policy: 'NULLABLE_NO_RESTORE' },
  { originEntity: 'Comanda', field: 'mesaId', targetEntity: 'Mesa', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'Comanda', field: 'clienteId', targetEntity: 'Cliente', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'Comanda', field: 'pontoEntregaId', targetEntity: 'PontoEntrega', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'Comanda', field: 'paginaEventoId', targetEntity: 'PaginaEvento', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'Comanda', field: 'criadoPorId', targetEntity: 'Funcionario', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'ComandaAgregado', field: 'comandaId', targetEntity: 'Comanda', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'Pedido', field: 'comandaId', targetEntity: 'Comanda', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'Pedido', field: 'criadoPorId', targetEntity: 'Funcionario', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'Pedido', field: 'entreguePorId', targetEntity: 'Funcionario', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'ItemPedido', field: 'pedidoId', targetEntity: 'Pedido', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'ItemPedido', field: 'produtoId', targetEntity: 'Produto', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'ItemPedido', field: 'ambienteRetiradaId', targetEntity: 'Ambiente', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'ItemPedido', field: 'retiradoPorGarcomId', targetEntity: 'Funcionario', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'ItemPedido', field: 'garcomEntregaId', targetEntity: 'Funcionario', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'ItemPedido', field: 'deixadoPorGarcomId', targetEntity: 'Funcionario', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'RetiradaItem', field: 'itemPedidoId', targetEntity: 'ItemPedido', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'RetiradaItem', field: 'garcomId', targetEntity: 'Funcionario', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'RetiradaItem', field: 'ambienteId', targetEntity: 'Ambiente', policy: 'PRESERVAR_REFERÊNCIA' },
  { originEntity: 'TurnoFuncionario', field: 'funcionarioId', targetEntity: 'Funcionario', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'TurnoFuncionario', field: 'eventoId', targetEntity: 'Evento', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'AberturaCaixa', field: 'turnoFuncionarioId', targetEntity: 'TurnoFuncionario', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'AberturaCaixa', field: 'funcionarioId', targetEntity: 'Funcionario', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'MovimentacaoCaixa', field: 'aberturaCaixaId', targetEntity: 'AberturaCaixa', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'MovimentacaoCaixa', field: 'funcionarioId', targetEntity: 'Funcionario', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'Sangria', field: 'aberturaCaixaId', targetEntity: 'AberturaCaixa', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'Sangria', field: 'turnoFuncionarioId', targetEntity: 'TurnoFuncionario', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'Sangria', field: 'funcionarioId', targetEntity: 'Funcionario', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'FechamentoCaixa', field: 'aberturaCaixaId', targetEntity: 'AberturaCaixa', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'FechamentoCaixa', field: 'turnoFuncionarioId', targetEntity: 'TurnoFuncionario', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'FechamentoCaixa', field: 'funcionarioId', targetEntity: 'Funcionario', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'MedalhaGarcom', field: 'funcionarioId', targetEntity: 'Funcionario', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'MedalhaGarcom', field: 'medalhaId', targetEntity: 'Medalha', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'Avaliacao', field: 'comandaId', targetEntity: 'Comanda', policy: 'PRESERVAR_REFERÊNCIA' }, { originEntity: 'Avaliacao', field: 'clienteId', targetEntity: 'Cliente', policy: 'NULLABLE_NO_RESTORE' }, { originEntity: 'PaymentTransaction', field: 'subscriptionId', targetEntity: 'Subscription', policy: 'PRESERVAR_REFERÊNCIA' },
];

export const TENANT_RECOVERY_EXCLUSIONS: readonly TenantRecoveryExclusion[] = TENANT_RECOVERY_ENTITY_REGISTRY.filter((item) => item.includePolicy === 'EXCLUDE').map((item) => ({ entityName: item.entityName, policy: item.exclusionPolicy!, justification: item.justification }));

export const TENANT_RECOVERY_ENTITY_CLASSES = TENANT_RECOVERY_ENTITY_REGISTRY.map((item) => item.entityClass);

const columns = (names: readonly string[], normalizedType: TenantRecoveryNormalizedType = 'string'): TenantRecoveryColumnPolicy[] => names.map((propertyName) => ({ propertyName, policy: 'CAPTURE', dataClassification: 'TENANT_OPERATIONAL', nullBehavior: 'PRESERVE_NULL', normalizedType }));
const redact = (names: readonly string[], justification: string): TenantRecoveryColumnPolicy[] => names.map((propertyName) => ({ propertyName, policy: 'REDACT', dataClassification: 'SENSITIVE', justification, nullBehavior: 'OMIT_IF_NULL', normalizedType: 'json' }));
const exclude = (names: readonly string[], justification: string): TenantRecoveryColumnPolicy[] => names.map((propertyName) => ({ propertyName, policy: 'EXCLUDE', dataClassification: 'SENSITIVE', justification, nullBehavior: 'OMIT_IF_NULL', normalizedType: 'string' }));

/**
 * Explicit, allow-list-only capture contract. Every persisted column of every
 * included entity must be present here; the structural test compares this map
 * with TypeORM metadata (including inherited TenantAwareEntity columns).
 */
export const TENANT_RECOVERY_COLUMN_POLICIES: Readonly<Record<string, readonly TenantRecoveryColumnPolicy[]>> = {
  Tenant: [...columns(['id', 'nome', 'slug', 'cnpj', 'status', 'plano', 'onboardingStep', 'emailStatus', 'emailSentAt', 'lifecycleType', 'trialEndsAt', 'suspendedAt', 'suspensionReason', 'deletionNoticeSentAt', 'scheduledDeletionAt', 'deletedAt', 'billingEnabled', 'autoSuspendEnabled', 'autoDeleteEnabled', 'createdAt', 'updatedAt']), ...redact(['config'], 'Configuração pode conter referências de pagamento e não possui allow-list de chaves no PR 1B.')],
  Empresa: columns(['id', 'tenantId', 'cnpj', 'nomeFantasia', 'razaoSocial', 'telefone', 'email', 'endereco', 'slug', 'ativo']),
  Ambiente: columns(['id', 'tenantId', 'nome', 'descricao', 'tipo', 'isPontoDeRetirada']),
  PaginaEvento: columns(['id', 'tenantId', 'titulo', 'urlImagem', 'ativa', 'corPrimaria', 'fonte', 'tamanhoFonte', 'criadoEm', 'atualizadoEm']),
  Medalha: columns(['id', 'tenantId', 'tipo', 'nome', 'descricao', 'icone', 'nivel', 'requisitos', 'ativo', 'criadoEm', 'atualizadoEm']),
  Cliente: columns(['id', 'tenantId', 'cpf', 'nome', 'email', 'celular', 'ambienteId', 'pontoEntregaId']),
  Funcionario: [...columns(['id', 'tenantId', 'nome', 'email', 'cargo', 'status', 'telefone', 'endereco', 'fotoUrl', 'empresaId', 'ambienteId', 'terminalOnline', 'ultimoLoginAt', 'ultimoTerminal']), ...exclude(['senha'], 'Hash de autenticação não é recuperável nem exportável.')],
  Mesa: columns(['id', 'tenantId', 'numero', 'status', 'posicao', 'tamanho', 'rotacao', 'ambienteId']),
  Produto: columns(['id', 'tenantId', 'nome', 'descricao', 'preco', 'categoria', 'urlImagem', 'ativo', 'ambienteId']),
  PontoEntrega: columns(['id', 'tenantId', 'nome', 'descricao', 'ativo', 'posicao', 'tamanho', 'mesaProximaId', 'ambienteAtendimentoId', 'ambientePreparoId', 'empresaId', 'createdAt', 'updatedAt']),
  Evento: columns(['id', 'tenantId', 'titulo', 'descricao', 'dataEvento', 'valor', 'urlImagem', 'ativo', 'criadoEm', 'atualizadoEm', 'paginaEventoId']),
  TurnoFuncionario: columns(['id', 'tenantId', 'funcionarioId', 'checkIn', 'horasTrabalhadas', 'ativo', 'eventoId', 'criadoEm']).concat([{ propertyName: 'checkOut', policy: 'CAPTURE' as const, dataClassification: 'TENANT_OPERATIONAL', justification: 'Horário de encerramento da jornada do funcionário, necessário ao histórico operacional do tenant e sem conteúdo de checkout de pagamento.', nullBehavior: 'PRESERVE_NULL' as const, normalizedType: 'iso-utc' as const }]),
  AberturaCaixa: columns(['id', 'tenantId', 'turnoFuncionarioId', 'funcionarioId', 'dataAbertura', 'horaAbertura', 'valorInicial', 'observacao', 'status', 'criadoEm', 'atualizadoEm']),
  Comanda: [...columns(['id', 'tenantId', 'status', 'dataAbertura', 'mesaId', 'clienteId', 'pontoEntregaId', 'paginaEventoId', 'criadoPorId', 'criadoPorTipo']), { propertyName: 'dataFechamento', policy: 'CAPTURE', dataClassification: 'TENANT_OPERATIONAL', justification: 'Persisted close timestamp is tenant operational evidence and remains null for historical rows.', nullBehavior: 'PRESERVE_NULL', normalizedType: 'iso-utc' }],
  MovimentacaoCaixa: columns(['id', 'tenantId', 'aberturaCaixaId', 'tipo', 'data', 'hora', 'valor', 'formaPagamento', 'descricao', 'funcionarioId', 'comandaId', 'comandaNumero', 'criadoEm']),
  Sangria: columns(['id', 'tenantId', 'aberturaCaixaId', 'turnoFuncionarioId', 'funcionarioId', 'dataSangria', 'horaSangria', 'valor', 'motivo', 'observacao', 'autorizadoPor', 'autorizadoCargo', 'criadoEm']),
  FechamentoCaixa: columns(['id', 'tenantId', 'aberturaCaixaId', 'turnoFuncionarioId', 'funcionarioId', 'dataFechamento', 'horaFechamento', 'valorEsperadoDinheiro', 'valorEsperadoPix', 'valorEsperadoDebito', 'valorEsperadoCredito', 'valorEsperadoValeRefeicao', 'valorEsperadoValeAlimentacao', 'valorEsperadoTotal', 'valorInformadoDinheiro', 'valorInformadoPix', 'valorInformadoDebito', 'valorInformadoCredito', 'valorInformadoValeRefeicao', 'valorInformadoValeAlimentacao', 'valorInformadoTotal', 'diferencaDinheiro', 'diferencaPix', 'diferencaDebito', 'diferencaCredito', 'diferencaValeRefeicao', 'diferencaValeAlimentacao', 'diferencaTotal', 'totalSangrias', 'quantidadeSangrias', 'quantidadeVendas', 'quantidadeComandasFechadas', 'ticketMedio', 'observacao', 'status', 'criadoEm']),
  MedalhaGarcom: [...columns(['id', 'tenantId', 'funcionarioId', 'medalhaId', 'conquistadaEm']), ...redact(['metadata'], 'Metadata JSONB não possui allow-list no PR 1B.')],
  Avaliacao: columns(['id', 'tenantId', 'comandaId', 'clienteId', 'nota', 'comentario', 'tempoEstadia', 'valorGasto', 'criadoEm']),
  ComandaAgregado: columns(['id', 'tenantId', 'comandaId', 'nome', 'cpf', 'ordem', 'createdAt']),
  Pedido: columns(['id', 'tenantId', 'status', 'total', 'data', 'motivoCancelamento', 'criadoPorId', 'criadoPorTipo', 'entreguePorId', 'entregueEm', 'tempoTotalMinutos', 'comandaId']),
  ItemPedido: columns(['id', 'tenantId', 'quantidade', 'precoUnitario', 'observacao', 'status', 'motivoCancelamento', 'pedidoId', 'produtoId', 'ambienteRetiradaId', 'iniciadoEm', 'prontoEm', 'quaseProntoEm', 'retiradoEm', 'entregueEm', 'retiradoPorGarcomId', 'garcomEntregaId', 'tempoEntregaMinutos', 'tempoPreparoMinutos', 'tempoReacaoMinutos', 'tempoEntregaFinalMinutos', 'deixadoPorGarcomId', 'deixadoNoAmbienteEm']),
  RetiradaItem: columns(['id', 'tenantId', 'itemPedidoId', 'garcomId', 'ambienteId', 'retiradoEm', 'tempoReacaoMinutos', 'observacao', 'createdAt']),
  TenantLifecycleNotificationRecipient: columns(['id', 'tenantId', 'role', 'funcionarioId', 'isActive', 'assignedAt', 'assignedBy', 'revokedAt', 'revokedBy', 'createdAt', 'updatedAt']),
  Subscription: [...columns(['id', 'tenantId', 'plano', 'status', 'billingCycle', 'gateway', 'price', 'planIdSnapshot', 'planCodeSnapshot', 'planNameSnapshot', 'billingCycleSnapshot', 'unitAmountSnapshot', 'currencySnapshot', 'catalogUpdatedAtSnapshot', 'currentPeriodStart', 'currentPeriodEnd', 'trialEndsAt', 'cancelledAt', 'cancellationReason', 'createdAt', 'updatedAt']), ...redact(['metadata'], 'Metadata comercial não classificada.'), ...exclude(['externalSubscriptionId', 'externalCustomerId'], 'Identificadores externos não são necessários ao pacote local.')],
  PaymentTransaction: [...columns(['id', 'subscriptionId', 'tenantId', 'gateway', 'type', 'status', 'amount', 'currency', 'planIdSnapshot', 'planCodeSnapshot', 'planNameSnapshot', 'billingCycleSnapshot', 'unitAmountSnapshot', 'currencySnapshot', 'catalogUpdatedAtSnapshot', 'externalPaymentId', 'externalTransactionId', 'paymentMethod', 'description', 'failureReason', 'createdAt', 'updatedAt']), ...redact(['gatewayResponse', 'metadata'], 'JSONB do gateway/metadata não classificado.'), ...exclude(['clientIdempotencyKey', 'idempotencyRequestHash', 'checkoutIntentHash', 'checkoutCreationToken', 'checkoutCreationStartedAt', 'checkoutCreationState', 'ipAddress'], 'Coordenação transitória de checkout, token, chave de idempotência ou dado de rede sensível; não deve ser restaurada.')],
  SupportTicket: [...columns(['id', 'tenantId', 'createdByFuncionarioId', 'category', 'priority', 'status', 'title', 'source', 'route', 'browser', 'os', 'planCode', 'assignedToSuperAdminId', 'resolvedAt', 'closedAt', 'slaPolicy', 'slaTier', 'firstResponseDueAt', 'resolutionDueAt', 'firstRespondedAt', 'slaStatus', 'slaBreachedAt', 'slaWarningSentAt', 'slaBreachSentAt', 'lastCustomerReplyAt', 'lastStaffReplyAt', 'createdAt', 'updatedAt']), ...exclude(['createdByEmail', 'createdByName', 'description', 'url', 'userAgent', 'requestId', 'frontendTraceId'], 'Texto livre, identificadores de requisição ou PII fora do snapshot.'), ...redact(['metadata'], 'Metadata de suporte não classificado.')],
};

export const getTenantRecoveryColumnPolicies = (entityName: string): readonly TenantRecoveryColumnPolicy[] => TENANT_RECOVERY_COLUMN_POLICIES[entityName] ?? [];
