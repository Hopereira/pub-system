import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSupportTables1747400000000 implements MigrationInterface {
  name = 'CreateSupportTables1747400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "support_tickets" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "tenant_id" uuid,
        "created_by_funcionario_id" uuid,
        "created_by_email" character varying(255),
        "created_by_name" character varying(255),
        "category" character varying(64) NOT NULL,
        "priority" character varying(32) NOT NULL DEFAULT 'medium',
        "status" character varying(32) NOT NULL DEFAULT 'open',
        "title" character varying(120) NOT NULL,
        "description" text,
        "source" character varying(32) NOT NULL DEFAULT 'tenant',
        "route" character varying(255),
        "url" text,
        "user_agent" text,
        "browser" character varying(128),
        "os" character varying(128),
        "request_id" character varying(128),
        "frontend_trace_id" character varying(128),
        "plan_code" character varying(32),
        "metadata" jsonb,
        "assigned_to_super_admin_id" uuid,
        "resolved_at" TIMESTAMP,
        "closed_at" TIMESTAMP,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "pk_support_tickets" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "support_ticket_comments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "ticket_id" uuid NOT NULL,
        "author_type" character varying(32) NOT NULL,
        "author_id" uuid,
        "author_email" character varying(255),
        "author_name" character varying(255),
        "message" text NOT NULL,
        "internal" boolean NOT NULL DEFAULT false,
        "metadata" jsonb,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "pk_support_ticket_comments" PRIMARY KEY ("id"),
        CONSTRAINT "fk_stc_ticket" FOREIGN KEY ("ticket_id")
          REFERENCES "support_tickets"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "support_ticket_events" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "ticket_id" uuid NOT NULL,
        "type" character varying(64) NOT NULL,
        "actor_type" character varying(32),
        "actor_id" uuid,
        "actor_email" character varying(255),
        "old_value" jsonb,
        "new_value" jsonb,
        "message" text,
        "metadata" jsonb,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "pk_support_ticket_events" PRIMARY KEY ("id"),
        CONSTRAINT "fk_ste_ticket" FOREIGN KEY ("ticket_id")
          REFERENCES "support_tickets"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_support_tickets_tenant_id" ON "support_tickets"("tenant_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_support_tickets_status" ON "support_tickets"("status")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_support_tickets_priority" ON "support_tickets"("priority")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_support_tickets_category" ON "support_tickets"("category")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_support_tickets_created_at" ON "support_tickets"("created_at")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_support_ticket_comments_ticket_id" ON "support_ticket_comments"("ticket_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_support_ticket_events_ticket_id" ON "support_ticket_events"("ticket_id")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_support_ticket_events_ticket_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_support_ticket_comments_ticket_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_support_tickets_created_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_support_tickets_category"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_support_tickets_priority"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_support_tickets_status"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_support_tickets_tenant_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "support_ticket_events"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "support_ticket_comments"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "support_tickets"`);
  }
}
