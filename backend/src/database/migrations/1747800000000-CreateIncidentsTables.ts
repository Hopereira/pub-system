import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateIncidentsTables1747800000000 implements MigrationInterface {
  name = 'CreateIncidentsTables1747800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ─── incidents ───────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "incidents" (
        "id"                UUID          NOT NULL DEFAULT uuid_generate_v4(),
        "title"             VARCHAR(255)  NOT NULL,
        "description"       TEXT,
        "severity"          VARCHAR(20)   NOT NULL DEFAULT 'medium',
        "status"            VARCHAR(20)   NOT NULL DEFAULT 'open',
        "service"           VARCHAR(50)   NOT NULL DEFAULT 'unknown',
        "source"            VARCHAR(50),
        "source_id"         UUID,
        "started_at"        TIMESTAMP,
        "detected_at"       TIMESTAMP     NOT NULL DEFAULT NOW(),
        "resolved_at"       TIMESTAMP,
        "closed_at"         TIMESTAMP,
        "created_by_id"     UUID,
        "created_by_email"  VARCHAR(255),
        "assigned_to_id"    UUID,
        "assigned_to_email" VARCHAR(255),
        "metadata"          JSONB,
        "created_at"        TIMESTAMP     NOT NULL DEFAULT NOW(),
        "updated_at"        TIMESTAMP     NOT NULL DEFAULT NOW(),
        CONSTRAINT "pk_incidents" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_incidents_status"      ON "incidents"("status")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_incidents_severity"    ON "incidents"("severity")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_incidents_service"     ON "incidents"("service")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_incidents_created_at"  ON "incidents"("created_at")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_incidents_detected_at" ON "incidents"("detected_at")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_incidents_source"      ON "incidents"("source", "source_id") WHERE source IS NOT NULL`);

    // ─── incident_events ─────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "incident_events" (
        "id"          UUID         NOT NULL DEFAULT uuid_generate_v4(),
        "incident_id" UUID         NOT NULL,
        "type"        VARCHAR(50)  NOT NULL,
        "message"     TEXT         NOT NULL,
        "actor_type"  VARCHAR(30),
        "actor_id"    UUID,
        "actor_email" VARCHAR(255),
        "metadata"    JSONB,
        "created_at"  TIMESTAMP    NOT NULL DEFAULT NOW(),
        CONSTRAINT "pk_incident_events" PRIMARY KEY ("id"),
        CONSTRAINT "fk_incident_events_incident"
          FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_incident_events_incident_id" ON "incident_events"("incident_id")`);

    // ─── incident_affected_tenants ────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "incident_affected_tenants" (
        "id"          UUID         NOT NULL DEFAULT uuid_generate_v4(),
        "incident_id" UUID         NOT NULL,
        "tenant_id"   UUID         NOT NULL,
        "tenant_name" VARCHAR(255),
        "tenant_slug" VARCHAR(100),
        "impact"      VARCHAR(255),
        "created_at"  TIMESTAMP    NOT NULL DEFAULT NOW(),
        CONSTRAINT "pk_incident_affected_tenants" PRIMARY KEY ("id"),
        CONSTRAINT "uq_incident_affected_tenant" UNIQUE ("incident_id", "tenant_id"),
        CONSTRAINT "fk_incident_affected_tenants_incident"
          FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_incident_affected_tenants_incident_id" ON "incident_affected_tenants"("incident_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_incident_affected_tenants_tenant_id"   ON "incident_affected_tenants"("tenant_id")`);

    // ─── AuditAction enum — incident actions ─────────────────────────────────
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'INCIDENT_CREATED'`);
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'INCIDENT_UPDATED'`);
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'INCIDENT_RESOLVED'`);
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'INCIDENT_CLOSED'`);
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'INCIDENT_EVENT_ADDED'`);
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'INCIDENT_AFFECTED_TENANT_ADDED'`);
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'INCIDENT_AFFECTED_TENANT_REMOVED'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "incident_affected_tenants"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "incident_events"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "incidents"`);
  }
}
