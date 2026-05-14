import { IsOptional, IsIn, IsUUID, IsDateString, IsInt, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';
import { IncidentSeverity, IncidentStatus, IncidentService } from '../entities/incident.entity';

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
