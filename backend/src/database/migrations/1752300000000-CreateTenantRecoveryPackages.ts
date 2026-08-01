import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTenantRecoveryPackages1752300000000 implements MigrationInterface {
  name = 'CreateTenantRecoveryPackages1752300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS tenant_recovery_packages (
      id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      source_tenant_id uuid NOT NULL,
      tenant_relation_id uuid NULL,
      tenant_snapshot jsonb NULL,
      status varchar(32) NOT NULL DEFAULT 'PENDING',
      trigger varchar(48) NOT NULL,
      format_version varchar(16) NOT NULL DEFAULT '1',
      schema_version varchar(128) NULL, application_version varchar(128) NULL, migration_version varchar(128) NULL,
      database_status varchar(32) NOT NULL DEFAULT 'NOT_STARTED',
      package_artifact_storage_status varchar(32) NOT NULL DEFAULT 'NOT_STARTED',
      tenant_business_files_status varchar(32) NOT NULL DEFAULT 'NOT_APPLICABLE',
      verification_status varchar(32) NOT NULL DEFAULT 'NOT_STARTED',
      restore_test_status varchar(32) NOT NULL DEFAULT 'NOT_APPLICABLE',
      manifest_object_key text NULL, package_object_prefix text NULL, checksum_sha256 char(64) NULL,
      database_row_count bigint NOT NULL DEFAULT 0, storage_object_count bigint NOT NULL DEFAULT 0, size_bytes bigint NOT NULL DEFAULT 0,
      idempotency_key_hash char(64) NULL,
      started_at timestamptz NULL, completed_at timestamptz NULL, verified_at timestamptz NULL, restore_tested_at timestamptz NULL, expires_at timestamptz NULL,
      created_by_id uuid NULL, error_code varchar(96) NULL, sanitized_error varchar(1000) NULL,
      created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_trp_tenant_relation FOREIGN KEY (tenant_relation_id) REFERENCES tenants(id) ON DELETE SET NULL
    )`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_trp_source_tenant_created_at ON tenant_recovery_packages (source_tenant_id, created_at DESC)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_trp_source_tenant_idempotency ON tenant_recovery_packages (source_tenant_id, idempotency_key_hash) WHERE idempotency_key_hash IS NOT NULL`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS ux_trp_one_active_per_tenant ON tenant_recovery_packages (source_tenant_id) WHERE status IN ('PENDING', 'RUNNING', 'VERIFYING')`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS tenant_recovery_packages`);
  }
}
