import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration: FixClienteTenantIdNullable
 *
 * PROBLEMA: A migration MultiTenantFKsAndConstraints1709766000000 definiu
 * tenant_id como NOT NULL na tabela clientes.
 *
 * Mas clientes são ENTIDADES GLOBAIS:
 * - Um CPF = um cliente no sistema inteiro
 * - O tenant_id só é definido quando o cliente é associado a uma comanda
 * - Rotas públicas de criação de cliente não têm contexto de tenant
 *
 * IMPACTO: Erro 500 ao criar cliente via rota pública (POST /clientes)
 * porque o banco rejeita INSERT com tenant_id = NULL
 *
 * SOLUÇÃO: Alterar coluna tenant_id para NULLABLE na tabela clientes
 */
export class FixClienteTenantIdNullable1746816000000
  implements MigrationInterface
{
  name = 'FixClienteTenantIdNullable1746816000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Remover a constraint de FK temporariamente (será recriada com ON DELETE SET NULL)
    await queryRunner.query(`
      ALTER TABLE clientes 
      DROP CONSTRAINT IF EXISTS fk_clientes_tenant_id;
    `);

    // Alterar coluna para permitir NULL
    await queryRunner.query(`
      ALTER TABLE clientes 
      ALTER COLUMN tenant_id DROP NOT NULL;
    `);

    // Recriar a FK com ON DELETE SET NULL (se o tenant for deletado, mantém o cliente)
    await queryRunner.query(`
      ALTER TABLE clientes
      ADD CONSTRAINT fk_clientes_tenant_id
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) 
      ON DELETE SET NULL;
    `);

    console.log('✅ Migration up: tenant_id nullable em clientes');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Reverter: voltar para NOT NULL

    // Remover FK
    await queryRunner.query(`
      ALTER TABLE clientes 
      DROP CONSTRAINT IF EXISTS fk_clientes_tenant_id;
    `);

    // Preencher registros NULL com um tenant padrão (se houver)
    const defaultTenant = await queryRunner.query(
      `SELECT id FROM tenants ORDER BY created_at LIMIT 1`
    );
    
    if (defaultTenant.length > 0) {
      await queryRunner.query(`
        UPDATE clientes 
        SET tenant_id = '${defaultTenant[0].id}' 
        WHERE tenant_id IS NULL;
      `);
    }

    // Alterar para NOT NULL
    await queryRunner.query(`
      ALTER TABLE clientes 
      ALTER COLUMN tenant_id SET NOT NULL;
    `);

    // Recriar FK com ON DELETE CASCADE
    await queryRunner.query(`
      ALTER TABLE clientes
      ADD CONSTRAINT fk_clientes_tenant_id
      FOREIGN KEY (tenant_id) REFERENCES tenants(id) 
      ON DELETE CASCADE;
    `);

    console.log('🔙 Migration down: tenant_id NOT NULL em clientes');
  }
}
