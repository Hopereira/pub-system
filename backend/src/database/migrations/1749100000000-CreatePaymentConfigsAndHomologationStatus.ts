import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration: CreatePaymentConfigsAndHomologationStatus
 *
 * Idempotente — segura para executar em produção mesmo se a tabela
 * já existir (criada via synchronize em dev) ou se a coluna homologationStatus
 * já existir.
 *
 * Ações:
 * 1. Cria a tabela payment_configs se não existir (CREATE TABLE IF NOT EXISTS)
 * 2. Garante coluna homologationStatus (ADD COLUMN IF NOT EXISTS)
 * 3. Aplica DEFAULT correto por gateway nos registros existentes
 */
export class CreatePaymentConfigsAndHomologationStatus1749100000000
  implements MigrationInterface
{
  name = 'CreatePaymentConfigsAndHomologationStatus1749100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Cria a tabela completa se não existir
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "payment_configs" (
        "id"                  UUID                NOT NULL DEFAULT gen_random_uuid(),
        "gateway"             VARCHAR(50)         NOT NULL,
        "enabled"             BOOLEAN             NOT NULL DEFAULT false,
        "sandbox"             BOOLEAN             NOT NULL DEFAULT false,
        "publicKey"           TEXT,
        "accessToken"         TEXT,
        "secretKey"           TEXT,
        "webhookSecret"       TEXT,
        "additionalConfig"    JSONB,
        "homologationStatus"  VARCHAR(50)         DEFAULT 'NOT_IMPLEMENTED',
        "displayName"         VARCHAR,
        "logoUrl"             VARCHAR,
        "createdAt"           TIMESTAMP           NOT NULL DEFAULT now(),
        "updatedAt"           TIMESTAMP           NOT NULL DEFAULT now(),
        CONSTRAINT "PK_payment_configs" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_payment_configs_gateway" UNIQUE ("gateway")
      )
    `);

    // 2. Garante coluna homologationStatus em tabelas que já existiam sem ela
    await queryRunner.query(`
      ALTER TABLE "payment_configs"
        ADD COLUMN IF NOT EXISTS "homologationStatus" VARCHAR(50) DEFAULT 'NOT_IMPLEMENTED'
    `);

    // 3. Aplica status correto para gateways que já estejam cadastrados
    //    MercadoPago = HOMOLOGATED (único com HMAC real implementado e testado)
    //    PicPay      = SANDBOX_ONLY (funcional em sandbox, sem subscription nativa)
    //    PagSeguro   = BACKEND_DISABLED (integração incompleta, IP allowlist ausente)
    await queryRunner.query(`
      UPDATE "payment_configs"
      SET "homologationStatus" = 'HOMOLOGATED'
      WHERE gateway = 'mercado_pago'
        AND ("homologationStatus" IS NULL OR "homologationStatus" = 'NOT_IMPLEMENTED')
    `);

    await queryRunner.query(`
      UPDATE "payment_configs"
      SET "homologationStatus" = 'SANDBOX_ONLY'
      WHERE gateway = 'picpay'
        AND ("homologationStatus" IS NULL OR "homologationStatus" = 'NOT_IMPLEMENTED')
    `);

    await queryRunner.query(`
      UPDATE "payment_configs"
      SET "homologationStatus" = 'BACKEND_DISABLED'
      WHERE gateway = 'pagseguro'
        AND ("homologationStatus" IS NULL OR "homologationStatus" = 'NOT_IMPLEMENTED')
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Reverte apenas a coluna — não dropa a tabela inteira (dados de prod preservados)
    await queryRunner.query(`
      ALTER TABLE "payment_configs"
        DROP COLUMN IF EXISTS "homologationStatus"
    `);
  }
}
