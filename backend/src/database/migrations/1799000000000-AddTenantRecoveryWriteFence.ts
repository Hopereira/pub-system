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
      CREATE OR REPLACE FUNCTION ${this.qualified(schema, FUNCTION_NAME)}()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $tenant_recovery_fence$
      DECLARE
        old_tenant_id uuid;
        new_tenant_id uuid;
        locked_tenant_id uuid;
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
          PERFORM pg_advisory_xact_lock_shared(
            hashtextextended('${LOCK_NAMESPACE}' || locked_tenant_id::text, 0)
          );
        END LOOP;

        IF TG_OP = 'DELETE' THEN
          RETURN OLD;
        END IF;
        RETURN NEW;
      END;
      $tenant_recovery_fence$;
    `);

    for (const target of resolvedTargets) {
      const triggerName = `${TRIGGER_PREFIX}_${target.table}`;
      await queryRunner.query(
        `DROP TRIGGER IF EXISTS ${this.quote(triggerName)} ON ${this.qualified(schema, target.table)}`,
      );
      await queryRunner.query(
        `CREATE TRIGGER ${this.quote(triggerName)}
         BEFORE INSERT OR UPDATE OR DELETE ON ${this.qualified(schema, target.table)}
         FOR EACH ROW EXECUTE FUNCTION ${this.qualified(schema, FUNCTION_NAME)}(${this.quoteLiteral(target.tenantColumn)})`,
      );
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const schemaRows = await queryRunner.query('SELECT current_schema() AS schema_name') as Array<{ schema_name: string }>;
    const schema = schemaRows[0]?.schema_name;
    if (!schema || !/^[A-Za-z_][A-Za-z0-9_$]*$/.test(schema)) return;
    for (const target of FENCE_TARGETS) {
      await queryRunner.query(
        `DROP TRIGGER IF EXISTS ${this.quote(`${TRIGGER_PREFIX}_${target.table}`)} ON ${this.qualified(schema, target.table)}`,
      );
    }
    await queryRunner.query(`DROP FUNCTION IF EXISTS ${this.qualified(schema, FUNCTION_NAME)}()`);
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
