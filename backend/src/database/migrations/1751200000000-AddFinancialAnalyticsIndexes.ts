import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration: AddFinancialAnalyticsIndexes
 * Data: 2026-06-11
 * Autor: Arquiteto
 * 
 * Descrição:
 * Adiciona índices essenciais para queries financeiras do Dashboard/Relatórios V2.
 * Estes índices otimizam consultas de movimentações de caixa, pedidos e itens
 * para relatórios financeiros e auditoria.
 * 
 * Índices adicionados:
 * - idx_movimentacao_caixa_tenant_tipo_data: Otimiza filtros por tenant, tipo e data
 * - idx_movimentacao_caixa_comanda: Otimiza joins com comandas para produtos vendidos
 * - idx_pedidos_tenant_data: Otimiza filtros de pedidos por tenant e data
 * - idx_pedidos_comanda: Otimiza joins entre pedidos e comandas
 * - idx_itens_pedido_pedido_produto: Otimiza joins entre itens, pedidos e produtos
 * - idx_movimentacao_caixa_funcionario: Otimiza filtros por funcionário
 * - idx_movimentacao_caixa_abertura: Otimiza filtros por abertura de caixa
 * - idx_comandas_tenant_data_abertura: Otimiza filtros de comandas por tenant e data
 * - idx_comandas_mesa_ambiente: Otimiza filtros por mesa e ambiente
 */
export class AddFinancialAnalyticsIndexes1751200000000 implements MigrationInterface {
  name = 'AddFinancialAnalyticsIndexes1751200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Índice principal para vendas financeiras (tenant + tipo + data)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_movimentacao_caixa_tenant_tipo_data"
      ON movimentacoes_caixa (tenant_id, tipo, data)
    `);

    // Índice para cruzamento financeiro com comandas
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_movimentacao_caixa_comanda"
      ON movimentacoes_caixa (comanda_id)
    `);

    // Índice para pedidos operacionais por período
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_pedidos_tenant_data"
      ON pedidos (tenant_id, data)
    `);

    // Índice para join Pedido -> Comanda
    // CORREÇÃO: Entity usa camelCase 'comandaId', não 'comanda_id'
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_pedidos_comanda"
      ON pedidos ("comandaId")
    `);

    // Índice para join ItemPedido -> Produto
    // CORREÇÃO: Entity usa camelCase 'pedidoId' e 'produtoId'
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_itens_pedido_pedido_produto"
      ON itens_pedido ("pedidoId", "produtoId")
    `);

    // Índice opcional: funcionário (para filtros avançados)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_movimentacao_caixa_funcionario"
      ON movimentacoes_caixa (funcionario_id)
    `);

    // Índice opcional: abertura de caixa (para filtros avançados)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_movimentacao_caixa_abertura"
      ON movimentacoes_caixa (abertura_caixa_id)
    `);

    // Índice opcional: comandas por tenant e data de abertura
    // CORREÇÃO: Coluna real é camelCase "dataAbertura", não "data_abertura"
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_comandas_tenant_data_abertura"
      ON comandas (tenant_id, "dataAbertura")
    `);

    // Índice opcional: comandas por mesa e ambiente
    // CORREÇÃO: Entity usa camelCase 'mesaId' e 'ambienteId'
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_comandas_mesa_ambiente"
      ON comandas ("mesaId", "ambienteId")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remover índices na ordem inversa
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_comandas_mesa_ambiente"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_comandas_tenant_data_abertura"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_movimentacao_caixa_abertura"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_movimentacao_caixa_funcionario"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_itens_pedido_pedido_produto"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_pedidos_comanda"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_pedidos_tenant_data"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_movimentacao_caixa_comanda"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_movimentacao_caixa_tenant_tipo_data"`);
  }
}
