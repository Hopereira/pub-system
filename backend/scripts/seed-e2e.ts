/**
 * Seed E2E — cria usuários de teste para o ambiente E2E do Playwright.
 *
 * USO:
 *   npx ts-node scripts/seed-e2e.ts
 *
 * Requer variáveis de ambiente:
 *   DATABASE_URL ou (DB_HOST + DB_PORT + DB_USER + DB_PASSWORD + DB_DATABASE)
 *   E2E_TENANT_SLUG       (ex: e2e-demo)
 *   E2E_SUPERADMIN_EMAIL
 *   E2E_SUPERADMIN_PASSWORD
 *   E2E_ADMIN_EMAIL
 *   E2E_ADMIN_PASSWORD
 *   E2E_GARCOM_EMAIL
 *   E2E_GARCOM_PASSWORD
 *   E2E_CAIXA_EMAIL
 *   E2E_CAIXA_PASSWORD
 *   E2E_COZINHEIRO_EMAIL
 *   E2E_COZINHEIRO_PASSWORD
 *
 * Regras de segurança:
 *   - Nunca logar senhas
 *   - Nunca usar dados de produção
 *   - Nunca executar com DATABASE_URL apontando para produção
 *
 * Este script é idempotente: re-execução apenas atualiza senhas.
 */

import 'dotenv/config';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';

const PROD_HOSTS = ['api.pubsystem.com.br', '134.65.248.235'];

function requireEnv(key: string): string {
  const val = process.env[key];
  if (!val) {
    console.error(`❌ Variável de ambiente obrigatória ausente: ${key}`);
    process.exit(1);
  }
  return val;
}

async function main() {
  const dbHost = process.env.DB_HOST || 'localhost';

  if (PROD_HOSTS.some((h) => dbHost.includes(h))) {
    console.error('🚫 BLOQUEADO: DB_HOST aponta para produção. Abortando seed E2E.');
    process.exit(1);
  }

  const slug = requireEnv('E2E_TENANT_SLUG');
  const superAdminEmail = requireEnv('E2E_SUPERADMIN_EMAIL');
  const superAdminPassword = requireEnv('E2E_SUPERADMIN_PASSWORD');
  const adminEmail = requireEnv('E2E_ADMIN_EMAIL');
  const adminPassword = requireEnv('E2E_ADMIN_PASSWORD');
  const gerenteEmail = process.env.E2E_GERENTE_EMAIL;
  const gerentePassword = process.env.E2E_GERENTE_PASSWORD;
  const garcomEmail = requireEnv('E2E_GARCOM_EMAIL');
  const garcomPassword = requireEnv('E2E_GARCOM_PASSWORD');
  const bartenderEmail = process.env.E2E_BARTENDER_EMAIL;
  const bartenderPassword = process.env.E2E_BARTENDER_PASSWORD;
  const caixaEmail = requireEnv('E2E_CAIXA_EMAIL');
  const caixaPassword = requireEnv('E2E_CAIXA_PASSWORD');
  const cozinheiroEmail = requireEnv('E2E_COZINHEIRO_EMAIL');
  const cozinheiroPassword = requireEnv('E2E_COZINHEIRO_PASSWORD');

  if (!!gerenteEmail !== !!gerentePassword || !!bartenderEmail !== !!bartenderPassword) {
    throw new Error('E2E_GERENTE and E2E_BARTENDER email/password must be set in pairs');
  }

  const ds = new DataSource({
    type: 'postgres',
    host: dbHost,
    port: parseInt(process.env.DB_PORT || '5432', 10),
    username: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'testpass',
    database: process.env.DB_DATABASE || 'pub_system_test',
    synchronize: false,
  });

  await ds.initialize();
  console.log('✅ Conectado ao banco de dados de teste.');

  const HASH_ROUNDS = 10;

  // --- Criar/atualizar Super Admin (sem tenant) ---
  await upsertUser(ds, {
    email: superAdminEmail,
    password: superAdminPassword,
    nome: 'Super Admin E2E',
    cargo: 'SUPER_ADMIN',
    tenantId: null,
    hashRounds: HASH_ROUNDS,
  });
  console.log(`✅ Super Admin E2E: ${superAdminEmail}`);

  // --- Criar/atualizar Tenant E2E ---
  const tenantId = await upsertTenant(ds, slug);
  await upsertEmpresa(ds, tenantId, slug);
  console.log(`✅ Tenant E2E: ${slug} (${tenantId})`);

  // --- Funcionários do Tenant ---
  const funcionarios = [
    { email: adminEmail, password: adminPassword, nome: 'Admin E2E', cargo: 'ADMIN' },
    ...(gerenteEmail && gerentePassword
      ? [{ email: gerenteEmail, password: gerentePassword, nome: 'Gerente E2E', cargo: 'GERENTE' }]
      : []),
    { email: garcomEmail, password: garcomPassword, nome: 'Garçom E2E', cargo: 'GARCOM' },
    ...(bartenderEmail && bartenderPassword
      ? [{ email: bartenderEmail, password: bartenderPassword, nome: 'Bartender E2E', cargo: 'BARTENDER' }]
      : []),
    { email: caixaEmail, password: caixaPassword, nome: 'Caixa E2E', cargo: 'CAIXA' },
    { email: cozinheiroEmail, password: cozinheiroPassword, nome: 'Cozinheiro E2E', cargo: 'COZINHEIRO' },
  ];

  for (const f of funcionarios) {
    await upsertUser(ds, { ...f, tenantId, hashRounds: HASH_ROUNDS });
    console.log(`✅ ${f.cargo}: ${f.email}`);
  }

  await ds.destroy();
  console.log('\n🎉 Seed E2E concluído com sucesso.');
  console.log('👉 Configure frontend/.env.e2e com as credenciais acima e execute: npm run test:e2e:smoke');
}

async function upsertTenant(
  ds: DataSource,
  slug: string,
): Promise<string> {
  const existing = await ds.query(
    `SELECT id FROM tenants WHERE slug = $1 LIMIT 1`,
    [slug],
  );
  if (existing.length > 0) return existing[0].id;

  const result = await ds.query(
    `INSERT INTO tenants (id, slug, nome, status, plano, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, 'ATIVO', 'PRO', NOW(), NOW())
     RETURNING id`,
    [slug, `Tenant E2E (${slug})`],
  );
  return result[0].id;
}

async function upsertEmpresa(
  ds: DataSource,
  tenantId: string,
  slug: string,
): Promise<void> {
  const nome = `Tenant E2E (${slug})`;
  const existing = await ds.query(
    `SELECT id FROM empresas WHERE tenant_id = $1 LIMIT 1`,
    [tenantId],
  );

  if (existing.length > 0) {
    await ds.query(
      `UPDATE empresas
       SET slug = $1, "nomeFantasia" = $2, "razaoSocial" = $2, ativo = TRUE
       WHERE id = $3`,
      [slug, nome, existing[0].id],
    );
    return;
  }

  await ds.query(
    `INSERT INTO empresas (id, tenant_id, "nomeFantasia", "razaoSocial", slug, ativo)
     VALUES (gen_random_uuid(), $1, $2, $2, $3, TRUE)`,
    [tenantId, nome, slug],
  );
}

async function upsertUser(
  ds: DataSource,
  opts: {
    email: string;
    password: string;
    nome: string;
    cargo: string;
    tenantId: string | null;
    hashRounds: number;
  },
): Promise<void> {
  const hash = await bcrypt.hash(opts.password, opts.hashRounds);
  const existing = await ds.query(
    `SELECT id FROM funcionarios WHERE email = $1 AND tenant_id IS NOT DISTINCT FROM $2 LIMIT 1`,
    [opts.email, opts.tenantId],
  );

  if (existing.length > 0) {
    await ds.query(
      `UPDATE funcionarios SET senha = $1, cargo = $2, status = 'ATIVO' WHERE id = $3`,
      [hash, opts.cargo, existing[0].id],
    );
  } else {
    await ds.query(
      `INSERT INTO funcionarios (id, nome, email, senha, cargo, status, tenant_id)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, 'ATIVO', $5)`,
      [opts.nome, opts.email, hash, opts.cargo, opts.tenantId],
    );
  }
}

main().catch((err) => {
  console.error('❌ Erro no seed E2E:', err.message);
  process.exit(1);
});
