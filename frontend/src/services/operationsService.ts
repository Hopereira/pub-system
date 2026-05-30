import api from './api';

// ─── Types ────────────────────────────────────────────────────────────────────

export type HealthStatus = 'ok' | 'degraded' | 'down' | 'unknown';

export interface DeployStatus {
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

export interface RedisStatus {
  status: HealthStatus;
  latencyMs: number | null;
  mode: 'redis' | 'in-memory' | 'unknown';
}

export interface BullMQStatus {
  status: HealthStatus;
  mode: 'redis' | 'sync-fallback' | 'unknown';
  queues: string[];
}

export interface DiskStatus {
  status: HealthStatus;
  usedPercent: number | null;
  freeGb: number | null;
  totalGb: number | null;
  thresholdWarning: number;
  thresholdCritical: number;
  path: string;
}

export interface DatabaseStatus {
  status: HealthStatus;
  latencyMs: number | null;
}

export interface InfraStatus {
  status: HealthStatus;
  redis: RedisStatus;
  bullmq: BullMQStatus;
  disk: DiskStatus;
  database: DatabaseStatus;
  checkedAt: string;
}

export interface SmokeCheck {
  name: string;
  status: HealthStatus;
  latencyMs: number | null;
  httpStatus?: number | null;
}

export interface SmokeStatus {
  status: HealthStatus;
  checks: SmokeCheck[];
  criticalSmokeAvailable: boolean;
  criticalSmokeReason?: string;
  checkedAt: string;
}

export interface OperationsOverview {
  deploy: DeployStatus;
  infra: InfraStatus;
  smoke: SmokeStatus;
  checkedAt: string;
}

// ─── Service ──────────────────────────────────────────────────────────────────

const operationsService = {
  async getDeployStatus(): Promise<DeployStatus> {
    const res = await api.get<DeployStatus>('/super-admin/operations/deploy-status');
    return res.data;
  },

  async getInfraStatus(): Promise<InfraStatus> {
    const res = await api.get<InfraStatus>('/super-admin/operations/infra-status');
    return res.data;
  },

  async getSmokeStatus(): Promise<SmokeStatus> {
    const res = await api.get<SmokeStatus>('/super-admin/operations/smoke-status');
    return res.data;
  },

  async getOperationsOverview(): Promise<OperationsOverview> {
    const res = await api.get<OperationsOverview>('/super-admin/operations/overview');
    return res.data;
  },
};

export default operationsService;
