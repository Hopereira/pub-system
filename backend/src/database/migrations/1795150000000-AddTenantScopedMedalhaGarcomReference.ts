import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Prevent an award in one tenant from cascading when another tenant's medal
 * is restored. VALIDATE CONSTRAINT is the database's complete integrity proof;
 * the migration never reads cross-tenant rows through an application context.
 */
export class AddTenantScopedMedalhaGarcomReference1795150000000 implements MigrationInterface {
  name = 'AddTenantScopedMedalhaGarcomReference1795150000000';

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
    const tables = await queryRunner.query(`
      SELECT to_regclass('public.medalhas') AS medals,
             to_regclass('public.medalhas_garcons') AS awards
    `);
    if (!tables[0]?.medals || !tables[0]?.awards) {
      throw new Error('Tenant-scoped award reference requires both medal tables');
    }
    await queryRunner.query(`LOCK TABLE public.medalhas, public.medalhas_garcons IN SHARE ROW EXCLUSIVE MODE`);
    const tenantColumns = await queryRunner.query(`
      SELECT table_name, column_name, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND ((table_name = 'medalhas' AND column_name IN ('tenant_id', 'id'))
          OR (table_name = 'medalhas_garcons' AND column_name IN ('tenant_id', 'medalha_id')))
    `);
    const requiredColumns = ['medalhas.tenant_id', 'medalhas.id', 'medalhas_garcons.tenant_id', 'medalhas_garcons.medalha_id'];
    const actualColumns = new Map(tenantColumns.map((column: { table_name: string; column_name: string; is_nullable: string }) => [
      `${column.table_name}.${column.column_name}`, column.is_nullable,
    ]));
    if (requiredColumns.some((column) => !actualColumns.has(column))
      || actualColumns.get('medalhas.tenant_id') !== 'NO'
      || actualColumns.get('medalhas.id') !== 'NO'
      || actualColumns.get('medalhas_garcons.tenant_id') !== 'NO'
      || actualColumns.get('medalhas_garcons.medalha_id') !== 'NO') {
      throw new Error('Tenant-scoped award reference requires non-null tenant identifiers');
    }

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS ux_medalhas_tenant_id_id
      ON public.medalhas (tenant_id, id)
    `);
    const indexDefinition = await queryRunner.query(`
      SELECT i.indisunique AS unique_index, i.indisvalid AS valid_index,
        i.indisready AS ready_index, i.indpred IS NULL AND i.indexprs IS NULL
          AND i.indnkeyatts = 2 AND i.indnatts = 2 AS exact_shape,
        string_agg(a.attname::text, ',' ORDER BY key_column.ordinality) AS columns
      FROM pg_index i
      JOIN pg_class index_class ON index_class.oid = i.indexrelid
      JOIN LATERAL unnest(i.indkey) WITH ORDINALITY key_column(attnum, ordinality) ON true
      JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = key_column.attnum
      WHERE index_class.oid = to_regclass($1) AND i.indrelid = to_regclass($2)
      GROUP BY i.indisunique, i.indisvalid, i.indisready, i.indpred, i.indexprs, i.indnkeyatts, i.indnatts
    `, ['public.ux_medalhas_tenant_id_id', 'public.medalhas']) as Array<{
      unique_index: boolean; valid_index: boolean; ready_index: boolean; exact_shape: boolean; columns: string;
    }>;
    if (indexDefinition.length !== 1 || indexDefinition[0].unique_index !== true
      || indexDefinition[0].valid_index !== true || indexDefinition[0].ready_index !== true
      || indexDefinition[0].exact_shape !== true || indexDefinition[0].columns !== 'tenant_id,id') {
      throw new Error('Required unique tenant reference index has an unexpected definition: public.ux_medalhas_tenant_id_id.');
    }
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'fk_medalhas_garcons_tenant_medalha'
            AND conrelid = 'public.medalhas_garcons'::regclass
        ) THEN
          ALTER TABLE public.medalhas_garcons
          ADD CONSTRAINT fk_medalhas_garcons_tenant_medalha
          FOREIGN KEY (tenant_id, medalha_id)
          REFERENCES public.medalhas (tenant_id, id)
          ON DELETE CASCADE
          NOT VALID;
        END IF;
      END $$
    `);
    // Fails the migration if any existing award points across tenants or to a
    // missing medal. No row is changed and the weaker FK remains in place.
    await queryRunner.query(`
      ALTER TABLE public.medalhas_garcons
      VALIDATE CONSTRAINT fk_medalhas_garcons_tenant_medalha
    `);
    const constraint = await queryRunner.query(`
      SELECT c.convalidated AS validated, c.confdeltype = 'c' AS delete_cascade,
        (SELECT string_agg(a.attname::text, ',' ORDER BY key_column.ordinality)
         FROM unnest(c.conkey) WITH ORDINALITY key_column(attnum, ordinality)
         JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = key_column.attnum) AS child_columns,
        (SELECT string_agg(a.attname::text, ',' ORDER BY key_column.ordinality)
         FROM unnest(c.confkey) WITH ORDINALITY key_column(attnum, ordinality)
         JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = key_column.attnum) AS parent_columns
      FROM pg_constraint c
      WHERE c.conname = 'fk_medalhas_garcons_tenant_medalha'
        AND c.contype = 'f'
        AND c.conrelid = 'public.medalhas_garcons'::regclass
        AND c.confrelid = 'public.medalhas'::regclass
    `);
    if (constraint.length !== 1 || constraint[0].validated !== true || constraint[0].delete_cascade !== true
      || constraint[0].child_columns !== 'tenant_id,medalha_id'
      || constraint[0].parent_columns !== 'tenant_id,id') {
      throw new Error('Tenant-scoped award reference migration did not establish the expected validated FK');
    }
    await queryRunner.query(`
      DO $$
      DECLARE constraint_name text;
      BEGIN
        FOR constraint_name IN
          SELECT c.conname
          FROM pg_constraint c
          WHERE c.contype = 'f'
            AND c.conrelid = 'public.medalhas_garcons'::regclass
            AND c.confrelid = 'public.medalhas'::regclass
            AND c.conkey = ARRAY[(SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = c.conrelid AND a.attname = 'medalha_id')]::smallint[]
            AND c.confkey = ARRAY[(SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = c.confrelid AND a.attname = 'id')]::smallint[]
        LOOP
          EXECUTE format('ALTER TABLE public.medalhas_garcons DROP CONSTRAINT %I', constraint_name);
        END LOOP;
      END $$
    `);

    const tenantPredicate = `NULLIF(current_setting('app.current_tenant_id', true), '') IS NOT NULL
      AND tenant_id::text = current_setting('app.current_tenant_id', true)`;
    for (const table of ['medalhas', 'medalhas_garcons']) {
      await queryRunner.query(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`);
      await queryRunner.query(`ALTER TABLE public.${table} FORCE ROW LEVEL SECURITY`);
      await queryRunner.query(`DROP POLICY IF EXISTS ${table}_tenant_scope ON public.${table}`);
      await queryRunner.query(`DROP POLICY IF EXISTS ${table}_tenant_guard ON public.${table}`);
      await queryRunner.query(`CREATE POLICY ${table}_tenant_scope ON public.${table}
        AS PERMISSIVE FOR ALL USING (${tenantPredicate}) WITH CHECK (${tenantPredicate})`);
      await queryRunner.query(`CREATE POLICY ${table}_tenant_guard ON public.${table}
        AS RESTRICTIVE FOR ALL USING (${tenantPredicate}) WITH CHECK (${tenantPredicate})`);
      await queryRunner.query(`REVOKE ALL ON TABLE public.${table} FROM PUBLIC`);
      await queryRunner.query(`REVOKE ALL ON TABLE public.${table} FROM ${quotedApplicationRole}`);
      await queryRunner.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.${table} TO ${quotedApplicationRole}`);
    }
  }

  async down(): Promise<void> {
    throw new Error('Rollback would restore an unscoped cross-tenant cascade; forward repair is required');
  }
}
