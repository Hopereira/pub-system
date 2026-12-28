import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Forward-only tenant isolation for the actual `retiradas_itens` table.
 * The legacy RLS migration names this table incorrectly and therefore skips it.
 * Cross-tenant or orphaned references abort before any persistent DDL.
 */
export class EnableRetiradaItensRowLevelSecurity1795160000000 implements MigrationInterface {
  name = 'EnableRetiradaItensRowLevelSecurity1795160000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const applicationRole = process.env.TENANT_RECOVERY_APP_ROLE;
    if (!applicationRole || !/^[A-Za-z_][A-Za-z0-9_$]*$/.test(applicationRole)) {
      throw new Error('TENANT_RECOVERY_APP_ROLE must explicitly name the application database role.');
    }
    const roleRows = await queryRunner.query(
      'SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1',
      [applicationRole],
    ) as Array<{ rolsuper: boolean; rolbypassrls: boolean }>;
    if (roleRows.length !== 1 || roleRows[0].rolsuper || roleRows[0].rolbypassrls) {
      throw new Error('TENANT_RECOVERY_APP_ROLE must exist and must not have SUPERUSER or BYPASSRLS.');
    }
    const quotedApplicationRole = `"${applicationRole.replace(/"/g, '""')}"`;
    const requiredColumns: Record<string, string[]> = {
      retiradas_itens: ['tenant_id', 'item_pedido_id', 'garcom_id', 'ambiente_id'],
      itens_pedido: ['tenant_id', 'id'],
      funcionarios: ['tenant_id', 'id'],
      ambientes: ['tenant_id', 'id'],
    };
    for (const [table, columns] of Object.entries(requiredColumns)) {
      const found = await queryRunner.query(
        `SELECT column_name FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = $1 AND column_name = ANY($2::text[])`,
        [table, columns],
      ) as Array<{ column_name: string }>;
      if (found.length !== columns.length) throw new Error(`Required tenant recovery schema missing for ${table}.`);
    }
    // `funcionarios.tenant_id` is nullable in the canonical baseline; the
    // composite FK below still makes a NULL-tenant employee impossible to
    // reference from a tenant-scoped withdrawal. Child FK columns and the
    // other tenant keys must retain the canonical non-null contract.
    const requiredNotNullColumns = [
      ['retiradas_itens', 'tenant_id'],
      ['retiradas_itens', 'item_pedido_id'],
      ['retiradas_itens', 'garcom_id'],
      ['retiradas_itens', 'ambiente_id'],
      ['itens_pedido', 'tenant_id'],
      ['ambientes', 'tenant_id'],
    ] as const;
    for (const [table, column] of requiredNotNullColumns) {
      const notNull = await queryRunner.query(`
        SELECT is_nullable FROM information_schema.columns
         WHERE table_schema='public' AND table_name=$1 AND column_name=$2
      `, [table, column]) as Array<{ is_nullable: string }>;
      if (notNull.length !== 1 || notNull[0].is_nullable !== 'NO') {
        throw new Error(`public.${table}.${column} must be NOT NULL before tenant-scoped withdrawal references.`);
      }
    }

    // Serialize against all writers and validate references before adding constraints.
    await queryRunner.query(`LOCK TABLE public.ambientes, public.funcionarios, public.itens_pedido, public.retiradas_itens IN SHARE ROW EXCLUSIVE MODE`);
    for (const [column, parentTable] of [
      ['item_pedido_id', 'itens_pedido'],
      ['garcom_id', 'funcionarios'],
      ['ambiente_id', 'ambientes'],
    ] as const) {
      const mismatch = await queryRunner.query(`
        SELECT EXISTS (
          SELECT 1 FROM public.retiradas_itens child
          LEFT JOIN public.${parentTable} parent ON parent.id = child.${column}
          WHERE parent.id IS NULL OR parent.tenant_id IS DISTINCT FROM child.tenant_id
        ) AS invalid_reference
      `) as Array<{ invalid_reference: boolean }>;
      if (mismatch[0]?.invalid_reference !== false) {
        throw new Error(`retiradas_itens has orphaned or cross-tenant ${column} references; refusing RLS migration.`);
      }
    }

    for (const [table, index] of [
      ['itens_pedido', 'uq_itens_pedido_tenant_id_id'],
      ['funcionarios', 'uq_funcionarios_tenant_id_id'],
      ['ambientes', 'uq_ambientes_tenant_id_id'],
    ] as const) {
      await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "${index}" ON public."${table}" (tenant_id, id)`);
      const definition = await queryRunner.query(`
        SELECT i.indisunique AS unique_index, i.indisvalid AS valid_index,
          i.indisready AS ready_index, i.indpred IS NULL AND i.indexprs IS NULL
            AND i.indnkeyatts = 2 AND i.indnatts = 2 AS exact_shape,
          string_agg(a.attname::text, ',' ORDER BY key_column.ordinality) AS columns
        FROM pg_index i
        JOIN pg_class index_class ON index_class.oid=i.indexrelid
        JOIN LATERAL unnest(i.indkey) WITH ORDINALITY key_column(attnum, ordinality) ON true
        JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=key_column.attnum
        WHERE index_class.oid=to_regclass($1) AND i.indrelid=to_regclass($2)
        GROUP BY i.indisunique, i.indisvalid, i.indisready, i.indpred, i.indexprs, i.indnkeyatts, i.indnatts
      `, [`public.${index}`, `public.${table}`]) as Array<{
        unique_index: boolean; valid_index: boolean; ready_index: boolean; exact_shape: boolean; columns: string;
      }>;
      if (definition.length !== 1 || definition[0].unique_index !== true || definition[0].valid_index !== true
        || definition[0].ready_index !== true || definition[0].exact_shape !== true || definition[0].columns !== 'tenant_id,id') {
        throw new Error(`Required unique tenant reference index has an unexpected definition: public.${index}.`);
      }
    }
    for (const [constraint, parentTable, column] of [
      ['fk_retiradas_itens_tenant_item', 'itens_pedido', 'item_pedido_id'],
      ['fk_retiradas_itens_tenant_funcionario', 'funcionarios', 'garcom_id'],
      ['fk_retiradas_itens_tenant_ambiente', 'ambientes', 'ambiente_id'],
    ] as const) {
      const exists = await queryRunner.query(
        'SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = $1::regclass AND conname = $2) AS present',
        ['public.retiradas_itens', constraint],
      ) as Array<{ present: boolean }>;
      if (!exists[0]?.present) {
        await queryRunner.query(`ALTER TABLE public.retiradas_itens
          ADD CONSTRAINT "${constraint}" FOREIGN KEY (tenant_id, "${column}")
          REFERENCES public."${parentTable}" (tenant_id, id) ON DELETE CASCADE NOT VALID`);
      }
      await queryRunner.query(`ALTER TABLE public.retiradas_itens VALIDATE CONSTRAINT "${constraint}"`);
      const definition = await queryRunner.query(`
        SELECT c.convalidated AS validated, c.confdeltype='c' AS delete_cascade,
          c.confrelid=to_regclass($2) AS exact_parent,
          (SELECT string_agg(a.attname::text, ',' ORDER BY key_column.ordinality)
             FROM unnest(c.conkey) WITH ORDINALITY key_column(attnum, ordinality)
             JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=key_column.attnum) AS child_columns,
          (SELECT string_agg(a.attname::text, ',' ORDER BY key_column.ordinality)
             FROM unnest(c.confkey) WITH ORDINALITY key_column(attnum, ordinality)
             JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=key_column.attnum) AS parent_columns
        FROM pg_constraint c
        WHERE c.conrelid=to_regclass('public.retiradas_itens') AND c.conname=$1 AND c.contype='f'
      `, [constraint, `public.${parentTable}`]) as Array<{
        validated: boolean; delete_cascade: boolean; exact_parent: boolean; child_columns: string; parent_columns: string;
      }>;
      if (definition.length !== 1 || definition[0].validated !== true || definition[0].delete_cascade !== true
        || definition[0].exact_parent !== true || definition[0].child_columns !== `tenant_id,${column}`
        || definition[0].parent_columns !== 'tenant_id,id') {
        throw new Error(`Tenant-scoped reference constraint has an unexpected definition: ${constraint}.`);
      }
    }

    const tenantPredicate = `NULLIF(current_setting('app.current_tenant_id', true), '') IS NOT NULL
      AND tenant_id::text = current_setting('app.current_tenant_id', true)`;
    await queryRunner.query('ALTER TABLE public.retiradas_itens ENABLE ROW LEVEL SECURITY');
    await queryRunner.query('ALTER TABLE public.retiradas_itens FORCE ROW LEVEL SECURITY');
    await queryRunner.query('DROP POLICY IF EXISTS retiradas_itens_tenant_scope ON public.retiradas_itens');
    await queryRunner.query('DROP POLICY IF EXISTS retiradas_itens_tenant_guard ON public.retiradas_itens');
    await queryRunner.query(`CREATE POLICY retiradas_itens_tenant_scope ON public.retiradas_itens
      AS PERMISSIVE FOR ALL USING (${tenantPredicate}) WITH CHECK (${tenantPredicate})`);
    await queryRunner.query(`CREATE POLICY retiradas_itens_tenant_guard ON public.retiradas_itens
      AS RESTRICTIVE FOR ALL USING (${tenantPredicate}) WITH CHECK (${tenantPredicate})`);
    await queryRunner.query('REVOKE ALL ON TABLE public.retiradas_itens FROM PUBLIC');
    await queryRunner.query(`REVOKE ALL ON TABLE public.retiradas_itens FROM ${quotedApplicationRole}`);
    await queryRunner.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.retiradas_itens TO ${quotedApplicationRole}`);
  }

  async down(): Promise<void> {
    throw new Error('Retirada-item RLS and tenant-scoped references are forward-only; deploy a reviewed forward migration.');
  }
}
