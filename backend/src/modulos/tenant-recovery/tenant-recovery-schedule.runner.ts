import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Cron } from '@nestjs/schedule';
import type { DataSource } from 'typeorm';
import { TenantRecoveryCaptureService } from './tenant-recovery-capture.service';
import { TenantRecoveryPointService } from './tenant-recovery-point.service';
import { TenantRecoveryScheduleRepository } from './tenant-recovery-schedule.repository';

@Injectable()
export class TenantRecoveryScheduleRunner {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly schedules: TenantRecoveryScheduleRepository,
    private readonly capture: TenantRecoveryCaptureService,
    private readonly points: TenantRecoveryPointService,
  ) {}

  async runDue(now = new Date()): Promise<number> {
    const claims = await this.schedules.claimDue(now);
    for (const claim of claims) {
      let captureHandle: { abort?: () => Promise<void>; dispose: () => Promise<void> } | undefined;
      let succeeded = false;
      let resultCode: string | null = null;
      try {
        const schemaVersion = await this.points.getCurrentSchemaVersion();
        const capture = await this.capture.capture({ sourceTenantId: claim.tenantId, schemaVersion });
        captureHandle = capture.handle;
        const point = await this.points.createPreRestorePoint({
          tenantId: claim.tenantId,
          operationId: capture.packageId,
          handle: capture.handle,
          expectedManifestSha256: capture.manifestChecksumSha256,
          expectedSchemaVersion: schemaVersion,
        });
        const retention = await this.points.applyPlanRetention(claim.tenantId, point.id, claim.policy);
        succeeded = true;
        if (retention.quotaExceeded) resultCode = 'RECOVERY_POINT_QUOTA_EXCEEDED';
        if (retention.cleanupFailed) resultCode = 'RECOVERY_RETENTION_CLEANUP_FAILED';
      } catch (error) {
        resultCode = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
          ? error.code : 'BACKUP_EXECUTION_FAILED';
      } finally {
        if (captureHandle) {
          try {
            if (captureHandle.abort) await captureHandle.abort();
            else await captureHandle.dispose();
          } catch {
            if (!resultCode) resultCode = 'BACKUP_CANDIDATE_CLEANUP_FAILED';
          }
        }
        await this.schedules.finish(claim.tenantId, succeeded, resultCode);
      }
    }
    return claims.length;
  }

  @Cron('0 * * * *', { name: 'tenant-recovery-schedule-hourly' })
  async runScheduled(): Promise<void> {
    await this.runDue(new Date());
  }
}
