import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTenantSupportNotifications1748800000000 implements MigrationInterface {
  name = 'CreateTenantSupportNotifications1748800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "tenant_support_notifications" (
        "id"                UUID NOT NULL DEFAULT uuid_generate_v4(),
        "tenant_id"         UUID NOT NULL,
        "type"              VARCHAR(64) NOT NULL,
        "severity"          VARCHAR(32) NOT NULL DEFAULT 'info',
        "title"             VARCHAR(255) NOT NULL,
        "message"           TEXT,
        "support_ticket_id" UUID,
        "is_read"           BOOLEAN NOT NULL DEFAULT false,
        "read_at"           TIMESTAMP,
        "metadata"          JSONB,
        "created_at"        TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_tenant_support_notifications" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tsn_tenant_unread"  ON "tenant_support_notifications" ("tenant_id", "is_read", "created_at")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tsn_tenant_ticket"  ON "tenant_support_notifications" ("tenant_id", "support_ticket_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tsn_created_at"     ON "tenant_support_notifications" ("created_at")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_tsn_tenant_unread"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_tsn_tenant_ticket"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_tsn_created_at"`);
    await queryRunner.query(`DROP TABLE "tenant_support_notifications"`);
  }
}
