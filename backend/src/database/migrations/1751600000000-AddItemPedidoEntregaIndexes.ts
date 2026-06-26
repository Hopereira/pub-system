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
  }
}
