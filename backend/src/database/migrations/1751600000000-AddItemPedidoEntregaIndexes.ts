import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sprint 3.7.1 — Otimiza queries do fluxo operacional do garçom.
 *
 * Adiciona à tabela itens_pedido índices para:
 *   - retirado_por_garcom_id
 *   - garcom_entrega_id
 *   - deixado_por_garcom_id
 *   - ambiente_retirada_id
 *   - retirado_em
 *   - entregue_em
 *   - status + entregue_em (ranking/estatísticas)
 *
 * Esses índices aceleram os endpoints de analytics, medalhas e
 * listagens de itens retirados/entregues/deixados no ambiente.
 */
export class AddItemPedidoEntregaIndexes1751600000000
  implements MigrationInterface
{
  name = 'AddItemPedidoEntregaIndexes1751600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Adiciona colunas faltantes (idempotente) antes de criar índices.
    // As colunas abaixo foram introduzidas pelo fluxo de rastreabilidade do
    // garçom; em bancos sincronizados via synchronize elas já existem, mas em
    // produção (synchronize=false) precisam ser criadas pela migration.
    await queryRunner.query(`
      ALTER TABLE "pedidos"
        ADD COLUMN IF NOT EXISTS "entregue_por_id" UUID,
        ADD COLUMN IF NOT EXISTS "entregue_em" TIMESTAMP,
        ADD COLUMN IF NOT EXISTS "tempo_total_minutos" INTEGER
    `);

    await queryRunner.query(`
      ALTER TABLE "itens_pedido"
        ADD COLUMN IF NOT EXISTS "ambiente_retirada_id" UUID,
        ADD COLUMN IF NOT EXISTS "quase_pronto_em" TIMESTAMP,
        ADD COLUMN IF NOT EXISTS "retirado_em" TIMESTAMP,
        ADD COLUMN IF NOT EXISTS "retirado_por_garcom_id" UUID,
        ADD COLUMN IF NOT EXISTS "garcom_entrega_id" UUID,
        ADD COLUMN IF NOT EXISTS "tempoentregaminutos" INTEGER,
        ADD COLUMN IF NOT EXISTS "tempo_reacao_minutos" INTEGER,
        ADD COLUMN IF NOT EXISTS "tempo_entrega_final_minutos" INTEGER,
        ADD COLUMN IF NOT EXISTS "deixado_por_garcom_id" UUID,
        ADD COLUMN IF NOT EXISTS "deixado_no_ambiente_em" TIMESTAMP,
        ADD COLUMN IF NOT EXISTS "entregue_em" TIMESTAMP
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_item_retirado_por_garcom"
        ON "itens_pedido" ("retirado_por_garcom_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_item_garcom_entrega"
        ON "itens_pedido" ("garcom_entrega_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_item_deixado_por_garcom"
        ON "itens_pedido" ("deixado_por_garcom_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_item_ambiente_retirada"
        ON "itens_pedido" ("ambiente_retirada_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_item_retirado_em"
        ON "itens_pedido" ("retirado_em")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_item_entregue_em"
        ON "itens_pedido" ("entregue_em")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_item_status_entregue_em"
        ON "itens_pedido" ("status", "entregue_em")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_item_status_entregue_em"
    `);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_item_entregue_em"
    `);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_item_retirado_em"
    `);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_item_ambiente_retirada"
    `);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_item_deixado_por_garcom"
    `);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_item_garcom_entrega"
    `);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "idx_item_retirado_por_garcom"
    `);

    await queryRunner.query(`
      ALTER TABLE "itens_pedido"
        DROP COLUMN IF EXISTS "entregue_em",
        DROP COLUMN IF EXISTS "deixado_no_ambiente_em",
        DROP COLUMN IF EXISTS "deixado_por_garcom_id",
        DROP COLUMN IF EXISTS "tempo_entrega_final_minutos",
        DROP COLUMN IF EXISTS "tempo_reacao_minutos",
        DROP COLUMN IF EXISTS "tempoentregaminutos",
        DROP COLUMN IF EXISTS "garcom_entrega_id",
        DROP COLUMN IF EXISTS "retirado_por_garcom_id",
        DROP COLUMN IF EXISTS "retirado_em",
        DROP COLUMN IF EXISTS "quase_pronto_em",
        DROP COLUMN IF EXISTS "ambiente_retirada_id"
    `);

    await queryRunner.query(`
      ALTER TABLE "pedidos"
        DROP COLUMN IF EXISTS "tempo_total_minutos",
        DROP COLUMN IF EXISTS "entregue_em",
        DROP COLUMN IF EXISTS "entregue_por_id"
    `);
  }
}
