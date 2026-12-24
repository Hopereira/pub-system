import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  DataSource,
  Migration,
  MigrationExecutor,
  MigrationInterface,
  QueryRunner,
} from 'typeorm';

export const BASELINE_VERSION = 'pubsystem-entity-snapshot-08e204-v1';
export const BASELINE_SHA256 =
  'DC0CBB1690EE7922BD3023857B31D7F320481768465FAA3F957F129560FA1288';
export const BASELINE_METADATA_TABLE = 'pubsystem_schema_baseline';
export const MIGRATION_TABLE = 'migrations';
export const TENANT_BACKFILL_MIGRATION =
  'MultiTenantFKsAndConstraints1709766000000';

const INITIALIZER_SENTINEL_OBJECTS = [
  'relation:i:op41_runtime_privilege_state_pkey',
  'relation:r:op41_runtime_privilege_state',
  'type:op41_runtime_privilege_state',
] as const;

const BASELINE_RELATIVE_PATH = path.join(
  'bootstrap',
  'v1-entity-snapshot-08e204.sql',
);

const TENANT_BACKFILL_TABLES = [
  'ambientes',
  'mesas',
  'produtos',
  'comandas',
  'comanda_agregados',
  'pedidos',
  'itens_pedido',
  'retiradas_itens',
  'empresas',
  'funcionarios',
  'clientes',
  'eventos',
  'paginas_evento',
  'pontos_entrega',
  'aberturas_caixa',
  'fechamentos_caixa',
  'sangrias',
  'movimentacoes_caixa',
  'avaliacoes',
  'turnos_funcionario',
  'medalhas',
  'medalhas_garcons',
  'layouts_estabelecimento',
  'audit_logs',
  'refresh_tokens',
];

type BaselineState = 'fresh-baseline' | 'existing-installation';

function configuredDatabase(dataSource: DataSource): string {
  const database = dataSource.options.database;
  if (typeof database !== 'string' || database.trim() === '') {
    throw new Error('DB_DATABASE deve identificar explicitamente o banco alvo.');
  }
  return database;
}

function configuredDatabaseTarget(dataSource: DataSource): string {
  const postgresOptions = dataSource.options as {
    host?: unknown;
    port?: unknown;
  };
  const host = postgresOptions.host;
  const port = postgresOptions.port ?? 5432;
  const database = configuredDatabase(dataSource);
  if (typeof host !== 'string' || host.trim() === '') {
    throw new Error('DB_HOST deve identificar explicitamente o destino do banco.');
  }
  const targetHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  if (!Number.isInteger(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error('DB_PORT deve identificar explicitamente a porta do banco alvo.');
  }
  return `${targetHost}:${port}/${database}`;
}

function baselineSqlPath(): string {
  return path.join(__dirname, BASELINE_RELATIVE_PATH);
}

async function tableExists(
  queryRunner: QueryRunner,
  tableName: string,
): Promise<boolean> {
  const rows = await queryRunner.query(
    `SELECT 1
       FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = $1`,
    [tableName],
  );
  return rows.length > 0;
}

async function assertConfiguredDatabase(
  queryRunner: QueryRunner,
  dataSource: DataSource,
): Promise<string> {
  const expected = configuredDatabase(dataSource);
  const rows = await queryRunner.query('SELECT current_database() AS name');
  if (rows[0]?.name !== expected) {
    throw new Error(
      `Banco conectado (${rows[0]?.name ?? 'desconhecido'}) difere de DB_DATABASE (${expected}); bootstrap recusado.`,
    );
  }
  return expected;
}

async function publicSchemaObjects(queryRunner: QueryRunner): Promise<string[]> {
  const rows = await queryRunner.query(
    `SELECT object_name
       FROM (
         SELECT 'relation:' || c.relkind::text || ':' || c.relname AS object_name
           FROM pg_class c
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public'
            AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f', 'i', 'I')
            AND NOT EXISTS (
              SELECT 1 FROM pg_depend d
               WHERE d.classid = 'pg_class'::regclass
                 AND d.objid = c.oid
                 AND d.deptype = 'e'
            )
         UNION ALL
         SELECT 'type:' || t.typname
           FROM pg_type t
           JOIN pg_namespace n ON n.oid = t.typnamespace
          WHERE n.nspname = 'public'
            AND t.typtype IN ('c', 'd', 'e')
            AND NOT EXISTS (
              SELECT 1 FROM pg_depend d
               WHERE d.classid = 'pg_type'::regclass
                 AND d.objid = t.oid
                 AND d.deptype = 'e'
            )
         UNION ALL
         SELECT 'function:' || p.oid::regprocedure::text
           FROM pg_proc p
           JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public'
            AND NOT EXISTS (
              SELECT 1 FROM pg_depend d
               WHERE d.classid = 'pg_proc'::regclass
                 AND d.objid = p.oid
                 AND d.deptype = 'e'
            )
       ) AS public_objects
      ORDER BY object_name`,
  );
  return rows.map((row: { object_name: string }) => row.object_name);
}

async function migrationHistory(
  queryRunner: QueryRunner,
): Promise<{
  exists: boolean;
  rows: Array<{ id: number; timestamp: string | number; name: string }>;
}> {
  const exists = await tableExists(queryRunner, MIGRATION_TABLE);
  if (!exists) return { exists: false, rows: [] };

  const rows = await queryRunner.query(
    'SELECT id, timestamp, name FROM public."migrations" ORDER BY id',
  );
  return { exists: true, rows };
}

function assertMigrationHistoryIsKnownPrefix(
  dataSource: DataSource,
  appliedRows: Array<{ id: number; timestamp: string | number; name: string }>,
): void {
  const ordered = dataSource.migrations
    .map((migration, originalOrder) => {
      const name = migration.name || migration.constructor.name;
      const timestampText = name.match(/(\d{13})$/)?.[1];
      const timestamp = Number(timestampText);
      if (!timestampText || !Number.isSafeInteger(timestamp)) {
        throw new Error(
          `Migration registrada sem timestamp TypeORM válido (${name}); bootstrap recusado.`,
        );
      }
      return { name, timestamp, originalOrder };
    })
    .sort((left, right) => left.timestamp - right.timestamp || left.originalOrder - right.originalOrder);

  const expectedPrefix = ordered.slice(0, appliedRows.length);
  if (
    appliedRows.length > ordered.length ||
    appliedRows.some((row, index) => {
      const expected = expectedPrefix[index];
      return (
        !expected ||
        row.name !== expected.name ||
        !Number.isSafeInteger(Number(row.id)) ||
        Number(row.id) <= 0 ||
        Number(row.timestamp) !== expected.timestamp
      );
    }) ||
    new Set(appliedRows.map((row) => row.name)).size !== appliedRows.length ||
    new Set(appliedRows.map((row) => Number(row.id))).size !== appliedRows.length
  ) {
    throw new Error(
      'Histórico TypeORM não corresponde a um prefixo canônico com IDs e timestamps íntegros desta candidata; bootstrap recusado.',
    );
  }
}

async function validateExistingBaselineMarker(
  queryRunner: QueryRunner,
  hasMigrationHistory: boolean,
  expectedHash: string,
): Promise<BaselineState | null> {
  if (!(await tableExists(queryRunner, BASELINE_METADATA_TABLE))) return null;

  const rows = await queryRunner.query(
    `SELECT version, sha256
       FROM public."${BASELINE_METADATA_TABLE}"
      ORDER BY version`,
  );
  if (rows.length === 0 && hasMigrationHistory) {
    return 'existing-installation';
  }
  if (
    rows.length !== 1 ||
    rows[0].version !== BASELINE_VERSION ||
    String(rows[0].sha256).toUpperCase() !== expectedHash
  ) {
    throw new Error(
      'Metadados do baseline ausentes, desconhecidos ou com hash incompatível; bootstrap recusado.',
    );
  }
  return 'fresh-baseline';
}

/**
 * Installs the immutable v1 SQL baseline only in a truly empty public schema.
 * Existing installations with a non-empty TypeORM history bypass the baseline.
 */
export async function prepareDatabaseBaseline(
  dataSource: DataSource,
  bootstrapConfirmation = process.env.DB_BOOTSTRAP_CONFIRM,
  suppliedQueryRunner?: QueryRunner,
): Promise<BaselineState> {
  const ownsQueryRunner = !suppliedQueryRunner;
  const queryRunner = suppliedQueryRunner ?? dataSource.createQueryRunner();
  if (ownsQueryRunner) {
    await queryRunner.connect();
    await queryRunner.query(
      'SELECT pg_advisory_lock(hashtext($1))',
      [`pubsystem-schema-bootstrap:${configuredDatabase(dataSource)}`],
    );
  }
  await queryRunner.startTransaction();

  try {
    await assertConfiguredDatabase(queryRunner, dataSource);
    const history = await migrationHistory(queryRunner);
    assertMigrationHistoryIsKnownPrefix(dataSource, history.rows);
    const baselinePath = baselineSqlPath();
    if (!fs.existsSync(baselinePath)) {
      throw new Error(`Baseline versionado ausente: ${baselinePath}`);
    }
    const sql = fs.readFileSync(baselinePath, 'utf8');
    // Git may check this tracked SQL out with CRLF on Windows. Verify the
    // reviewed canonical LF content so the same baseline hash is portable.
    const canonicalSql = sql.replace(/\r\n/g, '\n');
    const actualHash = createHash('sha256')
      .update(canonicalSql, 'utf8')
      .digest('hex')
      .toUpperCase();
    if (actualHash !== BASELINE_SHA256) {
      throw new Error(
        `Hash do baseline v1 divergiu (esperado ${BASELINE_SHA256}, recebido ${actualHash}); bootstrap recusado.`,
      );
    }

    const markerState = await validateExistingBaselineMarker(
      queryRunner,
      history.rows.length > 0,
      actualHash,
    );
    if (markerState) {
      await queryRunner.commitTransaction();
      return markerState;
    }

    // A pre-baseline installation is identified by its real, non-empty
    // TypeORM history. Do not demand the new baseline marker from databases
    // that predate this protocol; doing so would reject every supported
    // in-place upgrade before pending migrations can run.
    if (history.rows.length > 0) {
      await queryRunner.commitTransaction();
      return 'existing-installation';
    }

    if (history.exists) {
      throw new Error(
        'Tabela migrations existe sem registros e sem marcador de baseline; schema parcial/ambíguo, bootstrap recusado.',
      );
    }

    const existingObjects = await publicSchemaObjects(queryRunner);
    const existingObjectSet = new Set(existingObjects);
    const initializerSentinelObjectSet = new Set<string>(INITIALIZER_SENTINEL_OBJECTS);
    const hasCompleteInitializerSentinel = INITIALIZER_SENTINEL_OBJECTS.every((object) =>
      existingObjectSet.has(object),
    );
    const unexpectedObjects = hasCompleteInitializerSentinel
      ? existingObjects.filter((object) => !initializerSentinelObjectSet.has(object))
      : existingObjects;
    if (unexpectedObjects.length > 0) {
      throw new Error(
        `Schema público contém objetos sem histórico ou baseline reconhecido (${unexpectedObjects.join(', ')}); bootstrap recusado.`,
      );
    }

    const expectedTarget = configuredDatabaseTarget(dataSource);
    if (bootstrapConfirmation !== expectedTarget) {
      throw new Error(
        `Banco vazio confirmado. Para instalação inicial, defina DB_BOOTSTRAP_CONFIRM exatamente como ${expectedTarget}.`,
      );
    }

    // Recheck after the advisory lock, then apply the checked-in SQL atomically.
    await queryRunner.query(sql);
    await queryRunner.query(`
      CREATE TABLE public."${BASELINE_METADATA_TABLE}" (
        version varchar(64) PRIMARY KEY,
        sha256 char(64) NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `INSERT INTO public."${BASELINE_METADATA_TABLE}" (version, sha256)
       VALUES ($1, $2)`,
      [BASELINE_VERSION, actualHash],
    );
    await queryRunner.commitTransaction();
    return 'fresh-baseline';
  } catch (error) {
    if (queryRunner.isTransactionActive) {
      await queryRunner.rollbackTransaction();
    }
    throw error;
  } finally {
    if (ownsQueryRunner) {
      await queryRunner.query(
        'SELECT pg_advisory_unlock(hashtext($1))',
        [`pubsystem-schema-bootstrap:${configuredDatabase(dataSource)}`],
      );
      await queryRunner.release();
    }
  }
}

/**
 * The historical 170976 migration assigns every NULL tenant_id to one selected
 * tenant. Refuse to let that backfill cross multiple tenant identities.
 */
export async function assertTenantBackfillOwnershipSafe(
  dataSource: DataSource,
  suppliedQueryRunner?: QueryRunner,
): Promise<void> {
  const ownsQueryRunner = !suppliedQueryRunner;
  const queryRunner = suppliedQueryRunner ?? dataSource.createQueryRunner();
  if (ownsQueryRunner) await queryRunner.connect();
  try {
    const migrationsTable = await tableExists(queryRunner, MIGRATION_TABLE);
    const executedRows = migrationsTable
      ? await queryRunner.query(
          'SELECT name FROM public."migrations" WHERE name = $1',
          [TENANT_BACKFILL_MIGRATION],
        )
      : [];
    if (executedRows.length > 0) return;

    const tenantTableExists = await tableExists(queryRunner, 'tenants');
    if (!tenantTableExists) {
      throw new Error(
        `${TENANT_BACKFILL_MIGRATION} pendente sem tenants; execute o bootstrap versionado antes das migrations.`,
      );
    }
    const tenants = await queryRunner.query(
      'SELECT COUNT(*)::bigint AS count FROM public."tenants"',
    );
    const tenantCount = Number(tenants[0]?.count ?? 0);
    let unownedRows = 0;

    for (const table of TENANT_BACKFILL_TABLES) {
      if (!(await tableExists(queryRunner, table))) continue;
      const columns = await queryRunner.query(
        `SELECT 1
           FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = $1
            AND column_name = 'tenant_id'`,
        [table],
      );
      const counts = columns.length > 0
        ? await queryRunner.query(
            `SELECT COUNT(*)::bigint AS total,
                    COUNT(*) FILTER (WHERE tenant_id IS NULL)::bigint AS unowned
               FROM public."${table}"`,
          )
        : await queryRunner.query(
            `SELECT COUNT(*)::bigint AS total, COUNT(*)::bigint AS unowned
               FROM public."${table}"`,
          );
      unownedRows += Number(counts[0]?.unowned ?? 0);
    }

    if (unownedRows > 0) {
      throw new Error(
        `${TENANT_BACKFILL_MIGRATION} bloqueada: ${unownedRows} registro(s) sem tenant entre ${tenantCount} tenant(s); não há prova de propriedade para atribuição automática.`,
      );
    }
  } finally {
    if (ownsQueryRunner) await queryRunner.release();
  }
}

async function lockTenantBackfillTables(queryRunner: QueryRunner): Promise<void> {
  const tables = ['tenants', ...TENANT_BACKFILL_TABLES];
  const existing: string[] = [];
  for (const table of tables) {
    if (await tableExists(queryRunner, table)) existing.push(table);
  }
  if (!existing.includes('tenants')) {
    throw new Error(`${TENANT_BACKFILL_MIGRATION} pendente sem tenants; backfill recusado.`);
  }
  const quoted = existing.map((table) => `public."${table}"`).join(', ');
  await queryRunner.query(`LOCK TABLE ${quoted} IN SHARE ROW EXCLUSIVE MODE`);
}

/**
 * Serializes the migration chain and keeps 170976's ownership preflight under
 * write-blocking table locks on the same PostgreSQL session/transaction.
 */
export async function runMigrationsSafely(dataSource: DataSource): Promise<Migration[]> {
  const queryRunner = dataSource.createQueryRunner();
  await queryRunner.connect();
  const lockName = `pubsystem-schema-bootstrap:${configuredDatabase(dataSource)}`;
  await queryRunner.query('SELECT pg_advisory_lock(hashtext($1))', [lockName]);

  const originalMigrations = dataSource.migrations;
  try {
    const state = await prepareDatabaseBaseline(dataSource, undefined, queryRunner);
    const migrations = [...dataSource.migrations].sort((left, right) => {
      const leftTimestamp = Number((left.name || left.constructor.name).match(/(\d{13})$/)?.[1]);
      const rightTimestamp = Number((right.name || right.constructor.name).match(/(\d{13})$/)?.[1]);
      return leftTimestamp - rightTimestamp;
    });
    const tenantMigrationIndex = migrations.findIndex(
      (migration) => (migration.name || migration.constructor.name) === TENANT_BACKFILL_MIGRATION,
    );

    const executePending = async (phase: MigrationInterface[]) => {
      (dataSource as unknown as { migrations: MigrationInterface[] }).migrations = phase;
      const executor = new MigrationExecutor(dataSource, queryRunner);
      executor.transaction = 'each';
      return executor.executePendingMigrations();
    };

    if (tenantMigrationIndex < 0) {
      const executed = await executePending(migrations);
      console.log(`Baseline ${state}; migrations executadas: ${executed.length}`);
      return executed;
    }

    const pendingRows = await migrationHistory(queryRunner);
    const appliedCount = pendingRows.rows.length;
    const migrationPending = appliedCount <= tenantMigrationIndex;
    const executed: Migration[] = [];

    if (migrationPending) {
      executed.push(...await executePending(migrations.slice(0, tenantMigrationIndex)));
      (dataSource as unknown as { migrations: MigrationInterface[] }).migrations = migrations;
      const targetClass = migrations[tenantMigrationIndex];
      await queryRunner.startTransaction();
      try {
        await lockTenantBackfillTables(queryRunner);
        await assertTenantBackfillOwnershipSafe(dataSource, queryRunner);
        const executor = new MigrationExecutor(dataSource, queryRunner);
        executor.transaction = 'each';
        const target = (await executor.getAllMigrations()).find(
          (migration) => migration.name === (targetClass.name || targetClass.constructor.name),
        );
        if (!target) throw new Error('Migration 170976 ausente no executor TypeORM.');
        await executor.executeMigration(target);
        await queryRunner.commitTransaction();
        executed.push(target);
      } catch (error) {
        if (queryRunner.isTransactionActive) await queryRunner.rollbackTransaction();
        throw error;
      }
      executed.push(...await executePending(migrations.slice(tenantMigrationIndex + 1)));
    } else {
      executed.push(...await executePending(migrations));
    }
    return executed;
  } finally {
    (dataSource as unknown as { migrations: MigrationInterface[] }).migrations = originalMigrations;
    await queryRunner.query('SELECT pg_advisory_unlock(hashtext($1))', [lockName]);
    await queryRunner.release();
  }
}
