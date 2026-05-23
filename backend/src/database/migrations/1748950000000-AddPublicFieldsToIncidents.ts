import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPublicFieldsToIncidents1748950000000 implements MigrationInterface {
  name = 'AddPublicFieldsToIncidents1748950000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "incidents"
        ADD COLUMN IF NOT EXISTS "is_public"            BOOLEAN     NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS "public_title"         VARCHAR(255),
        ADD COLUMN IF NOT EXISTS "public_message"       TEXT,
        ADD COLUMN IF NOT EXISTS "public_status"        VARCHAR(30),
        ADD COLUMN IF NOT EXISTS "public_started_at"    TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS "public_resolved_at"   TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS "published_at"         TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS "published_by_email"   VARCHAR(255)
    `);

    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_incidents_is_public" ON "incidents" ("is_public")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_incidents_is_public_status" ON "incidents" ("is_public", "status")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_incidents_is_public_status"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_incidents_is_public"`);

    await queryRunner.query(`
      ALTER TABLE "incidents"
        DROP COLUMN IF EXISTS "is_public",
        DROP COLUMN IF EXISTS "public_title",
        DROP COLUMN IF EXISTS "public_message",
        DROP COLUMN IF EXISTS "public_status",
        DROP COLUMN IF EXISTS "public_started_at",
        DROP COLUMN IF EXISTS "public_resolved_at",
        DROP COLUMN IF EXISTS "published_at",
        DROP COLUMN IF EXISTS "published_by_email"
    `);
  }
}
