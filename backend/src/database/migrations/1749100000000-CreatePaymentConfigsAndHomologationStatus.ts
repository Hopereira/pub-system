import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration: CreatePaymentConfigsAndHomologationStatus
 *
 * Autossuficiente e idempotente — segura em qualquer estado do banco:
 *
 * A. Banco zerado (produção nova):
 *    → Cria a tabela + insere os 3 gateways com homologationStatus correto
 *
 * B. Banco com tabela existente mas sem homologationStatus (synchronize em dev):
 *    → ADD COLUMN IF NOT EXISTS + INSERT ... ON CONFLICT atualiza status
 *
 * C. Banco com registros existentes e configs reais:
 *    → ON CONFLICT só atualiza homologationStatus quando NULL ou NOT_IMPLEMENTED
 *    → Credenciais (publicKey, accessToken, etc.) nunca são sobrescritas
 *
 * Nenhum passo manual pós-deploy é necessário.
 */
export class CreatePaymentConfigsAndHomologationStatus1749100000000
  implements MigrationInterface
{
  name = 'CreatePaymentConfigsAndHomologationStatus1749100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ─── 1. Criar tabela se não existir ──────────────────────────────────────
    // Nota: 'gateway' é VARCHAR(50) aqui (não o tipo enum nativo do TypeORM)
    // porque a migration é responsável por criar o schema sem depender de
    // synchronize. O TypeORM aceita strings no campo enum ao fazer queries.
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "payment_configs" (
        "id"                  UUID         NOT NULL DEFAULT gen_random_uuid(),
        "gateway"             VARCHAR(50)  NOT NULL,
        "enabled"             BOOLEAN      NOT NULL DEFAULT false,
        "sandbox"             BOOLEAN      NOT NULL DEFAULT false,
        "publicKey"           TEXT,
        "accessToken"         TEXT,
        "secretKey"           TEXT,
        "webhookSecret"       TEXT,
        "additionalConfig"    JSONB,
        "homologationStatus"  VARCHAR(50)  DEFAULT 'NOT_IMPLEMENTED',
        "displayName"         VARCHAR,
        "logoUrl"             VARCHAR,
        "createdAt"           TIMESTAMP    NOT NULL DEFAULT now(),
        "updatedAt"           TIMESTAMP    NOT NULL DEFAULT now(),
        CONSTRAINT "PK_payment_configs" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_payment_configs_gateway" UNIQUE ("gateway")
      )
    `);

    // ─── 2. Garantir coluna em tabelas que já existiam sem ela ───────────────
    await queryRunner.query(`
      ALTER TABLE "payment_configs"
        ADD COLUMN IF NOT EXISTS "homologationStatus" VARCHAR(50) DEFAULT 'NOT_IMPLEMENTED'
    `);

    // ─── 3. Upsert dos 3 gateways com homologationStatus correto ─────────────
    //
    // INSERT ... ON CONFLICT (gateway):
    //   - Se o registro NÃO existe → insere com status correto (banco vazio)
    //   - Se o registro EXISTE com status NULL ou NOT_IMPLEMENTED → atualiza só o status
    //   - Se o registro EXISTE com status real (ex: HOMOLOGATED) → NÃO altera (WHERE filtra)
    //   - Credenciais (publicKey, accessToken, secretKey, webhookSecret) NUNCA são tocadas
    //
    // MercadoPago — HOMOLOGATED: HMAC-SHA256 real, testado em sandbox
    await queryRunner.query(`
      INSERT INTO "payment_configs" ("gateway", "homologationStatus", "enabled", "sandbox")
      VALUES ('mercado_pago', 'HOMOLOGATED', false, true)
      ON CONFLICT ("gateway") DO UPDATE
        SET "homologationStatus" = EXCLUDED."homologationStatus",
            "updatedAt"          = now()
        WHERE "payment_configs"."homologationStatus" IS NULL
           OR "payment_configs"."homologationStatus" = 'NOT_IMPLEMENTED'
    `);

    // PicPay — SANDBOX_ONLY: pagamentos one-time funcionais em sandbox;
    // sem suporte a subscriptions nativas; produção bloqueada até homologação completa
    await queryRunner.query(`
      INSERT INTO "payment_configs" ("gateway", "homologationStatus", "enabled", "sandbox")
      VALUES ('picpay', 'SANDBOX_ONLY', false, true)
      ON CONFLICT ("gateway") DO UPDATE
        SET "homologationStatus" = EXCLUDED."homologationStatus",
            "updatedAt"          = now()
        WHERE "payment_configs"."homologationStatus" IS NULL
           OR "payment_configs"."homologationStatus" = 'NOT_IMPLEMENTED'
    `);

    // PagSeguro — BACKEND_DISABLED: integração incompleta; IP allowlist da PagBank
    // não configurada; bloqueado no backend mesmo se enabled=true
    await queryRunner.query(`
      INSERT INTO "payment_configs" ("gateway", "homologationStatus", "enabled", "sandbox")
      VALUES ('pagseguro', 'BACKEND_DISABLED', false, true)
      ON CONFLICT ("gateway") DO UPDATE
        SET "homologationStatus" = EXCLUDED."homologationStatus",
            "updatedAt"          = now()
        WHERE "payment_configs"."homologationStatus" IS NULL
           OR "payment_configs"."homologationStatus" = 'NOT_IMPLEMENTED'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Reverte apenas a coluna homologationStatus — preserva a tabela e seus dados.
    // Os registros inseridos no up() permanecem (não são deletados no down para
    // preservar credenciais que possam ter sido adicionadas manualmente).
    await queryRunner.query(`
      ALTER TABLE "payment_configs"
        DROP COLUMN IF EXISTS "homologationStatus"
    `);
  }
}
