import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Enforces transaction-scoped tenant isolation on medalha award rows.
 * Authenticated reads and scheduler grants both use the tenant transaction
 * unit of work before accessing this table.
 */
export class EnableMedalhaGarconsTenantRls1798500000001 implements MigrationInterface {
  name = 'EnableMedalhaGarconsTenantRls1798500000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!await queryRunner.hasTable('medalhas_garcons')) {
      throw new Error('Cannot enable tenant RLS: medalhas_garcons table is missing.');
    }
    if (!await queryRunner.hasColumn('medalhas_garcons', 'tenant_id')) {
      throw new Error('Cannot enable tenant RLS: medalhas_garcons.tenant_id is missing.');
    }
    const [tenantlessRows] = await queryRunner.query(`
      SELECT EXISTS (
        SELECT 1 FROM "medalhas_garcons" WHERE "tenant_id" IS NULL
      ) AS "hasTenantlessRows"
    `);
    if (tenantlessRows?.hasTenantlessRows) {
      throw new Error('Cannot enable tenant RLS: medalhas_garcons contains rows without a tenant.');
    }

    await queryRunner.query('ALTER TABLE "medalhas_garcons" ENABLE ROW LEVEL SECURITY');
    await queryRunner.query('ALTER TABLE "medalhas_garcons" FORCE ROW LEVEL SECURITY');
    await queryRunner.query(
      'DROP POLICY IF EXISTS "tenant_isolation_policy" ON "medalhas_garcons"',
    );
    await queryRunner.query(
      'DROP POLICY IF EXISTS "medalhas_garcons_tenant_isolation" ON "medalhas_garcons"',
    );
    await queryRunner.query(`
      CREATE POLICY "medalhas_garcons_tenant_isolation" ON "medalhas_garcons"
        FOR ALL
        USING (
          tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), '')
        )
        WITH CHECK (
          tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), '')
        )
    `);
  }

  public down(_queryRunner: QueryRunner): Promise<void> {
    return Promise.reject(
      new Error(
        'EnableMedalhaGarconsTenantRls1798500000001 is irreversible: disabling this policy would remove tenant isolation.',
      ),
    );
  }
}

