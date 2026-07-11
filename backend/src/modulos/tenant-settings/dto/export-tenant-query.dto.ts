import { IsEnum, IsOptional } from 'class-validator';

export enum TenantExportType {
  EMPRESA = 'empresa',
  CARDAPIO = 'cardapio',
  OPERACIONAL = 'operacional',
  ALL = 'all',
}

export type ExportType = TenantExportType;

export const TENANT_EXPORT_TYPES = Object.values(TenantExportType);

export class ExportTenantQueryDto {
  @IsOptional()
  @IsEnum(TenantExportType)
  type?: TenantExportType;
}
