import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCommercialLeads1748900000000 implements MigrationInterface {
  name = 'CreateCommercialLeads1748900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "public"."commercial_lead_status_enum" AS ENUM(
          'new', 'contacted', 'qualified', 'trial_started', 'converted', 'lost', 'invalid'
        );
      EXCEPTION WHEN duplicate_object THEN null; END $$
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "public"."commercial_lead_plan_interest_enum" AS ENUM(
          'FREE', 'BASIC', 'PRO', 'ENTERPRISE'
        );
      EXCEPTION WHEN duplicate_object THEN null; END $$
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "commercial_leads" (
        "id"                    UUID                NOT NULL DEFAULT gen_random_uuid(),
        "tenant_id"             UUID,
        "responsible_name"      VARCHAR(255)        NOT NULL,
        "business_name"         VARCHAR(255)        NOT NULL,
        "email"                 VARCHAR(255)        NOT NULL,
        "phone"                 VARCHAR(20)         NOT NULL,
        "document"              VARCHAR(20),
        "city"                  VARCHAR(100),
        "state"                 VARCHAR(2),
        "plan_interest"         "public"."commercial_lead_plan_interest_enum",
        "source"                VARCHAR(100),
        "campaign"              VARCHAR(100),
        "status"                "public"."commercial_lead_status_enum" NOT NULL DEFAULT 'new',
        "lost_reason"           VARCHAR(500),
        "notes"                 TEXT,
        "lgpd_consent"          BOOLEAN             NOT NULL DEFAULT false,
        "lgpd_consent_at"       TIMESTAMPTZ,
        "lgpd_consent_version"  VARCHAR(20),
        "last_contact_at"       TIMESTAMPTZ,
        "converted_at"          TIMESTAMPTZ,
        "created_at"            TIMESTAMPTZ         NOT NULL DEFAULT now(),
        "updated_at"            TIMESTAMPTZ         NOT NULL DEFAULT now(),
        CONSTRAINT "pk_commercial_leads" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_commercial_leads_tenant_id"        ON "commercial_leads" ("tenant_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_commercial_leads_email"             ON "commercial_leads" ("email")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_commercial_leads_phone"             ON "commercial_leads" ("phone")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_commercial_leads_plan_interest"     ON "commercial_leads" ("plan_interest")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_commercial_leads_source"            ON "commercial_leads" ("source")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_commercial_leads_status"            ON "commercial_leads" ("status")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_commercial_leads_status_created_at" ON "commercial_leads" ("status", "created_at")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_commercial_leads_status_created_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_commercial_leads_status"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_commercial_leads_source"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_commercial_leads_plan_interest"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_commercial_leads_phone"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_commercial_leads_email"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_commercial_leads_tenant_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "commercial_leads"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."commercial_lead_plan_interest_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."commercial_lead_status_enum"`);
  }
}
