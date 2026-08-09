import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateBackupRestoreEvidences1752400000000 implements MigrationInterface {
  name = 'CreateBackupRestoreEvidences1752400000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "backup_restore_evidences" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "backup_record_id" uuid,
        "restore_run_id" uuid NOT NULL,
        "expected_artifact_checksum_sha256" varchar(64),
        "pre_restore_artifact_checksum_sha256" varchar(64),
        "consumed_artifact_checksum_sha256" varchar(64),
        "artifact_size_bytes" bigint,
        "artifact_mtime" TIMESTAMP,
        "pre_restore_artifact_verified_at" TIMESTAMP,
        "consumed_artifact_verified_at" TIMESTAMP,
        "restore_started_at" TIMESTAMP,
        "restore_finished_at" TIMESTAMP,
        "verification_status" varchar(64) NOT NULL DEFAULT 'unknown',
        "restore_status" varchar(64) NOT NULL DEFAULT 'running',
        "byte_identity_status" varchar(64) NOT NULL DEFAULT 'unknown',
        "safe_error_code" varchar(128),
        "metadata" jsonb,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "pk_backup_restore_evidences" PRIMARY KEY ("id"),
        CONSTRAINT "uq_backup_restore_evidences_restore_run_id" UNIQUE ("restore_run_id"),
        CONSTRAINT "fk_bre_backup_record"
          FOREIGN KEY ("backup_record_id")
          REFERENCES "backup_records"("id")
          ON DELETE SET NULL,
        CONSTRAINT "chk_bre_expected_sha256"
          CHECK ("expected_artifact_checksum_sha256" IS NULL OR "expected_artifact_checksum_sha256" ~ '^[0-9a-f]{64}$'),
        CONSTRAINT "chk_bre_pre_restore_sha256"
          CHECK ("pre_restore_artifact_checksum_sha256" IS NULL OR "pre_restore_artifact_checksum_sha256" ~ '^[0-9a-f]{64}$'),
        CONSTRAINT "chk_bre_consumed_sha256"
          CHECK ("consumed_artifact_checksum_sha256" IS NULL OR "consumed_artifact_checksum_sha256" ~ '^[0-9a-f]{64}$')
      )
    `);

    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_bre_backup_record_id" ON "backup_restore_evidences" ("backup_record_id")`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "idx_bre_restore_run_id" ON "backup_restore_evidences" ("restore_run_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_bre_backup_created_at" ON "backup_restore_evidences" ("backup_record_id", "created_at" DESC)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_bre_backup_identity_restore" ON "backup_restore_evidences" ("backup_record_id", "byte_identity_status", "restore_status")`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "backup_restore_evidences"`);
  }
}
