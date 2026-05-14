import { IsString, IsOptional, IsIn, MaxLength, IsUUID, IsDateString } from 'class-validator';
import { IncidentSeverity, IncidentService } from '../entities/incident.entity';

const SEVERITIES: IncidentSeverity[] = ['info', 'low', 'medium', 'high', 'critical'];
const SERVICES: IncidentService[] = [
  'api', 'database', 'frontend', 'websocket', 'email', 'backup',
  'payment', 'storage', 'cloudflare', 'vercel', 'support', 'security', 'tenant', 'unknown',
];

export class CreateIncidentDto {
  @IsString()
  @MaxLength(255)
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsIn(SEVERITIES)
  severity?: IncidentSeverity;

  @IsOptional()
  @IsIn(SERVICES)
  service?: IncidentService;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  source?: string;

  @IsOptional()
  @IsUUID()
  sourceId?: string;

  @IsOptional()
  @IsDateString()
  startedAt?: string;

  @IsOptional()
  metadata?: Record<string, unknown>;
}
