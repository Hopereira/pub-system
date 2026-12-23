import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Restricts authenticated cookie preference rows to their owning tenant.
 * Anonymous preferences remain client-side and have no database identity.
 */
export class EnableCookiePreferencesTenantRls1797379300000 implements MigrationInterface {
  name = 'EnableCookiePreferencesTenantRls1797379300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "cookie_preferences" ENABLE ROW LEVEL SECURITY');
    await queryRunner.query('DROP POLICY IF EXISTS "cookie_preferences_tenant_isolation" ON "cookie_preferences"');
    await queryRunner.query(`
      CREATE POLICY "cookie_preferences_tenant_isolation" ON "cookie_preferences"
        FOR ALL
        USING (
          tenant_id IS NOT NULL
          AND tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), '')
        )
        WITH CHECK (
          tenant_id IS NOT NULL
          AND tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), '')
        )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP POLICY IF EXISTS "cookie_preferences_tenant_isolation" ON "cookie_preferences"');
    await queryRunner.query('ALTER TABLE "cookie_preferences" DISABLE ROW LEVEL SECURITY');
  }
}
