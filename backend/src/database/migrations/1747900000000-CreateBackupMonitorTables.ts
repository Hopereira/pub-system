import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateBackupMonitorTables1747900000000 implements MigrationInterface {
  name = 'CreateBackupMonitorTables1747900000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // ── backup_records ────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "backup_records" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "file_name" varchar(512) NOT NULL,
        "file_path" text,
        "file_size_bytes" bigint,
        "extension" varchar(32),
        "backup_type" varchar(64) NOT NULL DEFAULT 'database',
        "status" varchar(64) NOT NULL DEFAULT 'unknown',
        "detected_at" TIMESTAMP NOT NULL DEFAULT now(),
        "last_modified_at" TIMESTAMP,
        "age_hours" numeric(10,2),
        "checksum_sha256" varchar(64),
        "is_empty" boolean NOT NULL DEFAULT false,
        "is_recent" boolean NOT NULL DEFAULT false,
        "is_readable" boolean NOT NULL DEFAULT false,
        "integrity_status" varchar(64) NOT NULL DEFAULT 'unknown',
        "restore_test_status" varchar(64) NOT NULL DEFAULT 'not_configured',
        "last_restore_test_at" TIMESTAMP,
        "metadata" jsonb,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "pk_backup_records" PRIMARY KEY ("id"),
        CONSTRAINT "uq_backup_records_file_name" UNIQUE ("file_name")
      )
    `);

    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_backup_records_file_name" ON "backup_records" ("file_name")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_backup_records_status" ON "backup_records" ("status")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_backup_records_detected_at" ON "backup_records" ("detected_at" DESC)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_backup_records_last_modified_at" ON "backup_records" ("last_modified_at" DESC)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_backup_records_integrity_status" ON "backup_records" ("integrity_status")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_backup_records_restore_test_status" ON "backup_records" ("restore_test_status")`);

    // ── backup_validation_events ──────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "backup_validation_events" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "backup_record_id" uuid,
        "event_type" varchar(128) NOT NULL,
        "status" varchar(64) NOT NULL,
        "message" text,
        "details" jsonb,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "pk_backup_validation_events" PRIMARY KEY ("id"),
        CONSTRAINT "fk_bve_backup_record"
          FOREIGN KEY ("backup_record_id")
          REFERENCES "backup_records"("id")
          ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_bve_backup_record_id" ON "backup_validation_events" ("backup_record_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_bve_event_type" ON "backup_validation_events" ("event_type")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_bve_created_at" ON "backup_validation_events" ("created_at" DESC)`);

    // ── AuditAction enum values ───────────────────────────────────────────────
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'BACKUP_SCAN_REQUESTED'`);
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'BACKUP_FILE_VALIDATED'`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "backup_validation_events"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "backup_records"`);
  }
}
