import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateClientErrorReports1747500000000 implements MigrationInterface {
  name = 'CreateClientErrorReports1747500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "client_error_reports" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "tenant_id" uuid,
        "funcionario_id" uuid,
        "funcionario_email" character varying(255),
        "funcionario_nome" character varying(255),
        "role" character varying(64),
        "support_ticket_id" uuid,
        "route" character varying(512),
        "url" text,
        "message" text NOT NULL,
        "stack" text,
        "component" character varying(255),
        "severity" character varying(32) NOT NULL DEFAULT 'error',
        "error_type" character varying(128),
        "source" character varying(64),
        "frontend_trace_id" character varying(128),
        "request_id" character varying(128),
        "api_status_code" integer,
        "api_url" text,
        "api_method" character varying(16),
        "user_agent" text,
        "browser" character varying(128),
        "os" character varying(128),
        "metadata" jsonb,
        "occurrence_count" integer NOT NULL DEFAULT 1,
        "first_seen_at" TIMESTAMP NOT NULL,
        "last_seen_at" TIMESTAMP NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "pk_client_error_reports" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_cer_tenant_id" ON "client_error_reports"("tenant_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_cer_support_ticket_id" ON "client_error_reports"("support_ticket_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_cer_frontend_trace_id" ON "client_error_reports"("frontend_trace_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_cer_severity" ON "client_error_reports"("severity")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_cer_route" ON "client_error_reports"("route")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_cer_created_at" ON "client_error_reports"("created_at")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_cer_last_seen_at" ON "client_error_reports"("last_seen_at")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_cer_last_seen_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_cer_created_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_cer_route"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_cer_severity"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_cer_frontend_trace_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_cer_support_ticket_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_cer_tenant_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "client_error_reports"`);
  }
}
