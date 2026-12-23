import { MigrationInterface, QueryRunner } from 'typeorm';

async function resolveApplicationRole(queryRunner: QueryRunner): Promise<string> {
  const applicationRole = process.env.TENANT_RECOVERY_APP_ROLE?.trim();
  if (!applicationRole) {
    throw new Error('TENANT_RECOVERY_APP_ROLE must explicitly name the application database role.');
  }

  const roleRows = await queryRunner.query(
    'SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1',
    [applicationRole],
  ) as Array<{ rolsuper: boolean; rolbypassrls: boolean }>;
  if (roleRows.length !== 1 || roleRows[0].rolsuper || roleRows[0].rolbypassrls) {
    throw new Error('TENANT_RECOVERY_APP_ROLE must exist and must not have SUPERUSER or BYPASSRLS.');
  }
  return `"${applicationRole.replace(/"/g, '""')}"`;
}

export class CreateTenantRecoveryMaintenance1795130000000 implements MigrationInterface {
  name = 'CreateTenantRecoveryMaintenance1795130000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const applicationRole = await resolveApplicationRole(queryRunner);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS tenant_recovery_maintenance (
        tenant_id uuid PRIMARY KEY,
        operation_id uuid NOT NULL,
        fencing_token bigint NOT NULL CHECK (fencing_token > 0),
        state varchar(16) NOT NULL CHECK (state IN ('MAINTENANCE', 'OPEN')),
        created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_tenant_recovery_maintenance_state
      ON tenant_recovery_maintenance (state, updated_at)`);
    await queryRunner.query('ALTER TABLE tenant_recovery_maintenance ENABLE ROW LEVEL SECURITY');
    await queryRunner.query('ALTER TABLE tenant_recovery_maintenance FORCE ROW LEVEL SECURITY');
    await queryRunner.query('DROP POLICY IF EXISTS tenant_recovery_maintenance_tenant_isolation ON tenant_recovery_maintenance');
    await queryRunner.query(`CREATE POLICY tenant_recovery_maintenance_tenant_isolation
      ON tenant_recovery_maintenance
      USING (tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
      WITH CHECK (tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), ''))`);
    await queryRunner.query(`GRANT USAGE ON SCHEMA public TO ${applicationRole}`);
    await queryRunner.query('REVOKE ALL ON TABLE tenant_recovery_maintenance FROM PUBLIC');
    await queryRunner.query(`GRANT SELECT, INSERT, UPDATE ON TABLE tenant_recovery_maintenance TO ${applicationRole}`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS tenant_recovery_maintenance');
  }
}
