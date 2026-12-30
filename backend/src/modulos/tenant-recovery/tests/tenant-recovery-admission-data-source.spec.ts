import { DataSource } from 'typeorm';
import { TenantRecoveryAdmissionDataSource } from '../tenant-recovery-admission-data-source';

describe('TenantRecoveryAdmissionDataSource', () => {
  const originalEnvironment = {
    appRole: process.env.TENANT_RECOVERY_APP_ROLE,
    restoreRole: process.env.TENANT_RECOVERY_RESTORE_DB_ROLE,
    restoreUsername: process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME,
    restorePassword: process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD,
  };
  let initialize: jest.SpyInstance;
  let destroy: jest.SpyInstance;
  let query: jest.SpyInstance;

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
    process.env.TENANT_RECOVERY_RESTORE_DB_ROLE = 'pubsys_restore';
    process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME = 'pubsys_restore';
    process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD = 'synthetic-restore-password';
    initialize = jest.spyOn(DataSource.prototype, 'initialize').mockImplementation(async function (this: DataSource) {
      (this as unknown as { isInitialized: boolean }).isInitialized = true;
      return this;
    });
    destroy = jest.spyOn(DataSource.prototype, 'destroy').mockImplementation(async function (this: DataSource) {
      (this as unknown as { isInitialized: boolean }).isInitialized = false;
    });
    query = jest.spyOn(DataSource.prototype, 'query').mockResolvedValue([{
      session_user_name: 'pubsys_restore',
      current_user_name: 'pubsys_restore',
      rolsuper: false,
      rolbypassrls: false,
      app_can_assume_restore_role: false,
    }]);
  });

  afterEach(() => {
    initialize.mockRestore();
    destroy.mockRestore();
    query.mockRestore();
    if (originalEnvironment.appRole === undefined) delete process.env.TENANT_RECOVERY_APP_ROLE;
    else process.env.TENANT_RECOVERY_APP_ROLE = originalEnvironment.appRole;
    if (originalEnvironment.restoreRole === undefined) delete process.env.TENANT_RECOVERY_RESTORE_DB_ROLE;
    else process.env.TENANT_RECOVERY_RESTORE_DB_ROLE = originalEnvironment.restoreRole;
    if (originalEnvironment.restoreUsername === undefined) delete process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME;
    else process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME = originalEnvironment.restoreUsername;
    if (originalEnvironment.restorePassword === undefined) delete process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD;
    else process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD = originalEnvironment.restorePassword;
  });

  it('keeps app startup available and leaves restore unavailable when credentials are absent', async () => {
    delete process.env.TENANT_RECOVERY_RESTORE_DB_ROLE;
    delete process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME;
    delete process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD;
    const service = new TenantRecoveryAdmissionDataSource(applicationDataSource());

    await expect(service.onModuleInit()).resolves.toBeUndefined();
    expect(initialize).not.toHaveBeenCalled();
    expect(() => service.getDataSource()).toThrow('Tenant recovery admission pool is not ready');
  });

  it('rejects non-PostgreSQL restore connections before creating a pool', async () => {
    const service = new TenantRecoveryAdmissionDataSource(applicationDataSource('sqlite'));

    await expect(service.onModuleInit()).rejects.toThrow('Tenant recovery admission requires PostgreSQL');
    expect(initialize).not.toHaveBeenCalled();
  });

  it.each([
    ['missing role', '', 'pubsys_restore'],
    ['missing username', 'pubsys_restore', ''],
    ['missing password', 'pubsys_restore', 'pubsys_restore'],
  ])('keeps restore unavailable for %s configuration', async (_label, role, username) => {
    process.env.TENANT_RECOVERY_RESTORE_DB_ROLE = role;
    process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME = username;
    if (_label === 'missing password') delete process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD;
    const service = new TenantRecoveryAdmissionDataSource(applicationDataSource());

    await expect(service.onModuleInit()).resolves.toBeUndefined();
    expect(initialize).not.toHaveBeenCalled();
    expect(() => service.getDataSource()).toThrow('Tenant recovery admission pool is not ready');
  });

  it('rejects restore identity equal to or assumable by the application role', async () => {
    process.env.TENANT_RECOVERY_RESTORE_DB_ROLE = 'pubsys_app';
    process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME = 'pubsys_app';
    const sameRole = new TenantRecoveryAdmissionDataSource(applicationDataSource());
    await expect(sameRole.onModuleInit()).rejects.toThrow('distinct direct-login role');

    process.env.TENANT_RECOVERY_RESTORE_DB_ROLE = 'pubsys_restore';
    process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME = 'pubsys_restore';
    query.mockResolvedValueOnce([{
      session_user_name: 'pubsys_restore', current_user_name: 'pubsys_restore',
      rolsuper: false, rolbypassrls: false, app_can_assume_restore_role: true,
    }]);
    const assumableRole = new TenantRecoveryAdmissionDataSource(applicationDataSource());
    await expect(assumableRole.onModuleInit()).rejects.toThrow('isolated, non-privileged');
  });

  it('creates a bounded pool authenticated directly as the isolated restore user', async () => {
    const service = new TenantRecoveryAdmissionDataSource(applicationDataSource());

    await service.onModuleInit();

    const pool = service.getDataSource();
    expect(pool.options).toMatchObject({
      type: 'postgres',
      name: 'tenant-recovery-admission',
      username: 'pubsys_restore',
      password: 'synthetic-restore-password',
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
    expect(query).toHaveBeenCalledWith(expect.stringContaining('pg_has_role'), ['pubsys_app', 'pubsys_restore']);
    expect(initialize).toHaveBeenCalledTimes(1);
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
