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
    if (source.options.type !== 'postgres') {
      throw new Error('Tenant recovery admission requires PostgreSQL');
    }
    const configuredRole = process.env.TENANT_RECOVERY_APP_ROLE?.trim();
    const connectionRole = source.options.username?.trim();
    if (!configuredRole || !connectionRole || configuredRole !== connectionRole) {
      throw new Error('TENANT_RECOVERY_APP_ROLE must match the configured application database user.');
    }
    const extra = (source.options as { extra?: Record<string, unknown> }).extra ?? {};
    const options = {
      ...source.options,
      name: 'tenant-recovery-admission',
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
