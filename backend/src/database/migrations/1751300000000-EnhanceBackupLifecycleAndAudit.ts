import { MigrationInterface, QueryRunner } from 'typeorm';

export class EnhanceBackupLifecycleAndAudit1751300000000 implements MigrationInterface {
  name = 'EnhanceBackupLifecycleAndAudit1751300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "backup_records" ADD COLUMN IF NOT EXISTS "relative_path" varchar(512)`);
    await queryRunner.query(`ALTER TABLE "backup_records" ADD COLUMN IF NOT EXISTS "origin" varchar(32) NOT NULL DEFAULT 'imported'`);
    await queryRunner.query(`ALTER TABLE "backup_records" ADD COLUMN IF NOT EXISTS "exists_physically" boolean NOT NULL DEFAULT true`);
    await queryRunner.query(`ALTER TABLE "backup_records" ADD COLUMN IF NOT EXISTS "is_protected" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "backup_records" ADD COLUMN IF NOT EXISTS "protected_reason" varchar(500)`);
    await queryRunner.query(`ALTER TABLE "backup_records" ADD COLUMN IF NOT EXISTS "status_reason" varchar(1000)`);
    await queryRunner.query(`ALTER TABLE "backup_records" ADD COLUMN IF NOT EXISTS "last_validation_at" timestamp`);
    await queryRunner.query(`ALTER TABLE "backup_records" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp`);
    await queryRunner.query(`UPDATE "backup_records" SET "relative_path" = "file_name" WHERE "relative_path" IS NULL`);

    const values = [
      'BACKUP_SCAN_COMPLETED',
      'BACKUP_DISCOVERED',
      'BACKUP_INVALID',
      'BACKUP_DELETE_REQUESTED',
      'BACKUP_DELETED',
      'BACKUP_DELETE_BLOCKED',
      'BACKUP_DELETE_FAILED',
      'BACKUP_CLEANUP_PREVIEW',
      'BACKUP_CLEANUP_EXECUTED',
    ];
    for (const value of values) {
      await queryRunner.query(
        `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = '${value}' AND enumtypid = (SELECT oid FROM pg_type WHERE typname = 'audit_logs_action_enum')) THEN ALTER TYPE "audit_logs_action_enum" ADD VALUE '${value}'; END IF; END $$;`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "backup_records" DROP COLUMN IF EXISTS "deleted_at"`);
    await queryRunner.query(`ALTER TABLE "backup_records" DROP COLUMN IF EXISTS "last_validation_at"`);
    await queryRunner.query(`ALTER TABLE "backup_records" DROP COLUMN IF EXISTS "status_reason"`);
    await queryRunner.query(`ALTER TABLE "backup_records" DROP COLUMN IF EXISTS "protected_reason"`);
    await queryRunner.query(`ALTER TABLE "backup_records" DROP COLUMN IF EXISTS "is_protected"`);
    await queryRunner.query(`ALTER TABLE "backup_records" DROP COLUMN IF EXISTS "exists_physically"`);
    await queryRunner.query(`ALTER TABLE "backup_records" DROP COLUMN IF EXISTS "origin"`);
    await queryRunner.query(`ALTER TABLE "backup_records" DROP COLUMN IF EXISTS "relative_path"`);
  }
}
