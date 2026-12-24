import { DataSource } from 'typeorm';
import { TenantRecoveryAdmissionDataSource } from '../tenant-recovery-admission-data-source';

describe('TenantRecoveryAdmissionDataSource', () => {
  const originalRole = process.env.TENANT_RECOVERY_APP_ROLE;
  let initialize: jest.SpyInstance;
  let destroy: jest.SpyInstance;

  const applicationDataSource = (type = 'postgres', username = 'pubsys_app') => ({
    options: {
      type,
      host: 'localhost',
      port: 5432,
      username,
      password: 'synthetic-placeholder',
      database: 'pubsystem_test',
      entities: ['TenantEntity'],
      migrations: ['Migration'],
      subscribers: ['Subscriber'],
      synchronize: true,
      migrationsRun: true,
      extra: { max: 10, application_name: 'pubsystem-test' },
    },
  }) as unknown as DataSource;

  beforeEach(() => {
    process.env.TENANT_RECOVERY_APP_ROLE = 'pubsys_app';
    initialize = jest.spyOn(DataSource.prototype, 'initialize').mockImplementation(async function (this: DataSource) {
      (this as unknown as { isInitialized: boolean }).isInitialized = true;
      return this;
    });
    destroy = jest.spyOn(DataSource.prototype, 'destroy').mockImplementation(async function (this: DataSource) {
      (this as unknown as { isInitialized: boolean }).isInitialized = false;
    });
  });

  afterEach(() => {
    initialize.mockRestore();
    destroy.mockRestore();
    if (originalRole === undefined) delete process.env.TENANT_RECOVERY_APP_ROLE;
    else process.env.TENANT_RECOVERY_APP_ROLE = originalRole;
  });

  it('rejects non-PostgreSQL application connections before creating a pool', async () => {
    const service = new TenantRecoveryAdmissionDataSource(applicationDataSource('sqlite'));

    await expect(service.onModuleInit()).rejects.toThrow('Tenant recovery admission requires PostgreSQL');
    expect(initialize).not.toHaveBeenCalled();
  });

  it.each([
    ['missing role', undefined, 'pubsys_app'],
    ['blank role', '   ', 'pubsys_app'],
    ['mismatched role', 'another_app', 'pubsys_app'],
    ['missing connection user', 'pubsys_app', ''],
  ])('rejects %s before creating a pool', async (_label, configuredRole, username) => {
    if (configuredRole === undefined) delete process.env.TENANT_RECOVERY_APP_ROLE;
    else process.env.TENANT_RECOVERY_APP_ROLE = configuredRole;
    const service = new TenantRecoveryAdmissionDataSource(applicationDataSource('postgres', username));

    await expect(service.onModuleInit()).rejects.toThrow(
      'TENANT_RECOVERY_APP_ROLE must match the configured application database user.',
    );
    expect(initialize).not.toHaveBeenCalled();
  });

  it('creates a bounded pool with the same application user and no migrations', async () => {
    const service = new TenantRecoveryAdmissionDataSource(applicationDataSource());

    await service.onModuleInit();

    const pool = service.getDataSource();
    expect(pool.options).toMatchObject({
      type: 'postgres',
      name: 'tenant-recovery-admission',
      username: 'pubsys_app',
      entities: ['TenantEntity'],
      migrations: [],
      subscribers: [],
      synchronize: false,
      migrationsRun: false,
      extra: {
        max: 8,
        connectionTimeoutMillis: 3000,
        application_name: 'pubsystem-test',
      },
    });
    expect(initialize).toHaveBeenCalledTimes(1);
  });

  it('does not expose or destroy an uninitialized pool', async () => {
    const service = new TenantRecoveryAdmissionDataSource(applicationDataSource());

    expect(() => service.getDataSource()).toThrow('Tenant recovery admission pool is not ready');
    await service.onModuleDestroy();
    expect(destroy).not.toHaveBeenCalled();
  });

  it('destroys the initialized pool once on module shutdown', async () => {
    const service = new TenantRecoveryAdmissionDataSource(applicationDataSource());
    await service.onModuleInit();

    await service.onModuleDestroy();
    await service.onModuleDestroy();

    expect(destroy).toHaveBeenCalledTimes(1);
    expect(() => service.getDataSource()).toThrow('Tenant recovery admission pool is not ready');
  });
});
