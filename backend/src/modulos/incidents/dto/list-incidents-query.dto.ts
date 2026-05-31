import { IsOptional, IsIn, IsBoolean, IsUUID, IsDateString, IsInt, IsString, MaxLength, Min, Max, IsArray } from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { IncidentSeverity, IncidentStatus, IncidentService, ImpactScope } from '../entities/incident.entity';

const IMPACT_SCOPES: ImpactScope[] = [
  'GLOBAL', 'MULTI_TENANT', 'SINGLE_TENANT', 'SINGLE_FEATURE', 'SINGLE_ROUTE',
  'INFRASTRUCTURE', 'FRONTEND_ONLY', 'BACKEND_ONLY', 'DEPLOY_RELATED',
  'BACKUP_ONLY', 'PAYMENT_ONLY', 'WEBSOCKET_ONLY', 'UNKNOWN',
];

const SEVERITIES: IncidentSeverity[] = ['info', 'low', 'medium', 'high', 'critical'];
const STATUSES: IncidentStatus[] = ['open', 'investigating', 'identified', 'monitoring', 'resolved', 'closed', 'cancelled'];
const SERVICES: IncidentService[] = [
  'api', 'database', 'frontend', 'websocket', 'email', 'backup',
  'payment', 'storage', 'cloudflare', 'vercel', 'support', 'security', 'tenant', 'unknown',
];

export class ListIncidentsQueryDto {
  @IsOptional()
  @IsIn(STATUSES)
  status?: IncidentStatus;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  statusIn?: string;

  @IsOptional()
  @IsIn(SEVERITIES)
  severity?: IncidentSeverity;

  @IsOptional()
  @IsIn(SERVICES)
  service?: IncidentService;

  @IsOptional()
  @IsUUID()
  tenantId?: string;

  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
  dateTo?: string;

  @IsOptional()
  @IsIn(IMPACT_SCOPES)
  impactScope?: ImpactScope;

  @IsOptional()
  @Transform(({ value }) => value === 'true' ? true : value === 'false' ? false : value)
  @IsBoolean()
  acknowledged?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  source?: string;

  @IsOptional()
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 50;
}
