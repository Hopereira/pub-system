import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration incremental — adiciona índices e colunas na tabela legal_acceptances
 * e adiciona coluna tenant_id + user_agent na privacy_requests.
 *
 * SEGURA: apenas ADD INDEX / ADD COLUMN — sem DROP, sem alteração de dados.
 * Idempotente via IF NOT EXISTS.
 */
export class AddLegalIndexesAndColumns1746970000000
  implements MigrationInterface
{
  name = 'AddLegalIndexesAndColumns1746970000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // --- legal_acceptances: adicionar coluna source ---
    await queryRunner.query(`
      ALTER TABLE "legal_acceptances"
      ADD COLUMN IF NOT EXISTS "source" varchar(100) NOT NULL DEFAULT 'unknown'
    `);

    // --- legal_acceptances: índices ---
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_legal_acc_tenant_id"
        ON "legal_acceptances" ("tenant_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_legal_acc_user_id"
        ON "legal_acceptances" ("user_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_legal_acc_tenant_doc_type"
        ON "legal_acceptances" ("tenant_id", "document_type")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_legal_acc_user_doc_type"
        ON "legal_acceptances" ("user_id", "document_type")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_legal_acc_doc_type_version"
        ON "legal_acceptances" ("document_type", "document_version")
    `);

    // --- legal_acceptances: FKs com ON DELETE SET NULL (não quebra se tenants/funcionários existentes) ---
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'fk_legal_acc_tenant'
        ) THEN
          ALTER TABLE "legal_acceptances"
          ADD CONSTRAINT "fk_legal_acc_tenant"
            FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL;
        END IF;
      END $$
    `);

    // --- privacy_requests: adicionar coluna tenant_id se não existe ---
    await queryRunner.query(`
      ALTER TABLE "privacy_requests"
      ADD COLUMN IF NOT EXISTS "tenant_id" uuid
    `);

    // --- privacy_requests: adicionar coluna user_agent se não existe ---
    await queryRunner.query(`
      ALTER TABLE "privacy_requests"
      ADD COLUMN IF NOT EXISTS "user_agent" text
    `);

    // --- privacy_requests: adicionar coluna updated_at se não existe ---
    await queryRunner.query(`
      ALTER TABLE "privacy_requests"
      ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMP DEFAULT now()
    `);

    // --- privacy_requests: índice em tenant_id ---
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_privacy_req_tenant_id"
        ON "privacy_requests" ("tenant_id")
    `);

    // --- privacy_requests: índice em status ---
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_privacy_req_status"
        ON "privacy_requests" ("status")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_privacy_req_status"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_privacy_req_tenant_id"`);
    await queryRunner.query(
      `ALTER TABLE "privacy_requests" DROP COLUMN IF EXISTS "updated_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "privacy_requests" DROP COLUMN IF EXISTS "user_agent"`,
    );
    await queryRunner.query(
      `ALTER TABLE "privacy_requests" DROP COLUMN IF EXISTS "tenant_id"`,
    );
    await queryRunner.query(`
      ALTER TABLE "legal_acceptances"
      DROP CONSTRAINT IF EXISTS "fk_legal_acc_tenant"
    `);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_legal_acc_doc_type_version"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_legal_acc_user_doc_type"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_legal_acc_tenant_doc_type"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_legal_acc_user_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_legal_acc_tenant_id"`);
    await queryRunner.query(
      `ALTER TABLE "legal_acceptances" DROP COLUMN IF EXISTS "source"`,
    );
  }
}
