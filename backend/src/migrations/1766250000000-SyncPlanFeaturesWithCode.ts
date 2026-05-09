import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration para sincronizar as features dos planos com o código fonte
 * 
 * Problema: Os planos no banco estavam desatualizados, faltando features como EVENTOS
 * no plano PRO, causando bloqueio indevido de funcionalidades.
 * 
 * Esta migration atualiza os planos existentes para garantir consistência com:
 * - PLAN_FEATURES em plan-features.service.ts
 * - PLAN_LIMITS em plan-features.service.ts
 * - seedDefaultPlans() em plan.service.ts
 */
export class SyncPlanFeaturesWithCode1766250000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // FREE - Features básicas
    await queryRunner.query(`
      UPDATE plans 
      SET features = '["pedidos", "comandas", "mesas", "produtos", "funcionarios", "cardapio_digital", "turnos", "avaliacoes"]',
          limits = '{"maxMesas": 5, "maxFuncionarios": 2, "maxProdutos": 30, "maxAmbientes": 1, "maxEventos": 0, "storageGB": 1}'
      WHERE code = 'FREE';
    `);

    // BASIC - Inclui EVENTOS e PONTOS_ENTREGA
    await queryRunner.query(`
      UPDATE plans 
      SET features = '["pedidos", "comandas", "mesas", "produtos", "funcionarios", "cardapio_digital", "clientes", "avaliacoes", "eventos", "pontos_entrega", "turnos", "analytics"]',
          limits = '{"maxMesas": 20, "maxFuncionarios": 10, "maxProdutos": 100, "maxAmbientes": 3, "maxEventos": 5, "storageGB": 5}'
      WHERE code = 'BASIC';
    `);

    // PRO - Inclui todas as features intermediárias + avançadas
    await queryRunner.query(`
      UPDATE plans 
      SET features = '["pedidos", "comandas", "mesas", "produtos", "funcionarios", "cardapio_digital", "clientes", "avaliacoes", "eventos", "pontos_entrega", "turnos", "analytics", "relatorios_avancados", "medalhas", "caixa_avancado"]',
          limits = '{"maxMesas": -1, "maxFuncionarios": -1, "maxProdutos": -1, "maxAmbientes": -1, "maxEventos": 20, "storageGB": 20}'
      WHERE code = 'PRO';
    `);

    // ENTERPRISE - Todas as features
    await queryRunner.query(`
      UPDATE plans 
      SET features = '["pedidos", "comandas", "mesas", "produtos", "funcionarios", "cardapio_digital", "clientes", "avaliacoes", "eventos", "pontos_entrega", "turnos", "analytics", "relatorios_avancados", "medalhas", "caixa_avancado", "api_externa", "webhooks", "white_label", "multi_unidade", "suporte_prioritario"]',
          limits = '{"maxMesas": -1, "maxFuncionarios": -1, "maxProdutos": -1, "maxAmbientes": -1, "maxEventos": -1, "storageGB": 100}'
      WHERE code = 'ENTERPRISE';
    `);

    console.log('✅ Planos sincronizados com sucesso');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Reverte para estado anterior (sem as features corrigidas)
    // Nota: Isso pode quebrar funcionalidades que dependem das features
    console.log('⚠️ Downgrade não recomendado - pode quebrar funcionalidades');
  }
}
