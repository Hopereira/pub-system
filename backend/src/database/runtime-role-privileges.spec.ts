import {
  RUNTIME_TABLE_PRIVILEGES,
  assertRuntimePrivilegeBootstrapMarker,
  grantRuntimeApplicationTablePrivileges,
  revokeRuntimeMigrationHistoryPrivileges,
  runMigrationsWithRuntimeHistoryRestriction,
} from './runtime-role-privileges';

describe('runtime migration-history privileges', () => {
  it('revokes runtime access after a fresh migration creates the history table and sequence', async () => {
    const events: string[] = [];
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('op41_runtime_privilege_state')) {
        return [{ singleton: true, schema_version: 1, manifest_sha256: null }];
      }
      if (sql.includes('information_schema.tables')) {
        return RUNTIME_TABLE_PRIVILEGES.map(({ table }) => ({ table_name: table }));
      }
      if (sql.includes("to_regclass('public.migrations')")) {
        return [{ migration_table_exists: true, migration_sequence_exists: true }];
      }
      return [];
    });
    const dataSource = {
      transaction: jest.fn(async (callback: (manager: { query: typeof query }) => Promise<void>) => {
        events.push('privilege-transaction');
        return callback({ query });
      }),
    };
    const migrationResult = [{ name: 'CreateApplicationTables' }];

    const result = await runMigrationsWithRuntimeHistoryRestriction(
      dataSource as any,
      async () => {
        events.push('migrations-complete');
        return migrationResult;
      },
      'runtime"app',
      { required: true, migrationRole: 'migration"app', applyRuntimePrivileges: true },
    );

    expect(result).toBe(migrationResult);
    expect(events).toEqual([
      'migrations-complete',
      'privilege-transaction',
    ]);
    expect(query.mock.calls.some(([sql]) => String(sql).includes('information_schema.tables'))).toBe(true);
    expect(query.mock.calls).toEqual(expect.arrayContaining([
      ['ALTER DEFAULT PRIVILEGES FOR ROLE "migration""app" REVOKE ALL ON TABLES FROM "runtime""app"'],
      ['ALTER DEFAULT PRIVILEGES FOR ROLE "migration""app" IN SCHEMA public REVOKE ALL ON SEQUENCES FROM "runtime""app"'],
      ['REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM "runtime""app"'],
      ['REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM "runtime""app"'],
    ]));
    const firstGrantIndex = query.mock.calls.findIndex(([sql]) => String(sql).startsWith('GRANT '));
    const tableRevokeIndex = query.mock.calls.findIndex(([sql]) => String(sql).includes('REVOKE ALL PRIVILEGES ON ALL TABLES'));
    expect(firstGrantIndex).toBeGreaterThan(tableRevokeIndex);
    expect(query).toHaveBeenCalledWith(
      'GRANT SELECT, INSERT ON TABLE public."backup_coverage_memberships" TO "runtime""app"',
    );
    expect(query).toHaveBeenCalledWith(
      'GRANT SELECT, INSERT, UPDATE ON TABLE public."tenant_recovery_maintenance" TO "runtime""app"',
    );
    expect(query).toHaveBeenCalledWith(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."tenant_recovery_points" TO "runtime""app"',
    );
    expect(
      query.mock.calls.some(
        ([sql]) => String(sql).includes('TRUNCATE') && String(sql).includes('tenant_recovery_'),
      ),
    ).toBe(false);
    expect(query.mock.calls.some(([sql]) => String(sql).includes('GRANT UPDATE, DELETE ON TABLE public."backup_coverage_memberships"'))).toBe(false);
    for (const ungranted of ['cookie_preferences', 'layouts_estabelecimento', 'migrations', 'pubsystem_schema_baseline']) {
      expect(query.mock.calls.some(([sql]) => String(sql).includes(`GRANT `) && String(sql).includes(`public."${ungranted}"`))).toBe(false);
    }
    expect(query).toHaveBeenCalledWith(expect.stringContaining("to_regclass('public.migrations')"));
    expect(query).toHaveBeenCalledWith(
      'REVOKE ALL PRIVILEGES ON TABLE public.migrations FROM "runtime""app"',
    );
    expect(query).toHaveBeenCalledWith(
      'REVOKE ALL PRIVILEGES ON SEQUENCE public.migrations_id_seq FROM "runtime""app"',
    );
  });

  it('does not assume recovery tables exist when applying the optional runtime allowlist', async () => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('information_schema.tables')) {
        return [{ table_name: 'tenant_recovery_packages' }];
      }
      return [];
    });
    const dataSource = {
      transaction: jest.fn(async (callback: (manager: { query: typeof query }) => Promise<void>) => callback({ query })),
    };

    await expect(grantRuntimeApplicationTablePrivileges(dataSource as any, 'runtime_app')).resolves.toBeUndefined();

    expect(query).toHaveBeenCalledWith(
      'GRANT SELECT, INSERT, UPDATE ON TABLE public."tenant_recovery_packages" TO "runtime_app"',
    );
    expect(query.mock.calls.some(([sql]) => String(sql).includes('tenant_recovery_maintenance'))).toBe(false);
    expect(query.mock.calls.some(([sql]) => String(sql).includes('tenant_recovery_points'))).toBe(false);
  });

  it('keeps table grants and migration-history revokes in one transaction', async () => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('op41_runtime_privilege_state')) {
        return [{ singleton: true, schema_version: 1, manifest_sha256: null }];
      }
      if (sql.includes('information_schema.tables')) {
        return RUNTIME_TABLE_PRIVILEGES.map(({ table }) => ({ table_name: table }));
      }
      if (sql.includes("to_regclass('public.migrations')")) {
        return [{ migration_table_exists: true, migration_sequence_exists: true }];
      }
      if (sql.includes('ON TABLE public.migrations')) throw new Error('synthetic history revoke failure');
      return [];
    });
    const dataSource = {
      transaction: jest.fn(async (callback: (manager: { query: typeof query }) => Promise<void>) => callback({ query })),
    };

    await expect(runMigrationsWithRuntimeHistoryRestriction(
      dataSource as any,
      async () => [],
      'runtime_app',
      { required: true, migrationRole: 'migration_app', applyRuntimePrivileges: true },
    )).rejects.toThrow('synthetic history revoke failure');

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(query.mock.calls.some(([sql]) => String(sql).startsWith('GRANT '))).toBe(true);
    expect(query.mock.calls.some(([sql]) => String(sql).includes('ON TABLE public.migrations'))).toBe(true);
  });

  it('is idempotent when the history sequence is absent', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce([{ migration_table_exists: true, migration_sequence_exists: false }])
      .mockResolvedValueOnce([]);
    const dataSource = {
      transaction: jest.fn(async (callback: (manager: { query: typeof query }) => Promise<void>) => callback({ query })),
    };

    await revokeRuntimeMigrationHistoryPrivileges(dataSource as any, 'runtime_app', {
      required: true,
      migrationRole: 'migration_app',
    });

    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[1][0]).toContain('ON TABLE public.migrations');
  });

  it('fails closed when split-role migration has no distinct runtime identity', async () => {
    const dataSource = { transaction: jest.fn() };

    await expect(revokeRuntimeMigrationHistoryPrivileges(dataSource as any, undefined, { required: true }))
      .rejects.toThrow('DB_RUNTIME_USER is required');
    await expect(revokeRuntimeMigrationHistoryPrivileges(dataSource as any, 'migration_app', {
      required: true,
      migrationRole: 'migration_app',
    })).rejects.toThrow('roles must be distinct');
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('fails closed when a required runtime grant target is missing', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce([{ singleton: true, schema_version: 1, manifest_sha256: null }])
      .mockResolvedValueOnce([]);
    const dataSource = {
      transaction: jest.fn(async (callback: (manager: { query: typeof query }) => Promise<void>) => callback({ query })),
    };

    await expect(runMigrationsWithRuntimeHistoryRestriction(
      dataSource as any,
      async () => [],
      'runtime_app',
      { required: true, migrationRole: 'migration_app', applyRuntimePrivileges: true },
    )).rejects.toThrow('Runtime privilege targets are missing after migrations');
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('refuses split-role migration when the empty-volume marker is absent', async () => {
    const dataSource = {
      query: jest.fn().mockResolvedValueOnce([{ marker_exists: false }]),
    };

    await expect(assertRuntimePrivilegeBootstrapMarker(dataSource as any))
      .rejects.toThrow('bootstrap marker is missing');
    expect(dataSource.query).toHaveBeenCalledTimes(1);
  });

  it('accepts only the single supported empty-volume marker row', async () => {
    const dataSource = {
      query: jest.fn()
        .mockResolvedValueOnce([{ marker_exists: true }])
        .mockResolvedValueOnce([{ singleton: true, schema_version: 1 }]),
    };

    await expect(assertRuntimePrivilegeBootstrapMarker(dataSource as any)).resolves.toBeUndefined();
    expect(dataSource.query).toHaveBeenCalledTimes(2);
  });
});
