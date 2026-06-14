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

// Data de congelamento das pastas não oficiais (Fase 3A)
const FREEZE_DATE = new Date('2026-05-09T00:00:00.000Z');
const FREEZE_TIMESTAMP = FREEZE_DATE.getTime();

// Excecao historica congelada: ambas as migrations podem ja ter sido aplicadas
// em producao. Renomear classe/timestamp faria o TypeORM trata-las como novas.
// Nenhuma nova duplicata deve ser adicionada a esta lista.
const ALLOWED_DUPLICATE_TIMESTAMPS: Record<string, string[]> = {
  '1751200000000': [
    '1751200000000-AddFinancialAnalyticsIndexes.ts',
    '1751200000000-AlterIncidentSourceIdToVarchar.ts',
  ],
};

const MIGRATION_FOLDERS = [
  { path: path.join(BACKEND_ROOT, 'migrations'), name: 'src/migrations', official: false, frozen: true },
  { path: path.join(BACKEND_ROOT, 'database', 'migrations'), name: 'database/migrations', official: true, frozen: false },
  { path: path.join(BACKEND_ROOT, 'database', 'migrations_backup'), name: 'migrations_backup', official: false, frozen: true },
  { path: path.join(BACKEND_ROOT, 'database', 'migrations_old'), name: 'migrations_old', official: false, frozen: true },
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
  allowedDuplicates: Array<{
    timestamp: string;
    files: MigrationFile[];
  }>;
  blockingDuplicates: Array<{
    timestamp: string;
    files: MigrationFile[];
  }>;
  folders: Array<{
    name: string;
    count: number;
    files: MigrationFile[];
    official: boolean;
    frozen: boolean;
  }>;
  frozenFolderViolations: MigrationFile[]; // Migrations em pastas congeladas
  newInFrozenFolders: MigrationFile[]; // Migrations criadas após congelamento em pastas congeladas
  hasCriticalIssues: boolean;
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
  const allowedDuplicates = duplicates.filter(({ timestamp, files }) => {
    const allowedFiles = ALLOWED_DUPLICATE_TIMESTAMPS[timestamp];
    if (!allowedFiles) return false;

    const actualFiles = files.map((file) => file.filename).sort();
    return actualFiles.length === allowedFiles.length
      && actualFiles.every((file, index) => file === [...allowedFiles].sort()[index]);
  });
  const allowedDuplicateTimestamps = new Set(allowedDuplicates.map(({ timestamp }) => timestamp));
  const blockingDuplicates = duplicates.filter(({ timestamp }) => !allowedDuplicateTimestamps.has(timestamp));
  const missingInOfficial = findMissingInOfficial(allMigrations, officialMigrations);
  
  const uniqueTimestamps = new Set(allMigrations.map(m => m.timestamp)).size;
  const duplicateTimestamps = duplicates.map(d => d.timestamp);

  // Mapear pastas com suas propriedades official/frozen
  const folders = MIGRATION_FOLDERS.map(folder => ({
    name: folder.name,
    count: allMigrations.filter(m => m.folder === folder.name).length,
    files: allMigrations.filter(m => m.folder === folder.name),
    official: folder.official,
    frozen: folder.frozen,
  }));

  // Detectar migrations em pastas congeladas
  const frozenFolderViolations = allMigrations.filter(m => {
    const folder = MIGRATION_FOLDERS.find(f => f.name === m.folder);
    return folder?.frozen === true;
  });

  // Detectar migrations criadas APÓS congelamento em pastas congeladas
  // (timestamps maiores que FREEZE_TIMESTAMP)
  const newInFrozenFolders = frozenFolderViolations.filter(m => m.timestamp > FREEZE_TIMESTAMP);

  // Determinar se há issues críticas
  const hasCriticalIssues = 
    blockingDuplicates.length > 0 ||
    newInFrozenFolders.length > 0;

  return {
    totalFiles: allMigrations.length,
    uniqueTimestamps,
    duplicateTimestamps,
    missingInOfficial,
    duplicates,
    allowedDuplicates,
    blockingDuplicates,
    folders,
    frozenFolderViolations,
    newInFrozenFolders,
    hasCriticalIssues,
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
  console.log(`  Duplicatas congeladas permitidas: ${report.allowedDuplicates.length}`);
  console.log(`  Duplicatas bloqueantes: ${report.blockingDuplicates.length}`);
  
  // Alerta de issues críticas
  if (report.hasCriticalIssues) {
    console.log('\n🔴 ALERTAS CRÍTICOS DETECTADOS!');
    if (report.blockingDuplicates.length > 0) {
      console.log(`   - ${report.blockingDuplicates.length} timestamp(s) duplicado(s) nao permitido(s)`);
    }
    if (report.newInFrozenFolders.length > 0) {
      console.log(`   - ${report.newInFrozenFolders.length} migration(s) NOVA(S) em pasta(s) congelada(s)!`);
    }
    console.log('   Veja detalhes abaixo.\n');
  }
  
  printHeader('PASTAS DE MIGRATIONS');
  
  for (const folder of report.folders) {
    let status: string;
    if (folder.official) {
      status = '✅ OFICIAL';
    } else if (folder.frozen) {
      status = '🚫 CONGELADA';
    } else {
      status = '⚠️  NÃO OFICIAL';
    }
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
        const allowed = report.allowedDuplicates.some(({ timestamp }) => timestamp === dup.timestamp);
        console.log(allowed
          ? `  🟡 EXCECAO CONGELADA DE PRODUCAO: conteudos diferentes, nao renomear.`
          : `  🔴 CONTEÚDO DIFERENTE! Investigar imediatamente.`);
      }
    }
  }
  
  // Alerta sobre migrations em pastas congeladas
  if (report.frozenFolderViolations.length > 0) {
    printHeader('🚫 MIGRATIONS EM PASTAS CONGELADAS');
    console.log(`\n${report.frozenFolderViolations.length} migrations estão em pastas congeladas:`);
    
    for (const m of report.frozenFolderViolations) {
      printMigration(m, true);
    }
    
    console.log('\n⚠️  ATENÇÃO: Não criar novas migrations nestas pastas!');
    console.log('   Use apenas: backend/src/database/migrations/');
  }
  
  // Alerta sobre NOVAS migrations em pastas congeladas (após freeze date)
  if (report.newInFrozenFolders.length > 0) {
    printHeader('🔴 NOVAS MIGRATIONS EM PASTAS CONGELADAS!');
    console.log(`\n${report.newInFrozenFolders.length} migrations criadas APÓS o congelamento:`);
    console.log(`   Data de congelamento: ${FREEZE_DATE.toISOString().split('T')[0]}`);
    
    for (const m of report.newInFrozenFolders) {
      printMigration(m, true);
      const fileStat = fs.statSync(m.fullPath);
      console.log(`     Criada em: ${fileStat.mtime.toISOString()}`);
    }
    
    console.log('\n🔴 ISSO É UM PROBLEMA CRÍTICO!');
    console.log('   Estas migrations devem ser MOVIDAS para a pasta oficial:');
    console.log('   backend/src/database/migrations/');
    console.log('\n   AÇÃO: Mover arquivo e atualizar imports se necessário.');
  }
  
  if (report.missingInOfficial.length > 0 && report.newInFrozenFolders.length === 0) {
    printHeader('📋 MIGRATIONS FORA DA PASTA OFICIAL (Pré-Congelamento)');
    console.log(`\n${report.missingInOfficial.length} migrations antigas estão fora da pasta oficial:`);
    
    for (const m of report.missingInOfficial) {
      printMigration(m, true);
    }
    
    console.log('\n⚠️  Estas migrations existiam antes do congelamento.');
    console.log('   Estão sendo avaliadas para consolidação.');
    console.log('   Não mover sem consultar docs/database/migration-registry.md');
  }
  
  printHeader('RECOMENDAÇÕES');
  
  if (report.blockingDuplicates.length > 0) {
    console.log('\n1. 🔴 PRIORIDADE ALTA - Resolver duplicatas:');
    console.log('   - Comparar conteúdo dos arquivos');
    console.log('   - Manter apenas o da pasta oficial se idênticos');
    console.log('   - Investigar se conteúdo diferente');
  }
  
  if (report.newInFrozenFolders.length > 0) {
    console.log('\n2. � PRIORIDADE CRÍTICA - Corrigir migrations em pasta congelada:');
    console.log('   - Mover para: backend/src/database/migrations/');
    console.log('   - Verificar se timestamp conflita com existentes');
    console.log('   - Atualizar este script após mover');
  } else if (report.frozenFolderViolations.length > 0) {
    console.log('\n2. 🟡 Migrations em pastas congeladas (pré-congelamento):');
    console.log('   - Aguardando consolidação (Fases B-E)');
    console.log('   - Não criar novas migrations nestas pastas');
  }
  
  if (report.missingInOfficial.length > 0 && report.newInFrozenFolders.length === 0) {
    console.log('\n3. 🟢 Próximas Ações:');
    console.log('   - Ler docs/database/migration-consolidation-plan.md');
    console.log('   - Executar Fase B: verificar tabela migrations no banco');
    console.log('   - Seguir plano de consolidação por fases');
  }
  
  console.log('\n📚 Documentação:');
  console.log('   - Política de congelamento: docs/database/migration-freeze-policy.md');
  console.log('   - Registro de migrations: docs/database/migration-registry.md');
  console.log('   - Plano de consolidação: docs/database/migration-consolidation-plan.md');
  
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
  
  // Bloqueia novas inconsistencias. A excecao historica explicitamente allowlisted
  // permanece apenas como warning para nao alterar migrations potencialmente aplicadas.
  if (report.hasCriticalIssues) {
    console.log('❌ Issues criticos bloqueantes detectados.');
    console.log('   Corrija os problemas reportados acima antes de prosseguir.\n');
    process.exit(1);
  } else {
    console.log('✅ Nenhum problema critico bloqueante detectado.\n');
  }

  process.exit(0);
}

main().catch(console.error);
