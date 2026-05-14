import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSlaFieldsToSupportTickets1748300000000 implements MigrationInterface {
  name = 'AddSlaFieldsToSupportTickets1748300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // SLA fields on support_tickets
    await queryRunner.query(`
      ALTER TABLE "support_tickets"
        ADD COLUMN IF NOT EXISTS "sla_policy" varchar(120) NULL,
        ADD COLUMN IF NOT EXISTS "sla_tier" varchar(32) NULL,
        ADD COLUMN IF NOT EXISTS "first_response_due_at" timestamp NULL,
        ADD COLUMN IF NOT EXISTS "resolution_due_at" timestamp NULL,
        ADD COLUMN IF NOT EXISTS "first_responded_at" timestamp NULL,
        ADD COLUMN IF NOT EXISTS "sla_status" varchar(48) NOT NULL DEFAULT 'not_started',
        ADD COLUMN IF NOT EXISTS "sla_breached_at" timestamp NULL,
        ADD COLUMN IF NOT EXISTS "sla_warning_sent_at" timestamp NULL,
        ADD COLUMN IF NOT EXISTS "sla_breach_sent_at" timestamp NULL,
        ADD COLUMN IF NOT EXISTS "last_customer_reply_at" timestamp NULL,
        ADD COLUMN IF NOT EXISTS "last_staff_reply_at" timestamp NULL
    `);

    // Indexes for SLA monitoring queries
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_support_tickets_sla_status"
        ON "support_tickets" ("sla_status")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_support_tickets_first_response_due_at"
        ON "support_tickets" ("first_response_due_at")
        WHERE "first_response_due_at" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_support_tickets_resolution_due_at"
        ON "support_tickets" ("resolution_due_at")
        WHERE "resolution_due_at" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_support_tickets_sla_breached_at"
        ON "support_tickets" ("sla_breached_at")
        WHERE "sla_breached_at" IS NOT NULL
    `);

    // super_admin_notifications table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "super_admin_notifications" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "type" varchar(64) NOT NULL,
        "severity" varchar(32) NOT NULL DEFAULT 'info',
        "title" varchar(255) NOT NULL,
        "message" text NULL,
        "source" varchar(64) NULL,
        "source_id" uuid NULL,
        "tenant_id" uuid NULL,
        "read_at" timestamp NULL,
        "created_at" timestamp NOT NULL DEFAULT now(),
        CONSTRAINT "pk_super_admin_notifications" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_san_type" ON "super_admin_notifications" ("type")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_san_severity" ON "super_admin_notifications" ("severity")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_san_tenant_id" ON "super_admin_notifications" ("tenant_id")
        WHERE "tenant_id" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_san_read_at" ON "super_admin_notifications" ("read_at")
        WHERE "read_at" IS NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_san_created_at" ON "super_admin_notifications" ("created_at" DESC)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "super_admin_notifications"`);

    await queryRunner.query(`DROP INDEX IF EXISTS "idx_support_tickets_sla_status"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_support_tickets_first_response_due_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_support_tickets_resolution_due_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_support_tickets_sla_breached_at"`);

    await queryRunner.query(`
      ALTER TABLE "support_tickets"
        DROP COLUMN IF EXISTS "sla_policy",
        DROP COLUMN IF EXISTS "sla_tier",
        DROP COLUMN IF EXISTS "first_response_due_at",
        DROP COLUMN IF EXISTS "resolution_due_at",
        DROP COLUMN IF EXISTS "first_responded_at",
        DROP COLUMN IF EXISTS "sla_status",
        DROP COLUMN IF EXISTS "sla_breached_at",
        DROP COLUMN IF EXISTS "sla_warning_sent_at",
        DROP COLUMN IF EXISTS "sla_breach_sent_at",
        DROP COLUMN IF EXISTS "last_customer_reply_at",
        DROP COLUMN IF EXISTS "last_staff_reply_at"
    `);
  }
}
