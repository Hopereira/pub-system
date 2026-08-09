import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateBackupCoverageEvidence1752500000000 implements MigrationInterface {
  name = 'CreateBackupCoverageEvidence1752500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "backup_records"
      ADD COLUMN IF NOT EXISTS "backup_run_id" uuid
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "idx_backup_records_backup_run_id"
      ON "backup_records" ("backup_run_id")
      WHERE "backup_run_id" IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "backup_coverage_batches" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "backup_run_id" uuid NOT NULL,
        "backup_record_id" uuid,
        "postgres_snapshot_id" varchar(128),
        "manifest_hash_version" integer NOT NULL DEFAULT 1,
        "manifest_hash_sha256" varchar(64),
        "tenant_count" integer,
        "persisted_membership_count" integer,
        "artifact_file_name" varchar(512),
        "artifact_size_bytes" bigint,
        "artifact_checksum_sha256" varchar(64),
        "status" varchar(64) NOT NULL DEFAULT 'capturing',
        "source" varchar(64) NOT NULL DEFAULT 'backup_snapshot',
        "snapshot_exported_at" timestamptz,
        "membership_captured_at" timestamptz,
        "dump_started_at" timestamptz,
        "dump_finished_at" timestamptz,
        "artifact_completed_at" timestamptz,
        "bound_at" timestamptz,
        "verified_at" timestamptz,
        "safe_error_code" varchar(64),
        "metadata" jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_backup_coverage_batches" PRIMARY KEY ("id"),
        CONSTRAINT "uq_backup_coverage_batches_backup_run_id" UNIQUE ("backup_run_id"),
        CONSTRAINT "chk_backup_coverage_batches_status" CHECK ("status" IN ('capturing', 'captured', 'artifact_ready', 'awaiting_backup_record', 'verified', 'failed', 'inconsistent')),
        CONSTRAINT "chk_backup_coverage_batches_source" CHECK ("source" IN ('backup_snapshot')),
        CONSTRAINT "chk_backup_coverage_batches_manifest_version" CHECK ("manifest_hash_version" = 1),
        CONSTRAINT "chk_backup_coverage_batches_manifest_hash" CHECK ("manifest_hash_sha256" IS NULL OR "manifest_hash_sha256" ~ '^[0-9a-f]{64}$'),
        CONSTRAINT "chk_backup_coverage_batches_artifact_hash" CHECK ("artifact_checksum_sha256" IS NULL OR "artifact_checksum_sha256" ~ '^[0-9a-f]{64}$'),
        CONSTRAINT "chk_backup_coverage_batches_counts" CHECK (("tenant_count" IS NULL OR "tenant_count" >= 0) AND ("persisted_membership_count" IS NULL OR "persisted_membership_count" >= 0)),
        CONSTRAINT "fk_backup_coverage_batches_backup_record" FOREIGN KEY ("backup_record_id") REFERENCES "backup_records"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_backup_coverage_batches_backup_record_status"
      ON "backup_coverage_batches" ("backup_record_id", "status")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_backup_coverage_batches_status"
      ON "backup_coverage_batches" ("status")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "backup_coverage_memberships" (
        "coverage_batch_id" uuid NOT NULL,
        "tenant_id_snapshot" uuid NOT NULL,
        "captured_at" timestamptz NOT NULL,
        CONSTRAINT "pk_backup_coverage_memberships" PRIMARY KEY ("coverage_batch_id", "tenant_id_snapshot"),
        CONSTRAINT "fk_backup_coverage_memberships_batch" FOREIGN KEY ("coverage_batch_id") REFERENCES "backup_coverage_batches"("id") ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_backup_coverage_memberships_tenant_batch"
      ON "backup_coverage_memberships" ("tenant_id_snapshot", "coverage_batch_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "idx_backup_coverage_memberships_tenant_batch"');
    await queryRunner.query('DROP TABLE IF EXISTS "backup_coverage_memberships"');
    await queryRunner.query('DROP INDEX IF EXISTS "idx_backup_coverage_batches_status"');
    await queryRunner.query('DROP INDEX IF EXISTS "idx_backup_coverage_batches_backup_record_status"');
    await queryRunner.query('DROP TABLE IF EXISTS "backup_coverage_batches"');
    await queryRunner.query('DROP INDEX IF EXISTS "idx_backup_records_backup_run_id"');
    await queryRunner.query('ALTER TABLE "backup_records" DROP COLUMN IF EXISTS "backup_run_id"');
  }
}
