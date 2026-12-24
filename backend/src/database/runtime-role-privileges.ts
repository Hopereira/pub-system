import { DataSource } from 'typeorm';
import { createHash } from 'crypto';

type QueryManager = { query: (sql: string, parameters?: unknown[]) => Promise<any[]> };

type RuntimeHistoryPrivilegeOptions = {
  required?: boolean;
  migrationRole?: string;
  applyRuntimePrivileges?: boolean;
};

type RuntimePrivilege = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';
const RUNTIME_PRIVILEGE_POLICY_VERSION = 2;
const RUNTIME_PRIVILEGE_STATE_TABLE = 'public.op41_runtime_privilege_state';

/**
 * Runtime table grants are explicit and versioned with the application. New
 * tables receive no privileges until their reviewed caller verbs are added
 * here. `migrations` and startup-only tables are intentionally excluded.
 */
export const RUNTIME_TABLE_PRIVILEGES: ReadonlyArray<{
  table: string;
  privileges: readonly RuntimePrivilege[];
}> = [
  { table: 'aberturas_caixa', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'ambientes', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'audit_logs', privileges: ['SELECT', 'INSERT', 'DELETE'] },
  { table: 'avaliacoes', privileges: ['SELECT', 'INSERT', 'DELETE'] },
  { table: 'backup_coverage_batches', privileges: ['SELECT', 'INSERT', 'UPDATE'] },
  { table: 'backup_coverage_memberships', privileges: ['SELECT', 'INSERT'] },
  { table: 'backup_records', privileges: ['SELECT', 'INSERT', 'UPDATE'] },
  { table: 'backup_validation_events', privileges: ['SELECT', 'INSERT'] },
  { table: 'client_error_reports', privileges: ['SELECT', 'INSERT'] },
  { table: 'cookie_preferences', privileges: ['SELECT', 'INSERT'] },
  { table: 'clientes', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'comanda_agregados', privileges: ['SELECT', 'INSERT', 'DELETE'] },
  { table: 'comandas', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'commercial_leads', privileges: ['SELECT', 'INSERT', 'UPDATE'] },
  { table: 'empresas', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'eventos', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'fechamentos_caixa', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'funcionarios', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'incident_affected_tenants', privileges: ['SELECT', 'INSERT', 'DELETE'] },
  { table: 'incident_events', privileges: ['SELECT', 'INSERT'] },
  { table: 'incidents', privileges: ['SELECT', 'INSERT', 'UPDATE'] },
  { table: 'itens_pedido', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'legal_acceptances', privileges: ['SELECT', 'INSERT'] },
  { table: 'legal_documents', privileges: ['SELECT'] },
  { table: 'medalhas', privileges: ['SELECT', 'DELETE'] },
  { table: 'medalhas_garcons', privileges: ['SELECT', 'INSERT', 'DELETE'] },
  { table: 'mesas', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'movimentacoes_caixa', privileges: ['SELECT', 'INSERT', 'DELETE'] },
  { table: 'paginas_evento', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'password_resets', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'payment_configs', privileges: ['SELECT', 'INSERT', 'UPDATE'] },
  { table: 'payment_transactions', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'pedidos', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'plans', privileges: ['SELECT', 'INSERT', 'UPDATE'] },
  { table: 'pontos_entrega', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'privacy_requests', privileges: ['SELECT', 'INSERT', 'UPDATE'] },
  { table: 'produtos', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'refresh_tokens', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'retiradas_itens', privileges: ['SELECT', 'INSERT', 'DELETE'] },
  { table: 'sangrias', privileges: ['SELECT', 'INSERT', 'DELETE'] },
  { table: 'subscriptions', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'super_admin_notifications', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'support_attachments', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'support_ticket_comments', privileges: ['SELECT', 'INSERT', 'DELETE'] },
  { table: 'support_ticket_events', privileges: ['SELECT', 'INSERT', 'DELETE'] },
  { table: 'support_tickets', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'tenant_hard_delete_authorizations', privileges: ['SELECT', 'INSERT', 'UPDATE'] },
  { table: 'tenant_lifecycle_notification_outbox', privileges: ['SELECT', 'INSERT'] },
  { table: 'tenant_lifecycle_notification_recipient_operations', privileges: ['SELECT', 'INSERT', 'UPDATE'] },
  { table: 'tenant_lifecycle_notification_recipients', privileges: ['SELECT', 'INSERT', 'UPDATE'] },
  { table: 'tenant_recovery_maintenance', privileges: ['SELECT', 'INSERT', 'UPDATE'] },
  { table: 'tenant_recovery_packages', privileges: ['SELECT', 'INSERT', 'UPDATE'] },
  { table: 'tenant_recovery_points', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'tenant_support_notifications', privileges: ['SELECT', 'INSERT', 'UPDATE'] },
  { table: 'tenant_timeline_events', privileges: ['SELECT', 'INSERT', 'DELETE'] },
  { table: 'tenants', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
  { table: 'turnos_funcionario', privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] },
];

function runtimePrivilegeManifestSha256(): string {
  const canonical = [
    `policy-version:${RUNTIME_PRIVILEGE_POLICY_VERSION}`,
    ...RUNTIME_TABLE_PRIVILEGES.map(({ table, privileges }) => `${table}:${[...privileges].sort().join(',')}`),
  ].join('\n');
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/** The initdb hook creates this sentinel only for a newly initialized volume. */
export async function assertRuntimePrivilegeBootstrapMarker(
  dataSource: Pick<DataSource, 'query'>,
): Promise<void> {
  const [result] = await dataSource.query(
    `SELECT to_regclass('${RUNTIME_PRIVILEGE_STATE_TABLE}') IS NOT NULL AS marker_exists`,
  );
  if (!result?.marker_exists) {
    throw new Error('Runtime privilege bootstrap marker is missing; existing-volume conversion is not authorized.');
  }
  const rows = await dataSource.query(
    `SELECT singleton, schema_version FROM ${RUNTIME_PRIVILEGE_STATE_TABLE}`,
  );
  if (rows.length !== 1 || rows[0].singleton !== true || Number(rows[0].schema_version) !== 1) {
    throw new Error('Runtime privilege bootstrap marker is invalid; refusing split-role migrations.');
  }
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

/**
 * TypeORM's migration history is used only by the one-shot migration process.
 * Runtime table verbs come from the reviewed application manifest; history
 * remains owned by and accessible only to the migrator.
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

export async function grantRuntimeApplicationTablePrivileges(
  dataSource: Pick<DataSource, 'transaction'>,
  runtimeRole: string | undefined,
  options: RuntimeHistoryPrivilegeOptions = {},
): Promise<void> {
  if (runtimeRole === undefined) {
    if (options.required) {
      throw new Error('DB_RUNTIME_USER is required to grant application table privileges.');
    }
    return;
  }
  if (!runtimeRole.trim()) {
    throw new Error('DB_RUNTIME_USER must not be empty.');
  }
  if (options.migrationRole && runtimeRole === options.migrationRole) {
    throw new Error('Runtime and migration roles must be distinct before granting table privileges.');
  }
  if (options.required && !options.migrationRole?.trim()) {
    throw new Error('DB_MIGRATION_USER is required to revoke future default runtime privileges.');
  }

  const names = RUNTIME_TABLE_PRIVILEGES.map(({ table }) => table);
  const quotedRuntimeRole = quoteIdentifier(runtimeRole);
  const quotedMigrationRole = options.migrationRole ? quoteIdentifier(options.migrationRole) : null;
  await dataSource.transaction(async (manager: QueryManager) => {
    const rows = await manager.query(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
          AND table_name = ANY($1::text[])`,
      [names],
    );
    const present = new Set(rows.map((row) => String(row.table_name)));
    const missing = names.filter((name) => !present.has(name));
    if (missing.length > 0 && options.required) {
      throw new Error(`Runtime privilege targets are missing after migrations: ${missing.join(', ')}.`);
    }

    if (quotedMigrationRole) {
      await manager.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${quotedMigrationRole} REVOKE ALL ON TABLES FROM ${quotedRuntimeRole}`,
      );
      await manager.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${quotedMigrationRole} IN SCHEMA public REVOKE ALL ON TABLES FROM ${quotedRuntimeRole}`,
      );
      await manager.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${quotedMigrationRole} REVOKE ALL ON SEQUENCES FROM ${quotedRuntimeRole}`,
      );
      await manager.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${quotedMigrationRole} IN SCHEMA public REVOKE ALL ON SEQUENCES FROM ${quotedRuntimeRole}`,
      );
      await manager.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${quotedMigrationRole} REVOKE ALL ON TYPES FROM ${quotedRuntimeRole}`,
      );
      await manager.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${quotedMigrationRole} IN SCHEMA public REVOKE ALL ON TYPES FROM ${quotedRuntimeRole}`,
      );
    }

    await manager.query(
      `REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${quotedRuntimeRole}`,
    );
    await manager.query(
      `REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${quotedRuntimeRole}`,
    );

    for (const { table, privileges } of RUNTIME_TABLE_PRIVILEGES) {
      if (!present.has(table)) continue;
      const quotedTable = quoteIdentifier(table);
      await manager.query(
        `GRANT ${privileges.join(', ')} ON TABLE public.${quotedTable} TO ${quotedRuntimeRole}`,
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
  if (options.applyRuntimePrivileges !== true) return result;
  if (runtimeRole === undefined || !runtimeRole.trim()) {
    throw new Error('DB_RUNTIME_USER is required to apply runtime privileges.');
  }
  if (!options.migrationRole?.trim() || runtimeRole === options.migrationRole) {
    throw new Error('Distinct DB_MIGRATION_USER is required to apply runtime privileges.');
  }

  // Grants, revokes and migration-history restriction form one ACL change.
  // A failure at any point rolls back the entire privilege reconciliation.
  await dataSource.transaction(async (manager: QueryManager) => {
    const [state] = await manager.query(
      `SELECT singleton, schema_version, manifest_sha256
         FROM ${RUNTIME_PRIVILEGE_STATE_TABLE}
        FOR UPDATE`,
    );
    if (!state?.singleton || Number(state.schema_version) !== 1) {
      throw new Error('Runtime privilege bootstrap marker is invalid; refusing ACL reconciliation.');
    }
    const manifestSha256 = runtimePrivilegeManifestSha256();

    await applyRuntimeApplicationTablePrivileges(manager, runtimeRole, options);
    await revokeRuntimeMigrationHistoryPrivilegesInTransaction(manager, runtimeRole, options);
    await manager.query(
      `UPDATE ${RUNTIME_PRIVILEGE_STATE_TABLE}
          SET manifest_sha256 = $1, applied_at = now()
        WHERE singleton = true`,
      [manifestSha256],
    );
  });
  return result;
}

async function applyRuntimeApplicationTablePrivileges(
  manager: QueryManager,
  runtimeRole: string,
  options: RuntimeHistoryPrivilegeOptions,
): Promise<void> {
  const names = RUNTIME_TABLE_PRIVILEGES.map(({ table }) => table);
  const quotedRuntimeRole = quoteIdentifier(runtimeRole);
  const quotedMigrationRole = quoteIdentifier(options.migrationRole as string);
  const rows = await manager.query(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        AND table_name = ANY($1::text[])`,
    [names],
  );
  const present = new Set(rows.map((row) => String(row.table_name)));
  const missing = names.filter((name) => !present.has(name));
  if (missing.length > 0 && options.required) {
    throw new Error(`Runtime privilege targets are missing after migrations: ${missing.join(', ')}.`);
  }

  await manager.query(
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${quotedMigrationRole} REVOKE ALL ON TABLES FROM ${quotedRuntimeRole}`,
  );
  await manager.query(
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${quotedMigrationRole} IN SCHEMA public REVOKE ALL ON TABLES FROM ${quotedRuntimeRole}`,
  );
  await manager.query(
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${quotedMigrationRole} REVOKE ALL ON SEQUENCES FROM ${quotedRuntimeRole}`,
  );
  await manager.query(
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${quotedMigrationRole} IN SCHEMA public REVOKE ALL ON SEQUENCES FROM ${quotedRuntimeRole}`,
  );
  await manager.query(
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${quotedMigrationRole} REVOKE ALL ON TYPES FROM ${quotedRuntimeRole}`,
  );
  await manager.query(
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${quotedMigrationRole} IN SCHEMA public REVOKE ALL ON TYPES FROM ${quotedRuntimeRole}`,
  );
  await manager.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ${quotedRuntimeRole}`);
  await manager.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM ${quotedRuntimeRole}`);
  for (const { table, privileges } of RUNTIME_TABLE_PRIVILEGES) {
    if (!present.has(table)) continue;
    await manager.query(
      `GRANT ${privileges.join(', ')} ON TABLE public.${quoteIdentifier(table)} TO ${quotedRuntimeRole}`,
    );
  }
}

async function revokeRuntimeMigrationHistoryPrivilegesInTransaction(
  manager: QueryManager,
  runtimeRole: string,
  options: RuntimeHistoryPrivilegeOptions,
): Promise<void> {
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
  const quotedRuntimeRole = quoteIdentifier(runtimeRole);
  await manager.query(`REVOKE ALL PRIVILEGES ON TABLE public.migrations FROM ${quotedRuntimeRole}`);
  if (objects.migration_sequence_exists) {
    await manager.query(`REVOKE ALL PRIVILEGES ON SEQUENCE public.migrations_id_seq FROM ${quotedRuntimeRole}`);
  }
}
