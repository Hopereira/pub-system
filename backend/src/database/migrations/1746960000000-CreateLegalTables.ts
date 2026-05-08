import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateLegalTables1746960000000 implements MigrationInterface {
  name = 'CreateLegalTables1746960000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "legal_documents" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "type" varchar(50) NOT NULL,
        "version" varchar(20) NOT NULL,
        "title" varchar(255) NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true,
        "effective_date" TIMESTAMP NOT NULL DEFAULT now(),
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "pk_legal_documents" PRIMARY KEY ("id"),
        CONSTRAINT "uq_legal_doc_type_version" UNIQUE ("type", "version")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "legal_acceptances" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "tenant_id" uuid,
        "user_id" uuid,
        "user_email" varchar(255),
        "document_id" uuid NOT NULL,
        "document_type" varchar(50) NOT NULL,
        "document_version" varchar(20) NOT NULL,
        "accepted_at" TIMESTAMP NOT NULL DEFAULT now(),
        "ip_address" varchar(45),
        "user_agent" text,
        CONSTRAINT "pk_legal_acceptances" PRIMARY KEY ("id"),
        CONSTRAINT "fk_legal_acceptance_document"
          FOREIGN KEY ("document_id") REFERENCES "legal_documents"("id") ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "cookie_preferences" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "tenant_id" uuid,
        "user_id" uuid,
        "session_id" varchar(255),
        "essential" boolean NOT NULL DEFAULT true,
        "functional" boolean NOT NULL DEFAULT false,
        "analytics" boolean NOT NULL DEFAULT false,
        "marketing" boolean NOT NULL DEFAULT false,
        "consent_version" varchar(20) NOT NULL DEFAULT '1.0',
        "ip_address" varchar(45),
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "pk_cookie_preferences" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "privacy_requests" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "requester_name" varchar(255) NOT NULL,
        "requester_email" varchar(255) NOT NULL,
        "requester_cpf" varchar(14),
        "request_type" varchar(50) NOT NULL,
        "description" text,
        "status" varchar(20) NOT NULL DEFAULT 'PENDING',
        "protocol" varchar(50) NOT NULL,
        "ip_address" varchar(45),
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "pk_privacy_requests" PRIMARY KEY ("id"),
        CONSTRAINT "uq_privacy_request_protocol" UNIQUE ("protocol")
      )
    `);

    await queryRunner.query(`
      INSERT INTO "legal_documents" ("type","version","title","is_active","effective_date")
      VALUES
        ('TERMS_OF_USE','1.0','Termos de Uso',true,now()),
        ('PRIVACY_POLICY','1.0','Política de Privacidade',true,now()),
        ('COOKIE_POLICY','1.0','Política de Cookies',true,now())
      ON CONFLICT ("type","version") DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "privacy_requests"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "cookie_preferences"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "legal_acceptances"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "legal_documents"`);
  }
}
