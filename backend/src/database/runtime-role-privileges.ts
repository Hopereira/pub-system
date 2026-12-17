import { DataSource } from 'typeorm';

type QueryManager = { query: (sql: string, parameters?: unknown[]) => Promise<any[]> };

type RuntimeHistoryPrivilegeOptions = {
  required?: boolean;
  migrationRole?: string;
};

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

/**
 * TypeORM's migration history is used only by the one-shot migration process.
 * Default privileges still grant runtime DML on newly created tables, so remove
 * those grants after each migration run while leaving the migration owner intact.
 */
export async function revokeRuntimeMigrationHistoryPrivileges(
  dataSource: Pick<DataSource, 'transaction'>,
  runtimeRole: string | undefined,
  options: RuntimeHistoryPrivilegeOptions = {},
): Promise<void> {
  if (runtimeRole === undefined) {
    if (options.required) {
      throw new Error('DB_RUNTIME_USER is required to restrict migration history privileges.');
    }
    return;
  }
  if (!runtimeRole.trim()) {
    throw new Error('DB_RUNTIME_USER must not be empty.');
  }
  if (options.migrationRole && runtimeRole === options.migrationRole) {
    throw new Error('Runtime and migration roles must be distinct before revoking history privileges.');
  }

  const quotedRuntimeRole = quoteIdentifier(runtimeRole);
  await dataSource.transaction(async (manager: QueryManager) => {
    const [objects] = await manager.query(
      `SELECT to_regclass('public.migrations') IS NOT NULL AS migration_table_exists,
              to_regclass('public.migrations_id_seq') IS NOT NULL AS migration_sequence_exists`,
    );

    if (!objects?.migration_table_exists) {
      if (options.required) {
        throw new Error('TypeORM migration history table is missing after migration execution.');
      }
      return;
    }

    await manager.query(
      `REVOKE ALL PRIVILEGES ON TABLE public.migrations FROM ${quotedRuntimeRole}`,
    );
    if (objects.migration_sequence_exists) {
      await manager.query(
        `REVOKE ALL PRIVILEGES ON SEQUENCE public.migrations_id_seq FROM ${quotedRuntimeRole}`,
      );
    }
  });
}

export async function runMigrationsWithRuntimeHistoryRestriction<T>(
  dataSource: Pick<DataSource, 'transaction'>,
  executeMigrations: () => Promise<T>,
  runtimeRole: string | undefined,
  options: RuntimeHistoryPrivilegeOptions = {},
): Promise<T> {
  const result = await executeMigrations();
  await revokeRuntimeMigrationHistoryPrivileges(dataSource, runtimeRole, options);
  return result;
}
