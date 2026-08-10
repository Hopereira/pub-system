import { DataSource } from 'typeorm';
import { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';
import { TENANT_RECOVERY_ENTITY_CLASSES } from '../../src/modulos/tenant-recovery/tenant-recovery-entity.registry';
import { TenantRecoveryPackage } from '../../src/modulos/tenant-recovery/entities/tenant-recovery-package.entity';
import { BackupCoverageBatch } from '../../src/modulos/backup-monitor/entities/backup-coverage-batch.entity';
import { BackupCoverageMembership } from '../../src/modulos/backup-monitor/entities/backup-coverage-membership.entity';
import { BackupRecord } from '../../src/modulos/backup-monitor/entities/backup-record.entity';
import { BackupValidationEvent } from '../../src/modulos/backup-monitor/entities/backup-validation-event.entity';
import { Tenant } from '../../src/common/tenant/entities/tenant.entity';
import { assertSafeTestDatabase } from './assert-safe-test-database';

const integrationEntities = Array.from(new Set([
  ...TENANT_RECOVERY_ENTITY_CLASSES,
  TenantRecoveryPackage,
  Tenant,
  BackupRecord,
  BackupValidationEvent,
  BackupCoverageBatch,
  BackupCoverageMembership,
]));

export interface PostgresIntegrationContext {
  dataSourceA: DataSource;
  dataSourceB: DataSource;
  observer: DataSource;
  cleanup(): Promise<void>;
}

export function createPostgresIntegrationDataSourceOptions(
  environment: NodeJS.ProcessEnv = process.env,
): PostgresConnectionOptions {
  return {
    type: 'postgres',
    host: environment.DB_HOST,
    port: Number.parseInt(environment.DB_PORT ?? '5432', 10),
    username: environment.DB_USER,
    password: environment.DB_PASSWORD,
    database: environment.DB_DATABASE,
    ssl: false,
    synchronize: false,
    logging: false,
    entities: integrationEntities,
  };
}

function createDataSource(): DataSource {
  return new DataSource(createPostgresIntegrationDataSourceOptions());
}

/**
 * PostgreSQL-only test context. It deliberately refuses DATABASE_URL and any
 * database not explicitly identified as a local/CI test database before opening
 * a connection. Schema creation remains the responsibility of the CI setup.
 */
export async function createPostgresIntegrationContext(): Promise<PostgresIntegrationContext> {
  assertSafeTestDatabase({
    nodeEnv: process.env.NODE_ENV,
    host: process.env.DB_HOST,
    database: process.env.DB_DATABASE,
    databaseUrl: process.env.DATABASE_URL,
  });

  const dataSourceA = createDataSource();
  const dataSourceB = createDataSource();
  const observer = createDataSource();
  const dataSources = [dataSourceA, dataSourceB, observer];

  try {
    await Promise.all(dataSources.map((dataSource) => dataSource.initialize()));
  } catch (error) {
    await Promise.all(dataSources.map(async (dataSource) => {
      if (dataSource.isInitialized) {
        await dataSource.destroy();
      }
    }));
    throw error;
  }

  return {
    dataSourceA,
    dataSourceB,
    observer,
    async cleanup(): Promise<void> {
      await Promise.all(dataSources.map(async (dataSource) => {
        if (dataSource.isInitialized) {
          await dataSource.destroy();
        }
      }));
    },
  };
}
