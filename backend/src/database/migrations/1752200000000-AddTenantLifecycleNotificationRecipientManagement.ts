import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTenantLifecycleNotificationRecipientManagement1752200000000 implements MigrationInterface {
  name = 'AddTenantLifecycleNotificationRecipientManagement1752200000000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE tenant_lifecycle_notification_recipients ADD COLUMN IF NOT EXISTS assigned_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP`);
    await queryRunner.query(`ALTER TABLE tenant_lifecycle_notification_recipients ADD COLUMN IF NOT EXISTS assigned_by uuid NULL`);
    await queryRunner.query(`ALTER TABLE tenant_lifecycle_notification_recipients ADD COLUMN IF NOT EXISTS revoked_at timestamp NULL`);
    await queryRunner.query(`ALTER TABLE tenant_lifecycle_notification_recipients ADD COLUMN IF NOT EXISTS revoked_by uuid NULL`);
    await queryRunner.query(`ALTER TABLE tenant_lifecycle_notification_recipients DROP CONSTRAINT IF EXISTS chk_tlnr_active_revocation`);
    await queryRunner.query(`ALTER TABLE tenant_lifecycle_notification_recipients ADD CONSTRAINT chk_tlnr_active_revocation CHECK ((is_active = true AND revoked_at IS NULL) OR (is_active = false AND revoked_at IS NOT NULL)) NOT VALID`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS ux_tlnr_assignment_history ON tenant_lifecycle_notification_recipients (tenant_id, role, funcionario_id)`);
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS tenant_lifecycle_notification_recipient_operations (
      id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), actor_id uuid NOT NULL, tenant_id uuid NOT NULL,
      operation varchar(40) NOT NULL, idempotency_key_hash char(64) NOT NULL, request_fingerprint char(64) NOT NULL,
      status varchar(24) NOT NULL DEFAULT 'COMPLETED', result_snapshot jsonb NULL,
      created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_tlnro_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
    )`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS ux_tlnro_actor_operation_key ON tenant_lifecycle_notification_recipient_operations (actor_id, operation, idempotency_key_hash)`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS ux_tte_recipient_operation ON tenant_timeline_events (source, source_id) WHERE source = 'TENANT_RECIPIENT_MANAGEMENT'`);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS ux_tte_recipient_operation`);
    await queryRunner.query(`DROP TABLE IF EXISTS tenant_lifecycle_notification_recipient_operations`);
    await queryRunner.query(`DROP INDEX IF EXISTS ux_tlnr_assignment_history`);
    await queryRunner.query(`ALTER TABLE tenant_lifecycle_notification_recipients DROP COLUMN IF EXISTS revoked_by`);
    await queryRunner.query(`ALTER TABLE tenant_lifecycle_notification_recipients DROP COLUMN IF EXISTS revoked_at`);
    await queryRunner.query(`ALTER TABLE tenant_lifecycle_notification_recipients DROP COLUMN IF EXISTS assigned_by`);
    await queryRunner.query(`ALTER TABLE tenant_lifecycle_notification_recipients DROP COLUMN IF EXISTS assigned_at`);
  }
}
