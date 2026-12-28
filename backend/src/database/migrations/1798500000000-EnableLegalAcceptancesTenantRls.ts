import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Applies a tenant-only RLS boundary to legal acceptance audit rows.
 * This table has no public, SUPER_ADMIN, or background-job query contract.
 * The tenant is resolved by the registration/authenticated request before the
 * service opens its withTenantRlsTransaction unit of work.
 */
export class EnableLegalAcceptancesTenantRls1798500000000 implements MigrationInterface {
  name = 'EnableLegalAcceptancesTenantRls1798500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const tableExists = await queryRunner.hasTable('legal_acceptances');
    if (!tableExists) {
      throw new Error('Cannot enable tenant RLS: legal_acceptances table is missing.');
    }

    const tenantColumnExists = await queryRunner.hasColumn('legal_acceptances', 'tenant_id');
    if (!tenantColumnExists) {
      throw new Error('Cannot enable tenant RLS: legal_acceptances.tenant_id is missing.');
    }

    await queryRunner.query('ALTER TABLE "legal_acceptances" ENABLE ROW LEVEL SECURITY');
    await queryRunner.query('ALTER TABLE "legal_acceptances" FORCE ROW LEVEL SECURITY');
    await queryRunner.query(
      'DROP POLICY IF EXISTS "legal_acceptances_tenant_isolation" ON "legal_acceptances"',
    );
    await queryRunner.query(`
      CREATE POLICY "legal_acceptances_tenant_isolation" ON "legal_acceptances"
        FOR ALL
        USING (
          tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), '')
        )
        WITH CHECK (
          tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), '')
        )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (!await queryRunner.hasTable('legal_acceptances')) return;

    await queryRunner.query(
      'DROP POLICY IF EXISTS "legal_acceptances_tenant_isolation" ON "legal_acceptances"',
    );
    await queryRunner.query('ALTER TABLE "legal_acceptances" NO FORCE ROW LEVEL SECURITY');
    await queryRunner.query('ALTER TABLE "legal_acceptances" DISABLE ROW LEVEL SECURITY');
  }
}
