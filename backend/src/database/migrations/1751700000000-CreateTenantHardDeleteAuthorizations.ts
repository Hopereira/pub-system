import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTenantHardDeleteAuthorizations1751700000000 implements MigrationInterface {
  name = 'CreateTenantHardDeleteAuthorizations1751700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);

    const auditActions = [
      'TENANT_HARD_DELETE_AUTHORIZATION_CREATED',
      'TENANT_HARD_DELETE_AUTHORIZATION_DENIED',
      'TENANT_HARD_DELETE_AUTHORIZATION_REVOKED',
    ];

    for (const action of auditActions) {
      await queryRunner.query(`
        DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'audit_logs_action_enum')
             AND NOT EXISTS (
              SELECT 1 FROM pg_enum
              WHERE enumlabel = '${action}'
                AND enumtypid = (SELECT oid FROM pg_type WHERE typname = 'audit_logs_action_enum')
            )
          THEN
            ALTER TYPE "audit_logs_action_enum" ADD VALUE '${action}';
          END IF;
        END $$;
      `);
    }

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "tenant_hard_delete_authorizations" (
        "id"                       UUID         NOT NULL DEFAULT uuid_generate_v4(),
        "tenant_id"                UUID         NOT NULL,
        "tenant_slug_snapshot"     VARCHAR(100) NOT NULL,
        "tenant_name_snapshot"     VARCHAR(255) NOT NULL,
        "requested_by_user_id"     UUID,
        "requested_by_email"       VARCHAR(255),
        "reason"                   TEXT         NOT NULL,
        "deletion_report_snapshot" JSONB        NOT NULL,
        "storage_report_snapshot"  JSONB,
        "backup_status_snapshot"   JSONB,
        "expires_at"               TIMESTAMPTZ  NOT NULL,
        "used_at"                  TIMESTAMPTZ,
        "used_by_user_id"          UUID,
        "revoked_at"               TIMESTAMPTZ,
        "revoked_by_user_id"       UUID,
        "revoke_reason"            TEXT,
        "created_at"               TIMESTAMPTZ  NOT NULL DEFAULT now(),
        "updated_at"               TIMESTAMPTZ  NOT NULL DEFAULT now(),
        CONSTRAINT "pk_tenant_hard_delete_authorizations" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_thda_tenant_id"
      ON "tenant_hard_delete_authorizations" ("tenant_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_thda_expires_at"
      ON "tenant_hard_delete_authorizations" ("expires_at")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_thda_requested_by_created_at"
      ON "tenant_hard_delete_authorizations" ("requested_by_user_id", "created_at")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_thda_active_by_tenant"
      ON "tenant_hard_delete_authorizations" ("tenant_id")
      WHERE "used_at" IS NULL AND "revoked_at" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_thda_active_by_tenant"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_thda_requested_by_created_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_thda_expires_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_thda_tenant_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "tenant_hard_delete_authorizations"`);
    // PostgreSQL does not support dropping enum values safely; audit actions remain intentionally.
  }
}
