import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTenantLifecycleNotificationRecipients1752100000000 implements MigrationInterface {
  name = 'CreateTenantLifecycleNotificationRecipients1752100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "tenant_lifecycle_notification_recipients" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "tenant_id" uuid NOT NULL,
        "role" character varying(40) NOT NULL,
        "funcionario_id" uuid NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "chk_tlnr_role" CHECK ("role" IN ('PRIMARY_OWNER', 'BILLING_CONTACT', 'SECURITY_CONTACT')),
        CONSTRAINT "fk_tlnr_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_tlnr_funcionario" FOREIGN KEY ("funcionario_id") REFERENCES "funcionarios"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tlnr_tenant_role_active" ON "tenant_lifecycle_notification_recipients" ("tenant_id", "role", "is_active")`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "ux_tlnr_active_primary_owner" ON "tenant_lifecycle_notification_recipients" ("tenant_id") WHERE "role" = 'PRIMARY_OWNER' AND "is_active" = true`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "tenant_lifecycle_notification_recipients"`);
  }
}
