import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cria a tabela `plans` para planos de assinatura configuráveis.
 *
 * Segura para todos os ambientes:
 * - CREATE TABLE IF NOT EXISTS → idempotente
 * - Constraint e índice com IF NOT EXISTS → sem erro em banco que já os tenha
 * - Não insere seed — o PlanService.syncDefaultPlans() faz isso no bootstrap
 * - Compatível com banco limpo (local/CI/staging/produção)
 */
export class CreatePlansTable1749200000000 implements MigrationInterface {
  name = 'CreatePlansTable1749200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Garante a extensão uuid-ossp, padrão nas demais migrations deste projeto
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "plans" (
        "id"            UUID            NOT NULL DEFAULT uuid_generate_v4(),
        "code"          VARCHAR(50)     NOT NULL,
        "name"          VARCHAR(100)    NOT NULL,
        "description"   TEXT,
        "priceMonthly"  DECIMAL(10,2)   NOT NULL DEFAULT 0,
        "priceYearly"   DECIMAL(10,2)   NOT NULL DEFAULT 0,
        "features"      JSONB           NOT NULL DEFAULT '[]'::jsonb,
        "limits"        JSONB           NOT NULL DEFAULT '{}'::jsonb,
        "isActive"      BOOLEAN         NOT NULL DEFAULT true,
        "isPopular"     BOOLEAN         NOT NULL DEFAULT false,
        "sortOrder"     INTEGER         NOT NULL DEFAULT 0,
        "metadata"      JSONB,
        "created_at"    TIMESTAMP       NOT NULL DEFAULT now(),
        "updated_at"    TIMESTAMP       NOT NULL DEFAULT now(),
        CONSTRAINT "pk_plans" PRIMARY KEY ("id")
      )
    `);

    // Constraint unique idempotente
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'uq_plans_code'
        ) THEN
          ALTER TABLE "plans" ADD CONSTRAINT "uq_plans_code" UNIQUE ("code");
        END IF;
      END $$
    `);

    // Índice idempotente
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "idx_plans_code" ON "plans" ("code")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_plans_code"`);
    await queryRunner.query(`ALTER TABLE "plans" DROP CONSTRAINT IF EXISTS "uq_plans_code"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "plans"`);
  }
}
