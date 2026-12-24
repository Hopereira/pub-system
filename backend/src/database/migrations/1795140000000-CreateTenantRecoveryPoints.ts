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

export class CreateTenantRecoveryPoints1795140000000 implements MigrationInterface {
  name = 'CreateTenantRecoveryPoints1795140000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const applicationRole = await resolveApplicationRole(queryRunner);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS tenant_recovery_points (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        operation_id uuid NOT NULL,
        state varchar(16) NOT NULL CHECK (state IN ('WRITING', 'READY', 'FAILED')),
        object_prefix text NOT NULL,
        manifest_sha256 char(64) NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
        metadata_sha256 char(64) CHECK (metadata_sha256 IS NULL OR metadata_sha256 ~ '^[a-f0-9]{64}$'),
        schema_version varchar(128) NOT NULL,
        registry_version varchar(32) NOT NULL,
        application_version varchar(128),
        migration_version varchar(128),
        object_count integer NOT NULL DEFAULT 0 CHECK (object_count >= 0),
        size_bytes bigint NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
        error_code varchar(96),
        created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        completed_at timestamptz,
        UNIQUE (tenant_id, operation_id)
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_tenant_recovery_points_ready
      ON tenant_recovery_points (tenant_id, created_at DESC) WHERE state = 'READY'`);
    await queryRunner.query('ALTER TABLE tenant_recovery_points ENABLE ROW LEVEL SECURITY');
    await queryRunner.query('ALTER TABLE tenant_recovery_points FORCE ROW LEVEL SECURITY');
    await queryRunner.query('DROP POLICY IF EXISTS tenant_recovery_points_tenant_isolation ON tenant_recovery_points');
    await queryRunner.query(`CREATE POLICY tenant_recovery_points_tenant_isolation
      ON tenant_recovery_points
      USING (tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), ''))
      WITH CHECK (tenant_id::text = NULLIF(current_setting('app.current_tenant_id', true), ''))`);
    await queryRunner.query(`GRANT USAGE ON SCHEMA public TO ${applicationRole}`);
    await queryRunner.query('REVOKE ALL ON TABLE tenant_recovery_points FROM PUBLIC');
    await queryRunner.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE tenant_recovery_points TO ${applicationRole}`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS tenant_recovery_points');
  }
}
