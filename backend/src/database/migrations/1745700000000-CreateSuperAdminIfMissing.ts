import { MigrationInterface, QueryRunner } from 'typeorm';
import * as bcrypt from 'bcrypt';

/**
 * Migration: Cria/restaura o SUPER_ADMIN se estiver ausente ou corrompido.
 *
 * Problemas que corrige:
 * 1. MultiTenantFKsAndConstraints fez UPDATE SET tenant_id = X WHERE tenant_id IS NULL,
 *    quebrando qualquer SUPER_ADMIN existente (cargo = SUPER_ADMIN agora tem tenant_id != NULL).
 * 2. SUPER_ADMIN nunca foi criado em produção (só existe via /setup/super-admin).
 *
 * Estratégia:
 * - Se existir SUPER_ADMIN com tenant_id != NULL → reseta para NULL (restaura login)
 * - Se não existir nenhum SUPER_ADMIN → cria usando ADMIN_EMAIL + ADMIN_SENHA do .env
 * - Se ADMIN_EMAIL/ADMIN_SENHA não estiverem definidos → pula silenciosamente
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

    // 3. Criar SUPER_ADMIN a partir das env vars do container
    const email = process.env.SUPER_ADMIN_EMAIL || process.env.ADMIN_EMAIL;
    const senha = process.env.SUPER_ADMIN_SENHA || process.env.ADMIN_SENHA;

    if (!email || !senha) {
      console.log('⏭️  SUPER_ADMIN_EMAIL/ADMIN_EMAIL não definido — pulando criação de SUPER_ADMIN');
      console.log('    Para criar, defina ADMIN_EMAIL e ADMIN_SENHA no .env e reimplante.');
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
    const email = process.env.SUPER_ADMIN_EMAIL || process.env.ADMIN_EMAIL;
    if (email) {
      await queryRunner.query(`
        DELETE FROM funcionarios
        WHERE email = $1 AND cargo = 'SUPER_ADMIN' AND tenant_id IS NULL
      `, [email]);
      console.log(`🗑️  SUPER_ADMIN removido: ${email}`);
    }
  }
}
