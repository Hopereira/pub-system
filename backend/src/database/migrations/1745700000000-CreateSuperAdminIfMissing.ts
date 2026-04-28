import { MigrationInterface, QueryRunner } from 'typeorm';
import * as bcrypt from 'bcrypt';

/**
 * Migration: Restaura o SUPER_ADMIN corrompido pela migration MultiTenantFKsAndConstraints.
 *
 * Problema que corrige:
 *   MultiTenantFKsAndConstraints fez UPDATE SET tenant_id = X WHERE tenant_id IS NULL,
 *   quebrando SUPER_ADMIN existente (tenant_id deve ser NULL para o login funcionar).
 *
 * Para CRIAR um SUPER_ADMIN do zero use uma das opções documentadas em docs/current/ENV_VARS.md:
 *   A) ENABLE_SETUP=true + SETUP_TOKEN → POST /setup/super-admin (recomendado)
 *   B) Definir SUPER_ADMIN_EMAIL + SUPER_ADMIN_SENHA no .env da VM (esta migration os usa)
 *
 * NOTA: ADMIN_EMAIL/ADMIN_SENHA são credenciais do seeder — NÃO são usadas aqui.
 */
export class CreateSuperAdminIfMissing1745700000000 implements MigrationInterface {
  name = 'CreateSuperAdminIfMissing1745700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Corrigir SUPER_ADMIN com tenant_id incorreto (efeito colateral da MultiTenantFKs)
    const brokenSuperAdmins = await queryRunner.query(`
      SELECT id, email FROM funcionarios
      WHERE cargo = 'SUPER_ADMIN' AND tenant_id IS NOT NULL
    `);

    if (brokenSuperAdmins.length > 0) {
      await queryRunner.query(`
        UPDATE funcionarios
        SET tenant_id = NULL
        WHERE cargo = 'SUPER_ADMIN' AND tenant_id IS NOT NULL
      `);
      console.log(`✅ ${brokenSuperAdmins.length} SUPER_ADMIN(s) com tenant_id incorreto corrigido(s)`);
    }

    // 2. Verificar se já existe SUPER_ADMIN (tenant_id IS NULL)
    const existing = await queryRunner.query(`
      SELECT id FROM funcionarios
      WHERE cargo = 'SUPER_ADMIN' AND tenant_id IS NULL
      LIMIT 1
    `);

    if (existing.length > 0) {
      console.log('✅ SUPER_ADMIN já existe com tenant_id correto (NULL), nada a fazer');
      return;
    }

    // 3. Criar SUPER_ADMIN a partir de vars dedicadas (SUPER_ADMIN_EMAIL + SUPER_ADMIN_SENHA)
    // ADMIN_EMAIL/ADMIN_SENHA são do seeder — não confundir!
    const email = process.env.SUPER_ADMIN_EMAIL;
    const senha = process.env.SUPER_ADMIN_SENHA;

    if (!email || !senha) {
      console.log('⏭️  SUPER_ADMIN_EMAIL/SUPER_ADMIN_SENHA não definidos — pulando criação');
      console.log('    Opções: (A) ENABLE_SETUP=true + POST /setup/super-admin');
      console.log('             (B) Adicionar SUPER_ADMIN_EMAIL + SUPER_ADMIN_SENHA no .env da VM');
      return;
    }

    const hash = await bcrypt.hash(senha, 10);

    await queryRunner.query(`
      INSERT INTO funcionarios (id, nome, email, senha, cargo, status, tenant_id)
      VALUES (
        gen_random_uuid(),
        'Super Admin',
        $1,
        $2,
        'SUPER_ADMIN',
        'ATIVO',
        NULL
      )
      ON CONFLICT DO NOTHING
    `, [email, hash]);

    console.log(`✅ SUPER_ADMIN criado: ${email}`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const email = process.env.SUPER_ADMIN_EMAIL;
    if (email) {
      await queryRunner.query(`
        DELETE FROM funcionarios
        WHERE email = $1 AND cargo = 'SUPER_ADMIN' AND tenant_id IS NULL
      `, [email]);
      console.log(`🗑️  SUPER_ADMIN removido: ${email}`);
    }
  }
}
