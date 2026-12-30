import { MigrationInterface, QueryRunner } from 'typeorm';

type FenceTarget = Readonly<{ table: string; tenantColumnCandidates: readonly string[] }>;

const ROOT_ID = ['id'] as const;
const TENANT_COLUMN = ['tenant_id', 'tenantId'] as const;

/**
 * Install a database-level write barrier on every included entity in the
 * tenant recovery registry. RELATION_PATH and all other excluded entries are
 * intentionally absent: they are not part of a recoverable package.
 */
const FENCE_TARGETS: readonly FenceTarget[] = [
  { table: 'tenants', tenantColumnCandidates: ROOT_ID },
  ...[
    'empresas', 'ambientes', 'paginas_evento', 'medalhas', 'clientes',
    'funcionarios', 'mesas', 'produtos', 'pontos_entrega', 'eventos',
    'turnos_funcionario', 'aberturas_caixa', 'comandas', 'movimentacoes_caixa',
    'sangrias', 'fechamentos_caixa', 'medalhas_garcons', 'avaliacoes',
    'comanda_agregados', 'pedidos', 'itens_pedido', 'retiradas_itens',
    'tenant_lifecycle_notification_recipients', 'subscriptions',
    'payment_transactions', 'support_tickets',
  ].map((table) => ({ table, tenantColumnCandidates: TENANT_COLUMN })),
];

const FUNCTION_NAME = 'tenant_recovery_write_fence_before_write';
const STATEMENT_FUNCTION_NAME = 'tenant_recovery_write_fence_before_statement';
const MAINTENANCE_HELPER_NAME = 'tenant_recovery_write_fence_is_maintenance';
const TRIGGER_PREFIX = 'trg_tenant_recovery_write_fence';
const LOCK_NAMESPACE = 'pubsystem:tenant-recovery-package-lifecycle:v2:';

export class AddTenantRecoveryWriteFence1799000000000 implements MigrationInterface {
  name = 'AddTenantRecoveryWriteFence1799000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const schemaRows = await queryRunner.query('SELECT current_schema() AS schema_name') as Array<{ schema_name: string }>;
    const schema = schemaRows[0]?.schema_name;
    if (!schema || !/^[A-Za-z_][A-Za-z0-9_$]*$/.test(schema)) {
      throw new Error('Tenant recovery write fence requires a valid current schema.');
    }

    const missingTargets: string[] = [];
    const resolvedTargets: Array<{ table: string; tenantColumn: string }> = [];
    for (const target of FENCE_TARGETS) {
      const rows = await queryRunner.query(
        `SELECT column_name
           FROM information_schema.columns
          WHERE table_schema = $1 AND table_name = $2
            AND column_name = ANY($3::text[])
          ORDER BY CASE column_name ${target.tenantColumnCandidates.map((column, index) => `WHEN '${column}' THEN ${index}`).join(' ')} ELSE ${target.tenantColumnCandidates.length} END
          LIMIT 1`,
        [schema, target.table, [...target.tenantColumnCandidates]],
      ) as Array<{ column_name: string }>;
      const tenantColumn = rows[0]?.column_name;
      if (!tenantColumn) {
        missingTargets.push(`${target.table}.${target.tenantColumnCandidates.join('|')}`);
        continue;
      }
      resolvedTargets.push({ table: target.table, tenantColumn });
    }
    if (missingTargets.length) {
      throw new Error(`Tenant recovery write fence cannot cover registry entries: ${missingTargets.join(', ')}`);
    }

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION ${this.qualified(schema, MAINTENANCE_HELPER_NAME)}(target_tenant_id uuid)
      RETURNS boolean
      LANGUAGE sql
      SECURITY DEFINER
      SET search_path = pg_catalog
      AS $tenant_recovery_fence_lookup$
        SELECT EXISTS (
          SELECT 1 FROM ${this.qualified(schema, 'tenant_recovery_maintenance')} m
           WHERE m.tenant_id = target_tenant_id AND m.state = 'MAINTENANCE'
        )
      $tenant_recovery_fence_lookup$;
      REVOKE ALL ON FUNCTION ${this.qualified(schema, MAINTENANCE_HELPER_NAME)}(uuid) FROM PUBLIC;
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION ${this.qualified(schema, FUNCTION_NAME)}()
      RETURNS trigger
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = pg_catalog
      AS $tenant_recovery_fence$
      DECLARE
        old_tenant_id uuid;
        new_tenant_id uuid;
        locked_tenant_id uuid;
        lock_key bigint;
        maintenance_active boolean;
        coordinator_owns_fence boolean;
      BEGIN
        IF TG_OP <> 'INSERT' THEN
          old_tenant_id := NULLIF(to_jsonb(OLD) ->> TG_ARGV[0], '')::uuid;
        END IF;
        IF TG_OP <> 'DELETE' THEN
          new_tenant_id := NULLIF(to_jsonb(NEW) ->> TG_ARGV[0], '')::uuid;
        END IF;

        FOR locked_tenant_id IN
          SELECT DISTINCT tenant_id
            FROM unnest(ARRAY[old_tenant_id, new_tenant_id]) AS candidate(tenant_id)
           WHERE tenant_id IS NOT NULL
           ORDER BY tenant_id
        LOOP
          lock_key := hashtextextended('${LOCK_NAMESPACE}' || locked_tenant_id::text, 0);
          SELECT ${this.qualified(schema, MAINTENANCE_HELPER_NAME)}(locked_tenant_id)
            INTO maintenance_active;
          SELECT EXISTS (
            SELECT 1 FROM pg_locks l
             WHERE l.locktype = 'advisory'
               AND l.pid = pg_backend_pid()
               AND l.granted
               AND l.mode = 'ExclusiveLock'
               AND l.objsubid = 1
               AND l.classid = ((lock_key >> 32) & 4294967295)::oid
               AND l.objid = (lock_key & 4294967295)::oid
          ) INTO coordinator_owns_fence;

          -- The bypass is tied to an authenticated, distinct restore LOGIN,
          -- its exact granted bigint exclusive lock, and a durable active row.
          -- Every other writer takes the shared lock, which drains behind a
          -- live coordinator but resumes after that PostgreSQL session dies.
          coordinator_owns_fence := session_user = TG_ARGV[1]
            AND coordinator_owns_fence AND maintenance_active;
          IF NOT coordinator_owns_fence THEN
            PERFORM pg_advisory_xact_lock_shared(lock_key);
          END IF;
        END LOOP;

        IF TG_OP = 'DELETE' THEN
          RETURN OLD;
        END IF;
        RETURN NEW;
      END;
      $tenant_recovery_fence$;
    `);
    await queryRunner.query(`REVOKE ALL ON FUNCTION ${this.qualified(schema, FUNCTION_NAME)}() FROM PUBLIC`);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION ${this.qualified(schema, STATEMENT_FUNCTION_NAME)}()
      RETURNS trigger
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = pg_catalog
      AS $tenant_recovery_statement_fence$
      DECLARE
        tenant_text text;
        target_tenant_id uuid;
        lock_key bigint;
        maintenance_active boolean;
        coordinator_owns_fence boolean;
      BEGIN
        tenant_text := NULLIF(current_setting('app.current_tenant_id', true), '');
        IF tenant_text IS NULL THEN
          RETURN NULL;
        END IF;
        target_tenant_id := tenant_text::uuid;
        lock_key := hashtextextended('${LOCK_NAMESPACE}' || target_tenant_id::text, 0);
        SELECT ${this.qualified(schema, MAINTENANCE_HELPER_NAME)}(target_tenant_id)
          INTO maintenance_active;
        SELECT EXISTS (
          SELECT 1 FROM pg_locks l
           WHERE l.locktype = 'advisory' AND l.pid = pg_backend_pid()
             AND l.granted AND l.mode = 'ExclusiveLock' AND l.objsubid = 1
             AND l.classid = ((lock_key >> 32) & 4294967295)::oid
             AND l.objid = (lock_key & 4294967295)::oid
        ) INTO coordinator_owns_fence;
        coordinator_owns_fence := session_user = TG_ARGV[0]
          AND coordinator_owns_fence AND maintenance_active;
        IF NOT coordinator_owns_fence THEN
          -- Acquire before PostgreSQL takes any target-row lock. The row trigger
          -- repeats this idempotently as a defense for writes without tenant GUC.
          PERFORM pg_advisory_xact_lock_shared(lock_key);
        END IF;
        RETURN NULL;
      END;
      $tenant_recovery_statement_fence$;
    `);
    await queryRunner.query(`REVOKE ALL ON FUNCTION ${this.qualified(schema, STATEMENT_FUNCTION_NAME)}() FROM PUBLIC`);

    for (const target of resolvedTargets) {
      const triggerName = `${TRIGGER_PREFIX}_${target.table}`;
      const statementTriggerName = `${TRIGGER_PREFIX}_statement_${target.table}`;
      await queryRunner.query(
        `DROP TRIGGER IF EXISTS ${this.quote(statementTriggerName)} ON ${this.qualified(schema, target.table)}`,
      );
      await queryRunner.query(
        `CREATE TRIGGER ${this.quote(statementTriggerName)}
         BEFORE INSERT OR UPDATE OR DELETE ON ${this.qualified(schema, target.table)}
         FOR EACH STATEMENT EXECUTE FUNCTION ${this.qualified(schema, STATEMENT_FUNCTION_NAME)}(
           ${this.quoteLiteral(process.env.TENANT_RECOVERY_RESTORE_DB_ROLE?.trim() ?? '')}
         )`,
      );
      await queryRunner.query(
        `DROP TRIGGER IF EXISTS ${this.quote(triggerName)} ON ${this.qualified(schema, target.table)}`,
      );
      await queryRunner.query(
        `CREATE TRIGGER ${this.quote(triggerName)}
         BEFORE INSERT OR UPDATE OR DELETE ON ${this.qualified(schema, target.table)}
         FOR EACH ROW EXECUTE FUNCTION ${this.qualified(schema, FUNCTION_NAME)}(
           ${this.quoteLiteral(target.tenantColumn)},
           ${this.quoteLiteral(process.env.TENANT_RECOVERY_RESTORE_DB_ROLE?.trim() ?? '')}
         )`,
      );
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const schemaRows = await queryRunner.query('SELECT current_schema() AS schema_name') as Array<{ schema_name: string }>;
    const schema = schemaRows[0]?.schema_name;
    if (!schema || !/^[A-Za-z_][A-Za-z0-9_$]*$/.test(schema)) return;
    for (const target of FENCE_TARGETS) {
      await queryRunner.query(
        `DROP TRIGGER IF EXISTS ${this.quote(`${TRIGGER_PREFIX}_statement_${target.table}`)} ON ${this.qualified(schema, target.table)}`,
      );
      await queryRunner.query(
        `DROP TRIGGER IF EXISTS ${this.quote(`${TRIGGER_PREFIX}_${target.table}`)} ON ${this.qualified(schema, target.table)}`,
      );
    }
    await queryRunner.query(`DROP FUNCTION IF EXISTS ${this.qualified(schema, FUNCTION_NAME)}()`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS ${this.qualified(schema, STATEMENT_FUNCTION_NAME)}()`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS ${this.qualified(schema, MAINTENANCE_HELPER_NAME)}(uuid)`);
  }

  private quote(identifier: string): string {
    return `"${identifier.replace(/"/g, '""')}"`;
  }

  private quoteLiteral(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
  }

  private qualified(schema: string, identifier: string): string {
    return `${this.quote(schema)}.${this.quote(identifier)}`;
  }
}
