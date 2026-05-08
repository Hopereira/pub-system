/**
 * Script: npm run db:check:legal
 * Verifica se as tabelas LGPD existem e têm as colunas mínimas esperadas.
 * Não faz alterações — somente leitura.
 */
import { Client } from 'pg';
import * as dotenv from 'dotenv';

dotenv.config();

const REQUIRED_TABLES: Record<string, string[]> = {
  legal_documents: ['id', 'type', 'version', 'title', 'is_active', 'effective_date'],
  legal_acceptances: [
    'id',
    'tenant_id',
    'user_id',
    'document_type',
    'document_version',
    'accepted_at',
    'ip_address',
    'source',
  ],
  cookie_preferences: ['id', 'tenant_id', 'essential', 'analytics', 'marketing'],
  privacy_requests: [
    'id',
    'protocol',
    'requester_name',
    'requester_email',
    'request_type',
    'status',
    'created_at',
  ],
};

async function checkLegalTables(): Promise<void> {
  const client = new Client({
    host: process.env.DB_HOST ?? 'localhost',
    port: parseInt(process.env.DB_PORT ?? '5432', 10),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    ssl:
      process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  });

  await client.connect();
  console.log('\n📋 Verificando tabelas legais LGPD...\n');

  let allOk = true;

  for (const [tableName, requiredColumns] of Object.entries(REQUIRED_TABLES)) {
    const tableResult = await client.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = $1`,
      [tableName],
    );

    if (tableResult.rows.length === 0) {
      console.log(`❌ TABELA AUSENTE: ${tableName}`);
      allOk = false;
      continue;
    }

    const colResult = await client.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1`,
      [tableName],
    );

    const existingCols = colResult.rows.map((r: any) => r.column_name);
    const missingCols = requiredColumns.filter((c) => !existingCols.includes(c));

    if (missingCols.length > 0) {
      console.log(`⚠️  COLUNAS AUSENTES em ${tableName}: ${missingCols.join(', ')}`);
      allOk = false;
    } else {
      console.log(`✅ ${tableName} — OK (${existingCols.length} colunas)`);
    }
  }

  // Verificar seed de legal_documents
  const seedResult = await client.query(
    `SELECT COUNT(*) as total FROM legal_documents`,
  );
  const docCount = parseInt(seedResult.rows[0]?.total ?? '0', 10);
  if (docCount === 0) {
    console.log(`\n⚠️  legal_documents está vazia — seed não executado`);
    allOk = false;
  } else {
    console.log(`\n📄 legal_documents: ${docCount} documento(s) cadastrado(s)`);
  }

  await client.end();

  if (allOk) {
    console.log('\n✅ Todas as tabelas LGPD estão presentes e completas.\n');
    process.exit(0);
  } else {
    console.log(
      '\n❌ Tabelas LGPD incompletas. Execute: npm run typeorm:migration:run\n',
    );
    process.exit(1);
  }
}

checkLegalTables().catch((err) => {
  console.error('Erro ao verificar tabelas:', err.message);
  process.exit(1);
});
