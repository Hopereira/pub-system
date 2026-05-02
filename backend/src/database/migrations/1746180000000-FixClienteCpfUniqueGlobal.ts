import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration: FixClienteCpfUniqueGlobal
 *
 * PROBLEMA: O índice idx_cliente_cpf_tenant (cpf + tenantId) impede
 * que clientes com mesmo CPF sejam criados com tenantId NULL.
 *
 * Mas clientes são ENTIDADES GLOBAIS - um CPF = um cliente no sistema.
 * O tenantId só é definido quando o cliente é associado a uma comanda.
 *
 * SOLUÇÃO: Alterar índice para unique apenas em cpf (global).
 */
export class FixClienteCpfUniqueGlobal1746180000000
  implements MigrationInterface
{
  name = 'FixClienteCpfUniqueGlobal1746180000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Remover índice antigo composto (se existir)
    await queryRunner.query(`
      DROP INDEX IF EXISTS idx_cliente_cpf_tenant;
    `);

    // 2. Remover índice simples antigo (se existir)
    await queryRunner.query(`
      DROP INDEX IF EXISTS idx_cliente_cpf;
    `);

    // 3. Criar novo índice único apenas em cpf (global)
    await queryRunner.query(`
      CREATE UNIQUE INDEX idx_cliente_cpf ON clientes (cpf);
    `);

    console.log('✅ Migration up: Índice cpf único global criado');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Reverter: voltar para índice composto (cpf + tenant_id)

    // 1. Remover índice único em cpf
    await queryRunner.query(`
      DROP INDEX IF EXISTS idx_cliente_cpf;
    `);

    // 2. Criar índice composto antigo (não único para permitir múltiplos NULLs)
    await queryRunner.query(`
      CREATE INDEX idx_cliente_cpf_tenant ON clientes (cpf, tenant_id);
    `);

    console.log('🔙 Migration down: Índice revertido para composto');
  }
}
