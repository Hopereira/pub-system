import { IsEnum, IsOptional } from 'class-validator';

export enum TenantExportType {
  EMPRESA = 'empresa',
  CARDAPIO = 'cardapio',
  OPERACIONAL = 'operacional',
  ALL = 'all',
}

export type ExportType = TenantExportType;

export const TENANT_EXPORT_TYPES = Object.values(TenantExportType);
export const TENANT_EXPORT_FORMAT_VERSION = '1.0' as const;
export const TENANT_EXPORT_SCHEMA_VERSION = '1' as const;

export const TENANT_EXPORT_EXCLUDED_CAPABILITIES = [
  'automatic_restore',
  'sql_dump',
  'storage_objects',
  'periodic_backup',
  'tenant_recovery_package',
  'transactional_snapshot',
  'import_package',
] as const;

export type TenantExportExcludedCapability =
  (typeof TENANT_EXPORT_EXCLUDED_CAPABILITIES)[number];

export type TenantExportSection =
  | 'empresa'
  | 'cardapio.ambientes'
  | 'cardapio.produtos'
  | 'operacional.funcionarios'
  | 'operacional.mesas'
  | 'operacional.eventos'
  | 'operacional.paginasEvento';

export interface TenantExportManifest {
  includedSections: TenantExportSection[];
  recordCounts: Partial<Record<TenantExportSection, number>>;
  excludedCapabilities: TenantExportExcludedCapability[];
}

export interface TenantExportResponse {
  exportedAt: string;
  tenantId: string;
  type: TenantExportType;
  formatVersion: typeof TENANT_EXPORT_FORMAT_VERSION;
  schemaVersion: typeof TENANT_EXPORT_SCHEMA_VERSION;
  manifest: TenantExportManifest;
  empresa?: Array<Record<string, unknown>>;
  cardapio?: {
    ambientes: Array<Record<string, unknown>>;
    produtos: Array<Record<string, unknown>>;
  };
  operacional?: {
    funcionarios: Array<Record<string, unknown>>;
    mesas: Array<Record<string, unknown>>;
    eventos: Array<Record<string, unknown>>;
    paginasEvento: Array<Record<string, unknown>>;
  };
}

export class ExportTenantQueryDto {
  @IsOptional()
  @IsEnum(TenantExportType)
  type?: TenantExportType;
}
