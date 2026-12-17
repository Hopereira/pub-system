import {
  revokeRuntimeMigrationHistoryPrivileges,
  runMigrationsWithRuntimeHistoryRestriction,
} from './runtime-role-privileges';

describe('runtime migration-history privileges', () => {
  it('revokes runtime access after a fresh migration creates the history table and sequence', async () => {
    const events: string[] = [];
    const query = jest.fn()
      .mockResolvedValueOnce([{ migration_table_exists: true, migration_sequence_exists: true }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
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
      { required: true, migrationRole: 'migration_app' },
    );

    expect(result).toBe(migrationResult);
    expect(events).toEqual(['migrations-complete', 'privilege-transaction']);
    expect(query).toHaveBeenNthCalledWith(1, expect.stringContaining("to_regclass('public.migrations')"));
    expect(query).toHaveBeenNthCalledWith(2,
      'REVOKE ALL PRIVILEGES ON TABLE public.migrations FROM "runtime""app"',
    );
    expect(query).toHaveBeenNthCalledWith(3,
      'REVOKE ALL PRIVILEGES ON SEQUENCE public.migrations_id_seq FROM "runtime""app"',
    );
    expect(query.mock.calls.slice(1).every(([sql]) => !String(sql).includes('application_table'))).toBe(true);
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
});
