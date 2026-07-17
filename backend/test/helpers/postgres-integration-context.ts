import { DataSource } from 'typeorm';
import { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';
import { Tenant } from '../../src/common/tenant/entities/tenant.entity';
import { Plan } from '../../src/modulos/plan/entities/plan.entity';
import { Subscription } from '../../src/modulos/payment/entities/subscription.entity';
import { TenantTimelineEvent } from '../../src/modulos/tenant-timeline/entities/tenant-timeline-event.entity';
import { TenantLifecycleNotificationOutbox } from '../../src/common/tenant/entities/tenant-lifecycle-notification-outbox.entity';
import { TenantLifecycleNotificationRecipient } from '../../src/common/tenant/entities/tenant-lifecycle-notification-recipient.entity';
import { assertSafeTestDatabase } from './assert-safe-test-database';

const integrationEntities = [Tenant, Plan, Subscription, TenantTimelineEvent, TenantLifecycleNotificationOutbox, TenantLifecycleNotificationRecipient];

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
