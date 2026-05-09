#!/usr/bin/env ts-node
/**
 * Script de Diagnóstico de Consistência de Migrations
 * Pub System - Fase 3 Auditoria
 * 
 * PROPÓSITO: Verificar consistência das migrations sem executar alterações
 * MODO: Diagnóstico (não executa migrations)
 * 
 * Uso:
 *   npm run migration:check        # Modo relatório
 *   npm run migration:check --prod   # Compara com banco (requer confirmação)
 * 
 * NÃO executa migrations, NÃO conecta em produção sem confirmação explícita
 */

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { createInterface } from 'readline';

// ============================================================
// CONFIGURAÇÃO
// ============================================================

const BACKEND_ROOT = path.join(__dirname, '..', 'src');

const MIGRATION_FOLDERS = [
  { path: path.join(BACKEND_ROOT, 'migrations'), name: 'src/migrations', official: false },
  { path: path.join(BACKEND_ROOT, 'database', 'migrations'), name: 'database/migrations', official: true },
  { path: path.join(BACKEND_ROOT, 'database', 'migrations_backup'), name: 'migrations_backup', official: false },
  { path: path.join(BACKEND_ROOT, 'database', 'migrations_old'), name: 'migrations_old', official: false },
];

// ============================================================
// TIPOS
// ============================================================

interface MigrationFile {
  filename: string;
  fullPath: string;
  timestamp: number;
  name: string;
  folder: string;
  size: number;
  hash: string;
}

interface ConsistencyReport {
  totalFiles: number;
  uniqueTimestamps: number;
  duplicateTimestamps: string[];
  missingInOfficial: MigrationFile[];
  duplicates: Array<{
    timestamp: string;
    files: MigrationFile[];
  }>;
  folders: Array<{
    name: string;
    count: number;
    files: MigrationFile[];
  }>;
}

// ============================================================
// FUNÇÕES UTILITÁRIAS
// ============================================================

function extractTimestamp(filename: string): number | null {
  const match = filename.match(/^(\d+)-/);
  return match ? parseInt(match[1], 10) : null;
}

function extractName(filename: string): string {
  const match = filename.match(/^\d+-(.+)\.ts$/);
  return match ? match[1] : filename;
}

function calculateHash(filePath: string): string {
  const content = fs.readFileSync(filePath, 'utf-8');
  return crypto.createHash('md5').update(content).digest('hex').substring(0, 8);
}

function getMigrationFiles(folderPath: string, folderName: string): MigrationFile[] {
  if (!fs.existsSync(folderPath)) {
    return [];
  }

  const files = fs.readdirSync(folderPath);
  const migrations: MigrationFile[] = [];

  for (const file of files) {
    if (file.endsWith('.ts') && !file.includes('.d.ts')) {
      const fullPath = path.join(folderPath, file);
      const stat = fs.statSync(fullPath);
      
      if (stat.isFile()) {
        const timestamp = extractTimestamp(file);
        if (timestamp) {
          migrations.push({
            filename: file,
            fullPath,
            timestamp,
            name: extractName(file),
            folder: folderName,
            size: stat.size,
            hash: calculateHash(fullPath),
          });
        }
      }
    }
  }

  return migrations.sort((a, b) => a.timestamp - b.timestamp);
}

// ============================================================
// FUNÇÕES DE ANÁLISE
// ============================================================

function findDuplicates(migrations: MigrationFile[]): Array<{ timestamp: string; files: MigrationFile[] }> {
  const byTimestamp: Record<string, MigrationFile[]> = {};
  
  for (const migration of migrations) {
    const ts = migration.timestamp.toString();
    if (!byTimestamp[ts]) {
      byTimestamp[ts] = [];
    }
    byTimestamp[ts].push(migration);
  }

  return Object.entries(byTimestamp)
    .filter(([_, files]) => files.length > 1)
    .map(([timestamp, files]) => ({ timestamp, files }));
}

function findMissingInOfficial(allMigrations: MigrationFile[], officialMigrations: MigrationFile[]): MigrationFile[] {
  const officialTimestamps = new Set(officialMigrations.map(m => m.timestamp));
  return allMigrations.filter(m => !officialTimestamps.has(m.timestamp) && !m.folder.includes('official'));
}

function generateReport(allMigrations: MigrationFile[]): ConsistencyReport {
  const officialMigrations = allMigrations.filter(m => m.folder === 'database/migrations');
  const duplicates = findDuplicates(allMigrations);
  const missingInOfficial = findMissingInOfficial(allMigrations, officialMigrations);
  
  const uniqueTimestamps = new Set(allMigrations.map(m => m.timestamp)).size;
  const duplicateTimestamps = duplicates.map(d => d.timestamp);

  const folders = MIGRATION_FOLDERS.map(folder => ({
    name: folder.name,
    count: allMigrations.filter(m => m.folder === folder.name).length,
    files: allMigrations.filter(m => m.folder === folder.name),
  }));

  return {
    totalFiles: allMigrations.length,
    uniqueTimestamps,
    duplicateTimestamps,
    missingInOfficial,
    duplicates,
    folders,
  };
}

// ============================================================
// FUNÇÕES DE EXIBIÇÃO
// ============================================================

function printHeader(title: string) {
  console.log('\n' + '='.repeat(70));
  console.log(title);
  console.log('='.repeat(70));
}

function printMigration(m: MigrationFile, showFolder = true) {
  const folder = showFolder ? `[${m.folder.padEnd(20)}] ` : '';
  console.log(`  ${folder}${m.timestamp} - ${m.name} (${m.hash})`);
}

function displayReport(report: ConsistencyReport) {
  printHeader('DIAGNÓSTICO DE MIGRATIONS - PUB SYSTEM');
  
  console.log(`\n📊 Resumo Geral:`);
  console.log(`  Total de arquivos: ${report.totalFiles}`);
  console.log(`  Timestamps únicos: ${report.uniqueTimestamps}`);
  console.log(`  Duplicatas: ${report.duplicateTimestamps.length}`);
  
  printHeader('PASTAS DE MIGRATIONS');
  
  for (const folder of report.folders) {
    const status = folder.name === 'database/migrations' ? '✅ OFICIAL' : '⚠️  NÃO OFICIAL';
    console.log(`\n${folder.name} ${status} (${folder.count} arquivos)`);
    
    for (const file of folder.files) {
      printMigration(file, false);
    }
  }
  
  if (report.duplicates.length > 0) {
    printHeader('⚠️  DUPLICATAS ENCONTRADAS');
    
    for (const dup of report.duplicates) {
      console.log(`\nTimestamp: ${dup.timestamp}`);
      
      for (const file of dup.files) {
        printMigration(file, true);
      }
      
      // Verificar se conteúdo é idêntico
      const hashes = new Set(dup.files.map(f => f.hash));
      if (hashes.size === 1) {
        console.log(`  📝 Conteúdo idêntico (hash: ${dup.files[0].hash})`);
      } else {
        console.log(`  🔴 CONTEÚDO DIFERENTE! Investigar imediatamente.`);
      }
    }
  }
  
  if (report.missingInOfficial.length > 0) {
    printHeader('📋 MIGRATIONS FORA DA PASTA OFICIAL');
    console.log(`\n${report.missingInOfficial.length} migrations podem precisar ser movidas:`);
    
    for (const m of report.missingInOfficial) {
      printMigration(m, true);
    }
    
    console.log('\n⚠️  ATENÇÃO: Antes de mover, verificar tabela "migrations" no banco!');
  }
  
  printHeader('RECOMENDAÇÕES');
  
  if (report.duplicates.length > 0) {
    console.log('\n1. 🔴 PRIORIDADE ALTA - Resolver duplicatas:');
    console.log('   - Comparar conteúdo dos arquivos');
    console.log('   - Manter apenas o da pasta oficial se idênticos');
    console.log('   - Investigar se conteúdo diferente');
  }
  
  if (report.missingInOfficial.length > 0) {
    console.log('\n2. 🟡 PRIORIDADE MÉDIA - Avaliar migrations extras:');
    console.log('   - Verificar se já foram aplicadas no banco');
    console.log('   - Se sim: copiar para pasta oficial');
    console.log('   - Se não: avaliar se ainda são necessárias');
  }
  
  console.log('\n3. 🟢 PRÓXIMAS AÇÕES:');
  console.log('   - Ler docs/database/migration-consolidation-plan.md');
  console.log('   - Executar Fase B: verificar tabela migrations no banco');
  console.log('   - Seguir plano de consolidação por fases');
  
  console.log('\n');
}

// ============================================================
// MODO BANCO (com confirmação explícita)
// ============================================================

async function confirmConnection(): Promise<boolean> {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(
      '\n⚠️  ATENÇÃO: Isso vai conectar no banco de dados.\n' +
      '    Tem certeza que deseja continuar? (digite "sim-conectar" para confirmar): ',
      (answer) => {
        rl.close();
        resolve(answer.trim() === 'sim-conectar');
      }
    );
  });
}

async function checkDatabaseMigrations() {
  const confirmed = await confirmConnection();
  
  if (!confirmed) {
    console.log('\n✅ Conexão cancelada. Modo relatório mantido.\n');
    return;
  }

  console.log('\n🔌 Conectando ao banco...\n');
  
  try {
    // Dynamic import para carregar apenas se confirmado
    const { default: dataSource } = await import('../src/database/data-source');
    
    await dataSource.initialize();
    console.log('✅ Conectado ao banco');
    
    const result = await dataSource.query('SELECT * FROM migrations ORDER BY "timestamp" ASC');
    
    printHeader('MIGRATIONS APLICADAS NO BANCO');
    
    for (const row of result) {
      console.log(`  ${row.timestamp} - ${row.name}`);
    }
    
    console.log(`\nTotal no banco: ${result.length}`);
    
    await dataSource.destroy();
    console.log('🔌 Desconectado\n');
    
  } catch (error) {
    console.error('\n❌ Erro ao conectar/verificar banco:', error);
    console.log('ℹ️  Possíveis causas:');
    console.log('   - Variáveis de ambiente não configuradas');
    console.log('   - Banco não acessível');
    console.log('   - Tabela migrations não existe');
    console.log('');
  }
}

// ============================================================
// MAIN
// ============================================================

async function main() {
  console.log('🔍 Verificando migrations...\n');
  
  // Coletar todas as migrations
  const allMigrations: MigrationFile[] = [];
  
  for (const folder of MIGRATION_FOLDERS) {
    const files = getMigrationFiles(folder.path, folder.name);
    allMigrations.push(...files);
  }
  
  if (allMigrations.length === 0) {
    console.log('❌ Nenhuma migration encontrada!');
    process.exit(1);
  }
  
  // Gerar relatório
  const report = generateReport(allMigrations);
  displayReport(report);
  
  // Verificar se modo banco foi solicitado
  const args = process.argv.slice(2);
  const prodMode = args.includes('--prod') || args.includes('--production');
  
  if (prodMode) {
    await checkDatabaseMigrations();
  } else {
    console.log('💡 Dica: Execute com --prod para comparar com o banco (requer confirmação)\n');
  }
  
  // Exit code baseado em problemas
  const hasProblems = report.duplicates.length > 0 || report.missingInOfficial.length > 0;
  process.exit(hasProblems ? 1 : 0);
}

main().catch(console.error);
