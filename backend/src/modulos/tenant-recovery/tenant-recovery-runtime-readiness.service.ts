import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { GcsTenantRecoveryArtifactStore } from './tenant-recovery-artifact-store';

/** Records only a successful live identity and protected-storage preflight. */
@Injectable()
export class TenantRecoveryRuntimeReadiness implements OnModuleInit, OnModuleDestroy {
  private ready = false;

  constructor(
    @InjectDataSource('tenant-recovery-restore') private readonly restoreDataSource: DataSource,
    @InjectDataSource() private readonly applicationDataSource: DataSource,
    private readonly artifacts: GcsTenantRecoveryArtifactStore,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      const expectedRole = process.env.TENANT_RECOVERY_RESTORE_DB_ROLE?.trim();
      const expectedUser = process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME?.trim();
      if (!expectedRole || expectedRole !== expectedUser || !this.restoreDataSource.isInitialized
        || expectedRole === (this.applicationDataSource.options as unknown as { username?: string }).username?.trim()) return;
      const rows = await this.restoreDataSource.query('SELECT current_user AS role');
      if (String(rows[0]?.role ?? '') !== expectedRole) return;
      await this.artifacts.prepare();
      this.ready = true;
    } catch {
      this.ready = false;
    }
  }

  isReady(): boolean { return this.ready; }

  async onModuleDestroy(): Promise<void> {
    if (this.restoreDataSource.isInitialized) await this.restoreDataSource.destroy();
  }
}
