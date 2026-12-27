import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { DataSource, QueryRunner } from 'typeorm';
import { LegalService } from '../../src/modulos/legal/legal.service';
import { assertSafeTestDatabase } from '../helpers/assert-safe-test-database';
import { EnableCookiePreferencesTenantRls1797379300000 } from '../../src/database/migrations/1797379300000-EnableCookiePreferencesTenantRls';
import {
  grantRuntimeApplicationTablePrivileges,
  RUNTIME_TABLE_PRIVILEGES,
} from '../../src/database/runtime-role-privileges';

type PreferenceRow = { id: string; tenant_id: string };
type DbRoleState = {
  current_user: string;
  is_superuser: boolean;
  bypasses_rls: boolean;
  table_owner: string;
  rls_enabled: boolean;
  rls_forced: boolean;
  policy_exists: boolean;
  can_select: boolean;
  can_insert: boolean;
};

function createDataSource(
  username: string | undefined,
  password: string | undefined,
  databaseName = process.env.DB_DATABASE,
): DataSource {
  const host = process.env.DB_HOST;
  const database = databaseName;
  assertSafeTestDatabase({
    nodeEnv: process.env.NODE_ENV,
    host,
    database,
    databaseUrl: process.env.DATABASE_URL,
    allowedHosts: ['localhost', '127.0.0.1', 'postgres', 'pubsystem-op44-02-pg'],
  });
  if (!database?.toLowerCase().endsWith('_test')) {
    throw new Error('Cookie preferences PostgreSQL proof requires a disposable database ending in _test.');
  }
  if (!username) {
    throw new Error('Cookie preferences PostgreSQL proof requires an explicit database role.');
  }
  return new DataSource({
    type: 'postgres',
    host,
    port: Number.parseInt(process.env.DB_PORT ?? '5432', 10),
    username,
    password,
    database,
    ssl: false,
    synchronize: false,
    logging: false,
    extra: { max: 1 },
  });
}

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

describe('cookie_preferences PostgreSQL tenant RLS', () => {
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const userA = randomUUID();
  const userB = randomUUID();
  let setupDataSource: DataSource;
  let sourceDataSource: DataSource;
  let runtimeDataSource: DataSource;
  let isolatedDatabaseName: string;
  let isolatedDatabaseCreated = false;
  let runtimeRoleName: string;
  let runtimeRolePassword: string;
  let runtimeRoleCreated = false;
  let tableCreated = false;
  let rlsMigrationApplied = false;
  let preferenceA: string;
  let preferenceB: string;
  let preferenceWithoutTenant: string;
  const serviceCreatedPreferenceIds: string[] = [];

  beforeAll(async () => {
    sourceDataSource = createDataSource(process.env.DB_USER, process.env.DB_PASSWORD);
    await sourceDataSource.initialize();

    const [setupRole] = await sourceDataSource.query(`
      SELECT current_user, r.rolsuper AS is_superuser
        FROM pg_roles r
       WHERE r.rolname = current_user
    `);
    if (!setupRole?.is_superuser) {
      throw new Error('Cookie preferences PostgreSQL proof requires the isolated test DB setup role to be superuser.');
    }

    isolatedDatabaseName = `op44_cookie_rls_${randomUUID().replace(/-/g, '')}_test`;
    await sourceDataSource.query(`CREATE DATABASE ${quoteIdentifier(isolatedDatabaseName)}`);
    isolatedDatabaseCreated = true;
    setupDataSource = createDataSource(
      process.env.DB_USER,
      process.env.DB_PASSWORD,
      isolatedDatabaseName,
    );
    await setupDataSource.initialize();

    const [{ table_exists: tableExists }] = await setupDataSource.query(`
      SELECT to_regclass('public.cookie_preferences') IS NOT NULL AS table_exists
    `);
    if (tableExists) {
      throw new Error('Cookie preferences PostgreSQL proof requires an isolated test DB without this fixture table.');
    }
    await setupDataSource.query(`
      CREATE TABLE public.cookie_preferences (
        id uuid NOT NULL DEFAULT gen_random_uuid(),
        tenant_id uuid,
        user_id uuid,
        session_id varchar(255),
        essential boolean NOT NULL DEFAULT true,
        functional boolean NOT NULL DEFAULT false,
        analytics boolean NOT NULL DEFAULT false,
        marketing boolean NOT NULL DEFAULT false,
        consent_version varchar(20) NOT NULL DEFAULT '1.0',
        ip_address varchar(45),
        created_at timestamp NOT NULL DEFAULT now(),
        CONSTRAINT pk_cookie_preferences PRIMARY KEY (id)
      )
    `);
    tableCreated = true;
    for (const { table } of RUNTIME_TABLE_PRIVILEGES) {
      if (table === 'cookie_preferences') continue;
      await setupDataSource.query(`
        CREATE TABLE public.${quoteIdentifier(table)} (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id uuid
        )
      `);
    }

    const migrationRunner = setupDataSource.createQueryRunner();
    await migrationRunner.connect();
    try {
      await migrationRunner.startTransaction();
      await new EnableCookiePreferencesTenantRls1797379300000().up(migrationRunner);
      await migrationRunner.commitTransaction();
      rlsMigrationApplied = true;
    } finally {
      if (migrationRunner.isTransactionActive) await migrationRunner.rollbackTransaction();
      await migrationRunner.release();
    }

    const [policyState] = await setupDataSource.query(`
      SELECT c.relrowsecurity AS rls_enabled,
             c.relforcerowsecurity AS rls_forced,
             EXISTS (
               SELECT 1 FROM pg_policy p
                WHERE p.polrelid = c.oid
                  AND p.polname = 'cookie_preferences_tenant_isolation'
             ) AS policy_exists
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = 'cookie_preferences'
    `);
    if (!policyState?.rls_enabled || policyState.rls_forced || !policyState.policy_exists) {
      throw new Error('Synthetic cookie_preferences RLS migration/policy preconditions are invalid.');
    }

    runtimeRoleName = `op44_cookie_rls_${randomUUID().replace(/-/g, '')}`;
    runtimeRolePassword = randomUUID();
    const databaseIdentifier = quoteIdentifier(isolatedDatabaseName);
    await setupDataSource.query(
      `CREATE ROLE "${runtimeRoleName}" WITH LOGIN PASSWORD '${runtimeRolePassword}'
       NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT`,
    );
    runtimeRoleCreated = true;
    await setupDataSource.query(
      `GRANT CONNECT ON DATABASE ${databaseIdentifier} TO "${runtimeRoleName}"`,
    );
    await setupDataSource.query(`GRANT USAGE ON SCHEMA public TO "${runtimeRoleName}"`);
    await grantRuntimeApplicationTablePrivileges(setupDataSource, runtimeRoleName, {
      required: true,
      migrationRole: setupRole.current_user,
    });
    runtimeDataSource = createDataSource(runtimeRoleName, runtimeRolePassword, isolatedDatabaseName);
    await runtimeDataSource.initialize();

    const [roleState] = await runtimeDataSource.query(`
      SELECT current_user,
             r.rolsuper AS is_superuser,
             r.rolbypassrls AS bypasses_rls,
             pg_get_userbyid(c.relowner) AS table_owner,
             c.relrowsecurity AS rls_enabled,
             c.relforcerowsecurity AS rls_forced,
             EXISTS (
               SELECT 1 FROM pg_policy p
                WHERE p.polrelid = c.oid
                  AND p.polname = 'cookie_preferences_tenant_isolation'
             ) AS policy_exists,
             has_table_privilege(current_user, c.oid, 'SELECT') AS can_select,
             has_table_privilege(current_user, c.oid, 'INSERT') AS can_insert
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_roles r ON r.rolname = current_user
       WHERE n.nspname = 'public' AND c.relname = 'cookie_preferences'
    `) as DbRoleState[];
    if (
      !roleState
      || roleState.is_superuser
      || roleState.bypasses_rls
      || roleState.table_owner === roleState.current_user
      || !roleState.rls_enabled
      || roleState.rls_forced
      || !roleState.policy_exists
      || !roleState.can_select
      || !roleState.can_insert
    ) {
      throw new Error('Synthetic runtime role or cookie_preferences RLS/ACL preconditions are invalid.');
    }
    const [restoredAcl] = await runtimeDataSource.query(`
      SELECT has_table_privilege(current_user, 'public.comanda_agregados', 'SELECT') AS can_read_comanda_aggregates,
             has_table_privilege(current_user, 'public.backup_validation_events', 'SELECT') AS can_read_backup_validation_events,
             has_table_privilege(current_user, 'public.comanda_agregados', 'UPDATE') AS can_update_comanda_aggregates,
             has_table_privilege(current_user, 'public.backup_validation_events', 'UPDATE') AS can_update_backup_validation_events
    `);
    if (
      !restoredAcl?.can_read_comanda_aggregates
      || !restoredAcl?.can_read_backup_validation_events
      || restoredAcl?.can_update_comanda_aggregates
      || restoredAcl?.can_update_backup_validation_events
    ) {
      throw new Error('Full runtime ACL reconciliation did not preserve the reviewed SELECT-only additions.');
    }
    await runtimeDataSource.query('SELECT id FROM public.comanda_agregados LIMIT 1');
    await runtimeDataSource.query('SELECT id FROM public.backup_validation_events LIMIT 1');

    const [a] = await setupDataSource.query(
      `INSERT INTO public.cookie_preferences
         (tenant_id, user_id, session_id, essential, functional, analytics, marketing, consent_version)
       VALUES ($1, $2, NULL, true, false, false, false, '1.0')
       RETURNING id`,
      [tenantA, userA],
    );
    const [b] = await setupDataSource.query(
      `INSERT INTO public.cookie_preferences
         (tenant_id, user_id, session_id, essential, functional, analytics, marketing, consent_version)
       VALUES ($1, $2, NULL, true, false, false, false, '1.0')
       RETURNING id`,
      [tenantB, userB],
    );
    const [withoutTenant] = await setupDataSource.query(
      `INSERT INTO public.cookie_preferences
         (tenant_id, user_id, session_id, essential, functional, analytics, marketing, consent_version)
       VALUES (NULL, NULL, NULL, true, false, false, false, '1.0')
       RETURNING id`,
    );
    preferenceA = a.id;
    preferenceB = b.id;
    preferenceWithoutTenant = withoutTenant.id;
  });

  afterAll(async () => {
    if (runtimeDataSource?.isInitialized) await runtimeDataSource.destroy();
    if (setupDataSource?.isInitialized && (preferenceA || preferenceB)) {
      await setupDataSource.query(
        'DELETE FROM public.cookie_preferences WHERE id = ANY($1::uuid[])',
        [[preferenceA, preferenceB, preferenceWithoutTenant, ...serviceCreatedPreferenceIds].filter(Boolean)],
      );
    }
    if (setupDataSource?.isInitialized && runtimeRoleCreated) {
      await setupDataSource.query(`DROP OWNED BY "${runtimeRoleName}"`);
    }
    if (setupDataSource?.isInitialized && tableCreated) {
      if (rlsMigrationApplied) {
        const migrationRunner = setupDataSource.createQueryRunner();
        await migrationRunner.connect();
        try {
          await migrationRunner.startTransaction();
          await new EnableCookiePreferencesTenantRls1797379300000().down(migrationRunner);
          await migrationRunner.commitTransaction();
        } finally {
          if (migrationRunner.isTransactionActive) await migrationRunner.rollbackTransaction();
          await migrationRunner.release();
        }
      }
      await setupDataSource.query('DROP TABLE public.cookie_preferences');
    }
    if (setupDataSource?.isInitialized) await setupDataSource.destroy();
    if (sourceDataSource?.isInitialized && isolatedDatabaseCreated) {
      if (runtimeRoleCreated) {
        await sourceDataSource.query(
          `REVOKE CONNECT ON DATABASE ${quoteIdentifier(isolatedDatabaseName)} FROM "${runtimeRoleName}"`,
        );
        await sourceDataSource.query(`DROP ROLE "${runtimeRoleName}"`);
      }
      await sourceDataSource.query(`DROP DATABASE ${quoteIdentifier(isolatedDatabaseName)}`);
    }
    if (sourceDataSource?.isInitialized) await sourceDataSource.destroy();
  });

  it('isolates tenant reads and resets transaction-local context on the same connection', async () => {
    const runner: QueryRunner = runtimeDataSource.createQueryRunner();
    await runner.connect();
    try {
      const [{ pid }] = await runner.query('SELECT pg_backend_pid()::text AS pid');
      await runner.startTransaction();
      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
      const visibleA = await runner.query(
        'SELECT id, tenant_id FROM public.cookie_preferences WHERE id = ANY($1::uuid[]) ORDER BY id',
        [[preferenceA, preferenceB, preferenceWithoutTenant]],
      ) as PreferenceRow[];
      expect(visibleA.map(({ id }) => id)).toEqual([preferenceA]);
      expect(visibleA.map(({ id }) => id)).not.toContain(preferenceWithoutTenant);
      await runner.commitTransaction();

      const [afterCommit] = await runner.query(`
        SELECT pg_backend_pid()::text AS pid,
               current_setting('app.current_tenant_id', true) AS tenant_id
      `);
      expect(afterCommit.pid).toBe(pid);
      expect([null, '']).toContain(afterCommit.tenant_id);
      const visibleWithoutContext = await runner.query(
        'SELECT id FROM public.cookie_preferences WHERE id = ANY($1::uuid[])',
        [[preferenceA, preferenceB, preferenceWithoutTenant]],
      );
      expect(visibleWithoutContext).toHaveLength(0);

      await runner.startTransaction();
      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantB]);
      const visibleB = await runner.query(
        'SELECT id, tenant_id FROM public.cookie_preferences WHERE id = ANY($1::uuid[]) ORDER BY id',
        [[preferenceA, preferenceB, preferenceWithoutTenant]],
      ) as PreferenceRow[];
      expect(visibleB.map(({ id }) => id)).toEqual([preferenceB]);
      expect(visibleB.map(({ id }) => id)).not.toContain(preferenceWithoutTenant);
      await runner.commitTransaction();
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
    }
  });

  it('enforces WITH CHECK for cross-tenant and tenantless writes', async () => {
    const runner: QueryRunner = runtimeDataSource.createQueryRunner();
    await runner.connect();
    try {
      await runner.startTransaction();
      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
      await expect(runner.query(
        `INSERT INTO public.cookie_preferences
           (tenant_id, user_id, session_id, essential, functional, analytics, marketing, consent_version)
         VALUES ($1, $2, NULL, true, false, false, false, '1.0')`,
        [tenantB, randomUUID()],
      )).rejects.toThrow(/row-level security/i);
      await runner.rollbackTransaction();

      await runner.startTransaction();
      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
      await expect(runner.query(
        `INSERT INTO public.cookie_preferences
           (tenant_id, user_id, session_id, essential, functional, analytics, marketing, consent_version)
         VALUES (NULL, NULL, NULL, true, false, false, false, '1.0')`,
      )).rejects.toThrow(/row-level security/i);
      await runner.rollbackTransaction();

      await runner.startTransaction();
      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
      const [ownTenantInsert] = await runner.query(
        `INSERT INTO public.cookie_preferences
           (tenant_id, user_id, session_id, essential, functional, analytics, marketing, consent_version)
         VALUES ($1, $2, NULL, true, false, false, false, '1.0')
         RETURNING id`,
        [tenantA, randomUUID()],
      );
      expect(ownTenantInsert.id).toBeDefined();
      await runner.rollbackTransaction();

      await runner.startTransaction();
      await runner.query("SELECT set_config('app.current_tenant_id', '', true)");
      await expect(runner.query(
        `INSERT INTO public.cookie_preferences
           (tenant_id, user_id, session_id, essential, functional, analytics, marketing, consent_version)
         VALUES ($1, $2, NULL, true, false, false, false, '1.0')`,
        [tenantA, randomUUID()],
      )).rejects.toThrow(/row-level security/i);
      await runner.rollbackTransaction();
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
    }
  });

  it('uses the shared tenant transaction for authenticated cookie consent reads and writes', async () => {
    const service = new LegalService(runtimeDataSource, {} as any);

    const existingA = await service.getLatestCookieConsent({ tenantId: tenantA, userId: userA });
    const existingB = await service.getLatestCookieConsent({ tenantId: tenantB, userId: userB });
    const crossTenantRead = await service.getLatestCookieConsent({ tenantId: tenantA, userId: userB });

    expect(existingA?.id).toBe(preferenceA);
    expect(existingA?.tenant_id).toBe(tenantA);
    expect(existingB?.id).toBe(preferenceB);
    expect(existingB?.tenant_id).toBe(tenantB);
    expect(crossTenantRead).toBeNull();
    await expect(service.getLatestCookieConsent({ tenantId: '', userId: userA })).rejects.toThrow();

    const recordedA = await service.recordCookieConsent({
      tenantId: tenantA,
      userId: userA,
      essential: true,
      functional: true,
      analytics: false,
      marketing: false,
      consentVersion: '1.0',
      ipAddress: null,
    });
    const recordedB = await service.recordCookieConsent({
      tenantId: tenantB,
      userId: userB,
      essential: true,
      functional: false,
      analytics: false,
      marketing: false,
      consentVersion: '1.0',
      ipAddress: null,
    });
    serviceCreatedPreferenceIds.push(recordedA.id, recordedB.id);

    expect(recordedA.tenant_id).toBe(tenantA);
    expect(recordedA.user_id).toBe(userA);
    expect(recordedB.tenant_id).toBe(tenantB);
    expect(recordedB.user_id).toBe(userB);
  });
});
