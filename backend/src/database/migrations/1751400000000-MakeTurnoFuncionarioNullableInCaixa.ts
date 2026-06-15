import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration: MakeTurnoFuncionarioNullableInCaixa
 *
 * PROBLEMA: As colunas turno_funcionario_id em fechamentos_caixa e sangrias
 * foram criadas como NOT NULL, enquanto aberturas_caixa.turno_funcionario_id
 * é NULLABLE.
 *
 * No fluxo ADMIN/GERENTE (abrir caixa sem turno), a abertura tem
 * turno_funcionario_id = NULL. Ao fechar o caixa (ou registrar sangria),
 * o sistema copia esse valor NULL para fechamentos_caixa/sangrias, violando
 * a constraint NOT NULL → erro 23502 → HTTP 500 ("Algo não saiu como esperado").
 *
 * SOLUÇÃO: Tornar turno_funcionario_id NULLABLE nas duas tabelas e ajustar a
 * FK para ON DELETE SET NULL (consistente com aberturas_caixa e preservando
 * registros financeiros caso o turno seja removido).
 *
 * A FK foi criada pelo synchronize histórico com nome auto-gerado, então a
 * descoberta e troca do constraint é feita dinamicamente por coluna.
 */
export class MakeTurnoFuncionarioNullableInCaixa1751400000000
  implements MigrationInterface
{
  name = 'MakeTurnoFuncionarioNullableInCaixa1751400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['fechamentos_caixa', 'sangrias']) {
      // 1. Permitir NULL na coluna (no-op se já for nullable)
      await queryRunner.query(`
        ALTER TABLE ${table}
        ALTER COLUMN turno_funcionario_id DROP NOT NULL;
      `);

      // 2. Trocar a FK existente (qualquer nome) para ON DELETE SET NULL
      await queryRunner.query(`
        DO $$
        DECLARE
          fk_name text;
        BEGIN
          SELECT con.conname INTO fk_name
          FROM pg_constraint con
          JOIN pg_class rel ON rel.oid = con.conrelid
          JOIN pg_attribute att
            ON att.attrelid = con.conrelid
           AND att.attnum = ANY (con.conkey)
          WHERE con.contype = 'f'
            AND rel.relname = '${table}'
            AND att.attname = 'turno_funcionario_id'
          LIMIT 1;

          IF fk_name IS NOT NULL THEN
            EXECUTE format('ALTER TABLE ${table} DROP CONSTRAINT %I', fk_name);
            EXECUTE format(
              'ALTER TABLE ${table} ADD CONSTRAINT %I FOREIGN KEY (turno_funcionario_id) REFERENCES turnos_funcionario(id) ON DELETE SET NULL',
              fk_name
            );
          END IF;
        END $$;
      `);
    }

    console.log('✅ Migration up: turno_funcionario_id NULLABLE + FK SET NULL em fechamentos_caixa e sangrias');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['fechamentos_caixa', 'sangrias']) {
      // Reverter FK para ON DELETE CASCADE
      await queryRunner.query(`
        DO $$
        DECLARE
          fk_name text;
        BEGIN
          SELECT con.conname INTO fk_name
          FROM pg_constraint con
          JOIN pg_class rel ON rel.oid = con.conrelid
          JOIN pg_attribute att
            ON att.attrelid = con.conrelid
           AND att.attnum = ANY (con.conkey)
          WHERE con.contype = 'f'
            AND rel.relname = '${table}'
            AND att.attname = 'turno_funcionario_id'
          LIMIT 1;

          IF fk_name IS NOT NULL THEN
            EXECUTE format('ALTER TABLE ${table} DROP CONSTRAINT %I', fk_name);
            EXECUTE format(
              'ALTER TABLE ${table} ADD CONSTRAINT %I FOREIGN KEY (turno_funcionario_id) REFERENCES turnos_funcionario(id) ON DELETE CASCADE',
              fk_name
            );
          END IF;
        END $$;
      `);

      // Restaurar NOT NULL (apenas se não houver registros NULL)
      const nulls = await queryRunner.query(
        `SELECT COUNT(*)::int AS count FROM ${table} WHERE turno_funcionario_id IS NULL`,
      );
      if (Number(nulls?.[0]?.count ?? 0) === 0) {
        await queryRunner.query(`
          ALTER TABLE ${table}
          ALTER COLUMN turno_funcionario_id SET NOT NULL;
        `);
      } else {
        console.log(`⚠️ Migration down: ${table} possui registros com turno_funcionario_id NULL — NOT NULL não restaurado`);
      }
    }

    console.log('🔙 Migration down: revertido turno_funcionario_id em fechamentos_caixa e sangrias');
  }
}
