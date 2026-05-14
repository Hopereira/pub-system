import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRequestIdSeveritySourceToAuditLogs1747700000000 implements MigrationInterface {
  name = 'AddRequestIdSeveritySourceToAuditLogs1747700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "audit_logs"
      ADD COLUMN IF NOT EXISTS "request_id" VARCHAR(128) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "audit_logs"
      ADD COLUMN IF NOT EXISTS "severity" VARCHAR(32) NULL DEFAULT 'info'
    `);
    await queryRunner.query(`
      ALTER TABLE "audit_logs"
      ADD COLUMN IF NOT EXISTS "source" VARCHAR(64) NULL
    `);

    // New enum values for actions not yet in the enum
    const newValues = [
      'TENANT_CREATED',
      'PLAN_CREATED',
      'PLAN_UPDATED',
      'PLAN_DEACTIVATED',
      'PLAN_FEATURE_CHANGED',
      'SUPPORT_TICKET_STATUS_CHANGED',
      'SUPPORT_TICKET_INTERNAL_COMMENT',
      'CLIENT_ERROR_LINKED',
      'MANUAL_TIMELINE_NOTE',
    ];
    for (const value of newValues) {
      await queryRunner.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_enum
            WHERE enumlabel = '${value}'
              AND enumtypid = (SELECT oid FROM pg_type WHERE typname = 'audit_logs_action_enum')
          ) THEN
            ALTER TYPE audit_logs_action_enum ADD VALUE '${value}';
          END IF;
        END
        $$
      `);
    }

    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_al_request_id" ON "audit_logs"("request_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_al_severity" ON "audit_logs"("severity")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_al_source" ON "audit_logs"("source")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_al_tenant_id" ON "audit_logs"("tenant_id")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_al_tenant_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_al_source"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_al_severity"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_al_request_id"`);
    await queryRunner.query(`ALTER TABLE "audit_logs" DROP COLUMN IF EXISTS "source"`);
    await queryRunner.query(`ALTER TABLE "audit_logs" DROP COLUMN IF EXISTS "severity"`);
    await queryRunner.query(`ALTER TABLE "audit_logs" DROP COLUMN IF EXISTS "request_id"`);
  }
}
