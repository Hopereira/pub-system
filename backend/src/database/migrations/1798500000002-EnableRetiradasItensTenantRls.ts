import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Applies a strict transaction-tenant boundary to the physical
 * `retiradas_itens` table. The singular `retirada_itens` name in the legacy
 * RLS migration does not match the entity-mapped table.
 */
export class EnableRetiradasItensTenantRls1798500000002 implements MigrationInterface {
  name = 'EnableRetiradasItensTenantRls1798500000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!await queryRunner.hasTable('retiradas_itens')) {
      throw new Error('Cannot enable tenant RLS: retiradas_itens table is missing.');
    }
    if (!await queryRunner.hasColumn('retiradas_itens', 'tenant_id')) {
      throw new Error('Cannot enable tenant RLS: retiradas_itens.tenant_id is missing.');
    }

    const [tenantlessRows] = await queryRunner.query(`
      SELECT EXISTS (
        SELECT 1 FROM "retiradas_itens" WHERE "tenant_id" IS NULL
      ) AS "hasTenantlessRows"
    `);
    if (tenantlessRows?.hasTenantlessRows) {
      throw new Error('Cannot enable tenant RLS: retiradas_itens contains rows without a tenant.');
    }

    await queryRunner.query('ALTER TABLE "retiradas_itens" ENABLE ROW LEVEL SECURITY');
    await queryRunner.query('ALTER TABLE "retiradas_itens" FORCE ROW LEVEL SECURITY');
    await queryRunner.query(
      'DROP POLICY IF EXISTS "tenant_isolation_policy" ON "retiradas_itens"',
    );
    await queryRunner.query(
      'DROP POLICY IF EXISTS "retiradas_itens_tenant_isolation" ON "retiradas_itens"',
    );
    await queryRunner.query(`
      CREATE POLICY "retiradas_itens_tenant_isolation" ON "retiradas_itens"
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
        'EnableRetiradasItensTenantRls1798500000002 is irreversible: disabling this policy would remove tenant isolation.',
      ),
    );
  }
}
