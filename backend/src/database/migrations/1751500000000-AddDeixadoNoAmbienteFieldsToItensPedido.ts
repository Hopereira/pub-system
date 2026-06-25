import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sprint 2.7.4 — Corrige rastreabilidade do fluxo DEIXADO_NO_AMBIENTE.
 *
 * Adiciona à tabela itens_pedido:
 *   - deixado_por_garcom_id: registra qual garçom marcou "cliente não encontrado"
 *   - deixado_no_ambiente_em: registra quando o evento ocorreu
 *
 * Ambas as colunas são nullable para não quebrar dados históricos.
 * Não altera nenhuma coluna existente.
 */
export class AddDeixadoNoAmbienteFieldsToItensPedido1751500000000
  implements MigrationInterface
{
  name = 'AddDeixadoNoAmbienteFieldsToItensPedido1751500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "itens_pedido"
        ADD COLUMN IF NOT EXISTS "deixado_por_garcom_id" uuid NULL,
        ADD COLUMN IF NOT EXISTS "deixado_no_ambiente_em" timestamp NULL
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE constraint_name = 'fk_item_pedido_deixado_por_garcom'
            AND table_name = 'itens_pedido'
        ) THEN
          ALTER TABLE "itens_pedido"
            ADD CONSTRAINT "fk_item_pedido_deixado_por_garcom"
            FOREIGN KEY ("deixado_por_garcom_id")
            REFERENCES "funcionarios"("id")
            ON DELETE SET NULL;
        END IF;
      END
      $$
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "itens_pedido"
        DROP CONSTRAINT IF EXISTS "fk_item_pedido_deixado_por_garcom"
    `);

    await queryRunner.query(`
      ALTER TABLE "itens_pedido"
        DROP COLUMN IF EXISTS "deixado_no_ambiente_em",
        DROP COLUMN IF EXISTS "deixado_por_garcom_id"
    `);
  }
}
