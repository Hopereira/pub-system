import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTenantLifecycleNotificationOutbox1752000000000 implements MigrationInterface {
  name = 'CreateTenantLifecycleNotificationOutbox1752000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "tenant_lifecycle_notification_outbox" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "tenant_id" uuid NULL,
        "tenant_id_snapshot" uuid NOT NULL,
        "tenant_slug_snapshot" character varying(120) NULL,
        "domain" character varying(40) NOT NULL,
        "type" character varying(100) NOT NULL,
        "source_event_type" character varying(100) NULL,
        "source_event_id" uuid NULL,
        "idempotency_key_hash" character(64) NOT NULL,
        "status" character varying(32) NOT NULL DEFAULT 'PENDING_OBSERVE',
        "recipient_policy" character varying(50) NOT NULL,
        "scheduled_for" timestamp NULL,
        "occurred_at" timestamp NULL,
        "decision_snapshot" jsonb NOT NULL,
        "last_error_code" character varying(80) NULL,
        "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "chk_tlno_status" CHECK ("status" IN ('PENDING_OBSERVE')),
        CONSTRAINT "fk_tlno_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "ux_tlno_domain_type_idempotency_hash" ON "tenant_lifecycle_notification_outbox" ("domain", "type", "idempotency_key_hash")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tlno_status_created_at" ON "tenant_lifecycle_notification_outbox" ("status", "created_at")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tlno_domain_type" ON "tenant_lifecycle_notification_outbox" ("domain", "type")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tlno_tenant_id_snapshot" ON "tenant_lifecycle_notification_outbox" ("tenant_id_snapshot")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tlno_source_event" ON "tenant_lifecycle_notification_outbox" ("source_event_type", "source_event_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tlno_scheduled_for" ON "tenant_lifecycle_notification_outbox" ("scheduled_for")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "tenant_lifecycle_notification_outbox"`);
  }
}
