export type HealthStatus = 'ok' | 'degraded' | 'down' | 'unknown';

export interface DeployStatusDto {
  status: HealthStatus;
  activeColor: string | null;
  activePort: number | null;
  activeCommit: string | null;
  activeImage: string | null;
  deployedAt: string | null;
  previousColor: string | null;
  previousCommit: string | null;
  lastRollbackAt: string | null;
  rollbackAvailable: boolean;
  source: 'filesystem' | 'env' | 'unknown';
  message?: string;
  checkedAt: string;
}

export interface RedisStatusDto {
  status: HealthStatus;
  latencyMs: number | null;
  mode: 'redis' | 'in-memory' | 'unknown';
}

export interface BullMQStatusDto {
  status: HealthStatus;
  mode: 'redis' | 'sync-fallback' | 'unknown';
  queues: string[];
}

export interface DiskStatusDto {
  status: HealthStatus;
  usedPercent: number | null;
  freeGb: number | null;
  totalGb: number | null;
  thresholdWarning: number;
  thresholdCritical: number;
  path: string;
}

export interface DatabaseStatusDto {
  status: HealthStatus;
  latencyMs: number | null;
}

export interface InfraStatusDto {
  status: HealthStatus;
  redis: RedisStatusDto;
  bullmq: BullMQStatusDto;
  disk: DiskStatusDto;
  database: DatabaseStatusDto;
  checkedAt: string;
}

export interface SmokeCheckDto {
  name: string;
  status: HealthStatus;
  latencyMs: number | null;
  httpStatus?: number | null;
}

export interface SmokeStatusDto {
  status: HealthStatus;
  checks: SmokeCheckDto[];
  criticalSmokeAvailable: boolean;
  criticalSmokeReason?: string;
  checkedAt: string;
}

export interface OperationsOverviewDto {
  deploy: DeployStatusDto;
  infra: InfraStatusDto;
  smoke: SmokeStatusDto;
  checkedAt: string;
}
