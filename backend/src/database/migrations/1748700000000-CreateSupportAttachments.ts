import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSupportAttachments1748700000000 implements MigrationInterface {
  name = 'CreateSupportAttachments1748700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "support_attachments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "tenant_id" uuid NOT NULL,
        "ticket_id" uuid NOT NULL,
        "comment_id" uuid,
        "uploaded_by_user_id" uuid,
        "uploaded_by_role" varchar(32),
        "original_file_name" varchar(512) NOT NULL,
        "stored_file_name" varchar(512) NOT NULL,
        "storage_key" varchar(1024) NOT NULL,
        "mime_type" varchar(128) NOT NULL,
        "size_bytes" integer NOT NULL,
        "checksum_sha256" varchar(64),
        "status" varchar(32) NOT NULL DEFAULT 'active',
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        CONSTRAINT "pk_support_attachments" PRIMARY KEY ("id"),
        CONSTRAINT "fk_support_attachments_ticket"
          FOREIGN KEY ("ticket_id") REFERENCES "support_tickets"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_support_attachments_tenant_ticket"
        ON "support_attachments" ("tenant_id", "ticket_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_support_attachments_tenant_comment"
        ON "support_attachments" ("tenant_id", "comment_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_support_attachments_created_at"
        ON "support_attachments" ("created_at")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_support_attachments_created_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_support_attachments_tenant_comment"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_support_attachments_tenant_ticket"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "support_attachments"`);
  }
}
