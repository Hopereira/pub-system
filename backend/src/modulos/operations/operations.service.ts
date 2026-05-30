import { Injectable, Optional, Inject } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';
import { DataSource } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import * as http from 'http';
import { LoggerService } from '../../common/logger/logger.service';
import {
  DeployStatusDto,
  InfraStatusDto,
  SmokeStatusDto,
  OperationsOverviewDto,
  HealthStatus,
  RedisStatusDto,
  BullMQStatusDto,
  DiskStatusDto,
  DatabaseStatusDto,
  SmokeCheckDto,
} from './dto/operations-status.dto';

const COLOR_TO_PORT: Record<string, number> = { blue: 3001, green: 3002 };

@Injectable()
export class OperationsService {
  private readonly deployDir: string;
  private readonly diskPath: string;
  private readonly diskWarningPct: number;
  private readonly diskCriticalPct: number;
  private readonly internalApiUrl: string;

  constructor(
    private readonly dataSource: DataSource,
    private readonly logger: LoggerService,
    @Optional() @Inject(CACHE_MANAGER) private readonly cacheManager?: Cache,
  ) {
    this.deployDir = process.env.OPERATIONS_DEPLOY_DIR ?? path.join(process.env.HOME ?? '/root', 'pub-system', 'deploy');
    this.diskPath = process.env.OPERATIONS_DISK_PATH ?? '/';
    this.diskWarningPct = parseInt(process.env.OPERATIONS_DISK_WARNING_PCT ?? '80', 10);
    this.diskCriticalPct = parseInt(process.env.OPERATIONS_DISK_CRITICAL_PCT ?? '90', 10);
    this.internalApiUrl = process.env.OPERATIONS_INTERNAL_API_URL ?? 'http://localhost:3000';
  }

  // ─── Deploy Status ────────────────────────────────────────────────────────

  async getDeployStatus(): Promise<DeployStatusDto> {
    const checkedAt = new Date().toISOString();
    try {
      return this.readDeployStatusFromFilesystem(checkedAt);
    } catch (e) {
      this.logger.warn(`OperationsService.getDeployStatus failed: ${(e as Error).message}`, 'OperationsService');
      return {
        status: 'unknown',
        activeColor: null,
        activePort: null,
        activeCommit: null,
        activeImage: null,
        deployedAt: null,
        previousColor: null,
        previousCommit: null,
        lastRollbackAt: null,
        rollbackAvailable: false,
        source: 'unknown',
        message: 'Status de deploy ainda não disponível no container.',
        checkedAt,
      };
    }
  }

  private readDeployStatusFromFilesystem(checkedAt: string): DeployStatusDto {
    const activeColorFile = path.join(this.deployDir, 'active-color');
    const releasesFile = path.join(this.deployDir, 'releases.json');
    const rollbackLogFile = path.join(this.deployDir, 'rollback.log');

    if (!fs.existsSync(this.deployDir)) {
      return {
        status: 'unknown',
        activeColor: null,
        activePort: null,
        activeCommit: null,
        activeImage: null,
        deployedAt: null,
        previousColor: null,
        previousCommit: null,
        lastRollbackAt: null,
        rollbackAvailable: false,
        source: 'unknown',
        message: 'Status de deploy ainda não disponível no container.',
        checkedAt,
      };
    }

    let activeColor: string | null = null;
    if (fs.existsSync(activeColorFile)) {
      activeColor = fs.readFileSync(activeColorFile, 'utf-8').trim() || null;
    }

    let releases: Record<string, any> = {};
    if (fs.existsSync(releasesFile)) {
      try {
        releases = JSON.parse(fs.readFileSync(releasesFile, 'utf-8'));
      } catch {
        releases = {};
      }
    }

    let lastRollbackAt: string | null = null;
    if (fs.existsSync(rollbackLogFile)) {
      try {
        const content = fs.readFileSync(rollbackLogFile, 'utf-8');
        const match = content.match(/ROLLBACK REGISTRADO.*?(\d{4}-\d{2}-\d{2}T[\d:Z.]+)/);
        if (match) lastRollbackAt = match[1];
      } catch {
        // silent
      }
    }

    const activeCommit: string | null = activeColor
      ? (releases[activeColor]?.commit ?? releases?.active?.commit ?? null)
      : null;

    const activeDeployedAt: string | null = activeColor
      ? (releases[activeColor]?.deployedAt ?? releases?.active?.deployedAt ?? null)
      : null;

    const previousColor: string | null = activeColor
      ? (activeColor === 'blue' ? 'green' : 'blue')
      : null;

    const previousCommit: string | null = previousColor
      ? (releases[previousColor]?.commit ?? releases?.previous?.commit ?? null)
      : null;

    const rollbackAvailable = previousColor !== null && previousCommit !== null;
    const activePort: number | null = activeColor ? (COLOR_TO_PORT[activeColor] ?? null) : null;

    const hasData = activeColor !== null;
    return {
      status: hasData ? 'ok' : 'unknown',
      activeColor,
      activePort,
      activeCommit,
      activeImage: activeColor ? `pub-backend-${activeColor}:latest` : null,
      deployedAt: activeDeployedAt,
      previousColor,
      previousCommit,
      lastRollbackAt,
      rollbackAvailable,
      source: 'filesystem',
      checkedAt,
    };
  }

  // ─── Infra Status ─────────────────────────────────────────────────────────

  async getInfraStatus(): Promise<InfraStatusDto> {
    const checkedAt = new Date().toISOString();
    const [redis, bullmq, disk, database] = await Promise.all([
      this.checkRedis(),
      this.checkBullMQ(),
      this.checkDisk(),
      this.checkDatabase(),
    ]);

    const statuses: HealthStatus[] = [redis.status, bullmq.status, disk.status, database.status];
    let overall: HealthStatus = 'ok';
    if (statuses.includes('down')) overall = 'down';
    else if (statuses.includes('degraded')) overall = 'degraded';
    else if (statuses.includes('unknown')) overall = 'unknown';

    return { status: overall, redis, bullmq, disk, database, checkedAt };
  }

  private async checkRedis(): Promise<RedisStatusDto> {
    if (!this.cacheManager) {
      return { status: 'unknown', latencyMs: null, mode: 'unknown' };
    }
    const redisHost = process.env.REDIS_HOST;
    if (!redisHost) {
      return { status: 'ok', latencyMs: null, mode: 'in-memory' };
    }
    try {
      const start = Date.now();
      const testKey = '__ops_health__';
      await this.cacheManager.set(testKey, 'ok', 5000);
      const val = await this.cacheManager.get(testKey);
      const latencyMs = Date.now() - start;
      return {
        status: val === 'ok' ? 'ok' : 'degraded',
        latencyMs,
        mode: 'redis',
      };
    } catch {
      return { status: 'down', latencyMs: null, mode: 'redis' };
    }
  }

  private async checkBullMQ(): Promise<BullMQStatusDto> {
    const redisHost = process.env.REDIS_HOST;
    if (!redisHost) {
      return { status: 'ok', mode: 'sync-fallback', queues: [] };
    }
    if (!this.cacheManager) {
      return { status: 'unknown', mode: 'unknown', queues: [] };
    }
    try {
      const testKey = '__ops_bullmq__';
      await this.cacheManager.set(testKey, 'ok', 5000);
      const val = await this.cacheManager.get(testKey);
      return {
        status: val === 'ok' ? 'ok' : 'degraded',
        mode: 'redis',
        queues: ['audit', 'notifications'],
      };
    } catch {
      return { status: 'down', mode: 'redis', queues: [] };
    }
  }

  private async checkDisk(): Promise<DiskStatusDto> {
    try {
      const usedPercent = await this.getDiskUsagePercent(this.diskPath);
      if (usedPercent === null) {
        return {
          status: 'unknown',
          usedPercent: null,
          freeGb: null,
          totalGb: null,
          thresholdWarning: this.diskWarningPct,
          thresholdCritical: this.diskCriticalPct,
          path: this.diskPath,
        };
      }
      let status: HealthStatus = 'ok';
      if (usedPercent >= this.diskCriticalPct) status = 'down';
      else if (usedPercent >= this.diskWarningPct) status = 'degraded';
      return {
        status,
        usedPercent,
        freeGb: null,
        totalGb: null,
        thresholdWarning: this.diskWarningPct,
        thresholdCritical: this.diskCriticalPct,
        path: this.diskPath,
      };
    } catch {
      return {
        status: 'unknown',
        usedPercent: null,
        freeGb: null,
        totalGb: null,
        thresholdWarning: this.diskWarningPct,
        thresholdCritical: this.diskCriticalPct,
        path: this.diskPath,
      };
    }
  }

  private async getDiskUsagePercent(mountPath: string): Promise<number | null> {
    try {
      const { execFile } = await import('child_process');
      const { promisify } = await import('util');
      const execFileAsync = promisify(execFile);
      const { stdout } = await Promise.race([
        execFileAsync('df', ['-k', mountPath]),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000)),
      ]) as { stdout: string };
      const lines = stdout.trim().split('\n');
      if (lines.length < 2) return null;
      const parts = lines[1].trim().split(/\s+/);
      const usePct = parts[4];
      if (!usePct) return null;
      return parseInt(usePct.replace('%', ''), 10);
    } catch {
      return null;
    }
  }

  private async checkDatabase(): Promise<DatabaseStatusDto> {
    try {
      const start = Date.now();
      await this.dataSource.query('SELECT 1');
      return { status: 'ok', latencyMs: Date.now() - start };
    } catch {
      return { status: 'down', latencyMs: null };
    }
  }

  // ─── Smoke Status ─────────────────────────────────────────────────────────

  async getSmokeStatus(): Promise<SmokeStatusDto> {
    const checkedAt = new Date().toISOString();
    const [healthCheck, readyCheck] = await Promise.all([
      this.doSmokeCheck('health', `${this.internalApiUrl}/health`),
      this.doSmokeCheck('ready', `${this.internalApiUrl}/health/ready`),
    ]);

    const statuses: HealthStatus[] = [healthCheck.status, readyCheck.status];
    let overall: HealthStatus = 'ok';
    if (statuses.includes('down')) overall = 'down';
    else if (statuses.includes('degraded')) overall = 'degraded';
    else if (statuses.includes('unknown')) overall = 'unknown';

    return {
      status: overall,
      checks: [healthCheck, readyCheck],
      criticalSmokeAvailable: false,
      criticalSmokeReason: 'Credenciais sintéticas ainda não configuradas.',
      checkedAt,
    };
  }

  private doSmokeCheck(name: string, url: string): Promise<SmokeCheckDto> {
    return new Promise((resolve) => {
      const start = Date.now();
      const timeout = setTimeout(() => {
        resolve({ name, status: 'down', latencyMs: null, httpStatus: null });
      }, 5000);

      try {
        const req = http.get(url, (res) => {
          clearTimeout(timeout);
          const latencyMs = Date.now() - start;
          const ok = res.statusCode !== undefined && res.statusCode >= 200 && res.statusCode < 300;
          const degraded = res.statusCode !== undefined && res.statusCode >= 300 && res.statusCode < 500;
          resolve({
            name,
            status: ok ? 'ok' : degraded ? 'degraded' : 'down',
            latencyMs,
            httpStatus: res.statusCode ?? null,
          });
          res.resume();
        });
        req.on('error', () => {
          clearTimeout(timeout);
          resolve({ name, status: 'down', latencyMs: Date.now() - start, httpStatus: null });
        });
      } catch {
        clearTimeout(timeout);
        resolve({ name, status: 'unknown', latencyMs: null, httpStatus: null });
      }
    });
  }

  // ─── Overview ─────────────────────────────────────────────────────────────

  async getOverview(): Promise<OperationsOverviewDto> {
    const [deploy, infra, smoke] = await Promise.all([
      this.getDeployStatus(),
      this.getInfraStatus(),
      this.getSmokeStatus(),
    ]);
    return { deploy, infra, smoke, checkedAt: new Date().toISOString() };
  }
}
