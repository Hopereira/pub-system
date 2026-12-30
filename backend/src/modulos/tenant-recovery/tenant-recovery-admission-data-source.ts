import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, DataSourceOptions } from 'typeorm';

/**
 * Keeps long-lived admission leases off the application pool. An admitted
 * request may open its normal mutation transaction while this small bounded
 * pool holds the advisory lock; saturation fails closed after a short timeout.
 * This provider is not registered in AppModule or TenantModule until an
 * approved recovery consumer is introduced.
 */
@Injectable()
export class TenantRecoveryAdmissionDataSource implements OnModuleInit, OnModuleDestroy {
  private admissionDataSource?: DataSource;

  constructor(@InjectDataSource() private readonly applicationDataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    const source = this.applicationDataSource;
    const restoreRole = process.env.TENANT_RECOVERY_RESTORE_DB_ROLE?.trim();
    const restoreUsername = process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME?.trim();
    const restorePassword = process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD;

    // Backup and application features remain available without restore
    // credentials. The restore executor fails closed when this pool is absent.
    if (!restoreRole || !restoreUsername || !restorePassword) return;
    if (source.options.type !== 'postgres') {
      throw new Error('Tenant recovery admission requires PostgreSQL');
    }
    const configuredAppRole = process.env.TENANT_RECOVERY_APP_ROLE?.trim();
    const appUsername = source.options.username?.trim();
    if (!configuredAppRole || !appUsername || configuredAppRole !== appUsername) {
      throw new Error('TENANT_RECOVERY_APP_ROLE must match the configured application database user.');
    }
    if (restoreRole !== restoreUsername || restoreRole === appUsername) {
      throw new Error('Tenant recovery restore credentials must use a distinct direct-login role.');
    }
    const extra = (source.options as { extra?: Record<string, unknown> }).extra ?? {};
    const options = {
      ...source.options,
      name: 'tenant-recovery-admission',
      username: restoreUsername,
      password: restorePassword,
      entities: source.options.entities,
      migrations: [],
      subscribers: [],
      synchronize: false,
      migrationsRun: false,
      extra: {
        ...extra,
        max: 8,
        connectionTimeoutMillis: 3000,
      },
    } as DataSourceOptions;
    this.admissionDataSource = new DataSource(options);
    await this.admissionDataSource.initialize();
    try {
      const identity = await this.admissionDataSource.query(
        `SELECT session_user::text AS session_user_name, current_user::text AS current_user_name,
                r.rolsuper, r.rolbypassrls,
                pg_has_role($1, $2, 'MEMBER') AS app_can_assume_restore_role
           FROM pg_roles r WHERE r.rolname = current_user`,
        [appUsername, restoreRole],
      ) as Array<{ session_user_name: string; current_user_name: string; rolsuper: boolean; rolbypassrls: boolean; app_can_assume_restore_role: boolean }>;
      const row = identity[0];
      if (row && row.session_user_name === restoreRole && row.current_user_name === restoreRole
        && !row.rolsuper && !row.rolbypassrls && !row.app_can_assume_restore_role) return;
    } catch (error) {
      await this.admissionDataSource.destroy();
      this.admissionDataSource = undefined;
      throw error;
    }
    await this.admissionDataSource.destroy();
    this.admissionDataSource = undefined;
    throw new Error('Tenant recovery restore role must be isolated, non-privileged, and directly authenticated.');
  }

  async onModuleDestroy(): Promise<void> {
    if (this.admissionDataSource?.isInitialized) {
      await this.admissionDataSource.destroy();
    }
  }

  getDataSource(): DataSource {
    if (!this.admissionDataSource?.isInitialized) {
      throw new Error('Tenant recovery admission pool is not ready');
    }
    return this.admissionDataSource;
  }
}
