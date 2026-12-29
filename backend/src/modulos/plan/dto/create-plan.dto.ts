import { IsString, IsNumber, IsArray, IsBoolean, IsOptional, IsObject, Min, ValidateNested, IsInt } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PlanLimits, TenantBackupPolicy } from '../entities/plan.entity';

export class TenantBackupPolicyDto implements TenantBackupPolicy {
  @IsOptional() @IsInt() @Min(1) frequencyHours: number | null;
  @IsOptional() @IsInt() @Min(1) retentionDays: number | null;
  @IsOptional() @IsNumber() @Min(0) storageLimitGB: number | null;
  @IsOptional() @IsInt() @Min(1) recoveryPointLimit: number | null;
  @IsOptional() @IsBoolean() exportEnabled: boolean | null;
  @IsOptional() @IsBoolean() restoreRequestEnabled: boolean | null;
}

export class PlanLimitsDto implements PlanLimits {
  @IsNumber() maxMesas: number;
  @IsNumber() maxFuncionarios: number;
  @IsNumber() maxProdutos: number;
  @IsNumber() maxAmbientes: number;
  @IsNumber() maxEventos: number;
  @IsNumber() storageGB: number;
  @IsOptional() @IsObject() @ValidateNested() @Type(() => TenantBackupPolicyDto)
  backupPolicy?: TenantBackupPolicyDto | null;
}

export class CreatePlanDto {
  @ApiProperty({ example: 'STANDARD', description: 'Código único do plano' })
  @IsString()
  code: string;

  @ApiProperty({ example: 'Standard', description: 'Nome de exibição' })
  @IsString()
  name: string;

  @ApiPropertyOptional({ example: 'Para bares em crescimento' })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiProperty({ example: 149, description: 'Preço mensal em reais' })
  @IsNumber()
  @Min(0)
  priceMonthly: number;

  @ApiProperty({ example: 1490, description: 'Preço anual em reais' })
  @IsNumber()
  @Min(0)
  priceYearly: number;

  @ApiProperty({ example: ['pedidos', 'comandas', 'mesas'], description: 'Features ativas' })
  @IsArray()
  @IsString({ each: true })
  features: string[];

  @ApiProperty({ description: 'Limites do plano' })
  @IsObject() @ValidateNested() @Type(() => PlanLimitsDto)
  limits: PlanLimitsDto;

  @ApiPropertyOptional({ example: true })
  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @ApiPropertyOptional({ example: false })
  @IsBoolean()
  @IsOptional()
  isPopular?: boolean;

  @ApiPropertyOptional({ example: 2 })
  @IsNumber()
  @IsOptional()
  sortOrder?: number;

  @ApiPropertyOptional()
  @IsObject()
  @IsOptional()
  metadata?: Record<string, any>;
}

export class UpdatePlanDto {
  @ApiPropertyOptional({ example: 'Standard Plus' })
  @IsString()
  @IsOptional()
  name?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  description?: string;

  @ApiPropertyOptional({ example: 159 })
  @IsNumber()
  @Min(0)
  @IsOptional()
  priceMonthly?: number;

  @ApiPropertyOptional({ example: 1590 })
  @IsNumber()
  @Min(0)
  @IsOptional()
  priceYearly?: number;

  @ApiPropertyOptional()
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  features?: string[];

  @ApiPropertyOptional()
  @IsObject() @ValidateNested() @Type(() => PlanLimitsDto)
  @IsOptional()
  limits?: PlanLimitsDto;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  isPopular?: boolean;

  @ApiPropertyOptional()
  @IsNumber()
  @IsOptional()
  sortOrder?: number;

  @ApiPropertyOptional()
  @IsObject()
  @IsOptional()
  metadata?: Record<string, any>;
}
