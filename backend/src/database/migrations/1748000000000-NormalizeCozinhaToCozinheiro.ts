import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration: Normalizar COZINHA → COZINHEIRO na tabela funcionarios
 *
 * ⚠️  ATENÇÃO: Esta migration NÃO deve ser executada automaticamente.
 * ⚠️  Execute apenas após validação completa em staging.
 *
 * Contexto (Fase 4):
 * - O enum PostgreSQL `funcionarios_cargo_enum` possui ambos os valores.
 * - Registros legados no banco podem ter cargo = 'COZINHA'.
 * - O sistema já interpreta COZINHA como COZINHEIRO via normalizeCargo().
 * - Esta migration consolida os dados para usar apenas COZINHEIRO.
 *
 * Idempotente: sim — usa WHERE cargo = 'COZINHA' que resulta em 0 rows se já migrado.
 *
 * Validação pré-execução:
 *   SELECT COUNT(*), cargo FROM funcionarios WHERE cargo IN ('COZINHA', 'COZINHEIRO') GROUP BY cargo;
 *
 * Validação pós-execução:
 *   SELECT COUNT(*) FROM funcionarios WHERE cargo = 'COZINHA'; -- deve retornar 0
 */
export class NormalizeCozinhaToCozinheiro1748000000000 implements MigrationInterface {
  name = 'NormalizeCozinhaToCozinheiro1748000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Verificar quantos registros serão afetados
    const affected = await queryRunner.query(`
      SELECT COUNT(*) as total FROM "funcionarios" WHERE cargo = 'COZINHA'
    `);
    console.log(`🔄 Registros com cargo=COZINHA a normalizar: ${affected[0]?.total ?? 0}`);

    // 2. Executar a normalização
    await queryRunner.query(`
      UPDATE "funcionarios"
      SET cargo = 'COZINHEIRO'
      WHERE cargo = 'COZINHA'
    `);

    // 3. Confirmar resultado
    const remaining = await queryRunner.query(`
      SELECT COUNT(*) as total FROM "funcionarios" WHERE cargo = 'COZINHA'
    `);
    console.log(`✅ Registros COZINHA restantes após normalização: ${remaining[0]?.total ?? 0}`);

    if (parseInt(remaining[0]?.total ?? '0') > 0) {
      throw new Error('Normalização incompleta — ainda existem registros com cargo=COZINHA');
    }

    console.log('✅ NormalizeCozinhaToCozinheiro concluída com sucesso');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Rollback: restaurar COZINHEIRO → COZINHA (apenas se necessário para debugging)
    // ⚠️  Não é recomendado revertê-la em produção — COZINHEIRO é o valor correto.
    await queryRunner.query(`
      UPDATE "funcionarios"
      SET cargo = 'COZINHA'
      WHERE cargo = 'COZINHEIRO'
    `);
    console.log('⚠️  Rollback aplicado: COZINHEIRO → COZINHA');
  }
}
