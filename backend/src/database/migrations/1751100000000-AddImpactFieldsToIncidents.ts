import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddImpactFieldsToIncidents1751100000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    // Impact classification
    await queryRunner.query(`ALTER TABLE "incidents" ADD COLUMN IF NOT EXISTS "impact_scope" varchar(50) NULL`);
    await queryRunner.query(`ALTER TABLE "incidents" ADD COLUMN IF NOT EXISTS "affected_routes" jsonb NULL`);
    await queryRunner.query(`ALTER TABLE "incidents" ADD COLUMN IF NOT EXISTS "affected_services" jsonb NULL`);

    // Deploy context at incident creation
    await queryRunner.query(`ALTER TABLE "incidents" ADD COLUMN IF NOT EXISTS "first_seen_release" varchar(128) NULL`);
    await queryRunner.query(`ALTER TABLE "incidents" ADD COLUMN IF NOT EXISTS "active_color" varchar(32) NULL`);
    await queryRunner.query(`ALTER TABLE "incidents" ADD COLUMN IF NOT EXISTS "active_commit" varchar(64) NULL`);

    // Acknowledge
    await queryRunner.query(`ALTER TABLE "incidents" ADD COLUMN IF NOT EXISTS "acknowledged_at" timestamptz NULL`);
    await queryRunner.query(`ALTER TABLE "incidents" ADD COLUMN IF NOT EXISTS "acknowledged_by" varchar(255) NULL`);

    // New audit actions
    await queryRunner.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = 'INCIDENT_ACKNOWLEDGED' AND enumtypid = (SELECT oid FROM pg_type WHERE typname = 'audit_logs_action_enum')) THEN ALTER TYPE "audit_logs_action_enum" ADD VALUE 'INCIDENT_ACKNOWLEDGED'; END IF; END $$`);
    await queryRunner.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = 'CLIENT_ERROR_CONVERTED_TO_INCIDENT' AND enumtypid = (SELECT oid FROM pg_type WHERE typname = 'audit_logs_action_enum')) THEN ALTER TYPE "audit_logs_action_enum" ADD VALUE 'CLIENT_ERROR_CONVERTED_TO_INCIDENT'; END IF; END $$`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "incidents" DROP COLUMN IF EXISTS "acknowledged_by"`);
    await queryRunner.query(`ALTER TABLE "incidents" DROP COLUMN IF EXISTS "acknowledged_at"`);
    await queryRunner.query(`ALTER TABLE "incidents" DROP COLUMN IF EXISTS "active_commit"`);
    await queryRunner.query(`ALTER TABLE "incidents" DROP COLUMN IF EXISTS "active_color"`);
    await queryRunner.query(`ALTER TABLE "incidents" DROP COLUMN IF EXISTS "first_seen_release"`);
    await queryRunner.query(`ALTER TABLE "incidents" DROP COLUMN IF EXISTS "affected_services"`);
    await queryRunner.query(`ALTER TABLE "incidents" DROP COLUMN IF EXISTS "affected_routes"`);
    await queryRunner.query(`ALTER TABLE "incidents" DROP COLUMN IF EXISTS "impact_scope"`);
  }
}
