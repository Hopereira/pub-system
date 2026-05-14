import { IsString, IsOptional, IsIn, MaxLength } from 'class-validator';
import { IncidentSeverity, IncidentStatus, IncidentService } from '../entities/incident.entity';

const SEVERITIES: IncidentSeverity[] = ['info', 'low', 'medium', 'high', 'critical'];
const STATUSES: IncidentStatus[] = ['open', 'investigating', 'identified', 'monitoring', 'resolved', 'closed', 'cancelled'];
const SERVICES: IncidentService[] = [
  'api', 'database', 'frontend', 'websocket', 'email', 'backup',
  'payment', 'storage', 'cloudflare', 'vercel', 'support', 'security', 'tenant', 'unknown',
];

export class UpdateIncidentDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  title?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsIn(SEVERITIES)
  severity?: IncidentSeverity;

  @IsOptional()
  @IsIn(STATUSES)
  status?: IncidentStatus;

  @IsOptional()
  @IsIn(SERVICES)
  service?: IncidentService;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  assignedToEmail?: string;

  @IsOptional()
  metadata?: Record<string, unknown>;
}
