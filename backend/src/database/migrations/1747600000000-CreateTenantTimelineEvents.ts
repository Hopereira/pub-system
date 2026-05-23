import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTenantTimelineEvents1747600000000 implements MigrationInterface {
  name = 'CreateTenantTimelineEvents1747600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "tenant_timeline_events" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "tenant_id" uuid NOT NULL,
        "type" character varying(64) NOT NULL,
        "severity" character varying(32) NOT NULL DEFAULT 'info',
        "title" character varying(255) NOT NULL,
        "description" text,
        "actor_type" character varying(32),
        "actor_id" uuid,
        "actor_email" character varying(255),
        "actor_name" character varying(255),
        "source" character varying(64),
        "source_id" uuid,
        "source_route" character varying(512),
        "request_id" character varying(128),
        "frontend_trace_id" character varying(128),
        "metadata" jsonb,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "pk_tenant_timeline_events" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tte_tenant_id" ON "tenant_timeline_events"("tenant_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tte_type" ON "tenant_timeline_events"("type")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tte_severity" ON "tenant_timeline_events"("severity")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tte_source" ON "tenant_timeline_events"("source")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tte_source_id" ON "tenant_timeline_events"("source_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tte_frontend_trace_id" ON "tenant_timeline_events"("frontend_trace_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_tte_created_at" ON "tenant_timeline_events"("created_at")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_tte_created_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_tte_frontend_trace_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_tte_source_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_tte_source"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_tte_severity"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_tte_type"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_tte_tenant_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "tenant_timeline_events"`);
  }
}
