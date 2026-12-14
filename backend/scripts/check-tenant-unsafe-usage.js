#!/usr/bin/env node
/**
 * check-tenant-unsafe-usage.js
 *
 * CI gate: detecta usos de queries potencialmente unsafe para multi-tenant
 * que não estejam na allowlist explícita.
 *
 * Uso: node scripts/check-tenant-unsafe-usage.js
 * Exit 0 = PASS (todos os usos estão allowlisted)
 * Exit 1 = FAIL (uso não allowlisted encontrado)
 */

const fs = require('fs');
const path = require('path');

// ─── Configuração ────────────────────────────────────────────────────────────

const SRC_DIR = path.join(__dirname, '..', 'src');
const ALLOWLIST_FILE = path.join(__dirname, 'tenant-unsafe-allowlist.json');

/** Padrões considerados potencialmente unsafe para multi-tenant */
const UNSAFE_PATTERNS = [
  { regex: /createQueryBuilderUnsafe\s*\(/, label: 'createQueryBuilderUnsafe' },
  { regex: /findWithoutTenant\s*\(/, label: 'findWithoutTenant' },
  { regex: /\.rawRepository\b/, label: 'rawRepository' },
  { regex: /dataSource\.query\s*\(/, label: 'dataSource.query' },
  { regex: /manager\.query\s*\(/, label: 'manager.query' },
  { regex: /repository\.query\s*\(/, label: 'repository.query' },
  { regex: /queryRunner\.query\s*\(/, label: 'queryRunner.query' },
  { regex: /\.createQueryBuilder\s*\(/, label: 'createQueryBuilder' },
];

/** Diretórios e arquivos sempre ignorados */
const IGNORE_DIRS = new Set([
  'node_modules', 'dist', 'coverage', '.git',
  'database', // migrations são todas permitidas
]);

/** Sufixos de arquivo ignorados como TEST_ONLY */
const TEST_SUFFIXES = ['.spec.ts', '.e2e-spec.ts', '.e2e.ts'];

// ─── Carregamento da allowlist ────────────────────────────────────────────────

let allowlistRules = [];
try {
  const raw = JSON.parse(fs.readFileSync(ALLOWLIST_FILE, 'utf-8'));
  allowlistRules = raw.rules || [];
} catch (e) {
  console.error(`❌ Não foi possível ler ${ALLOWLIST_FILE}: ${e.message}`);
  process.exit(1);
}

/**
 * Normaliza caminho para comparação: usa forward slash e caminho relativo a src/
 * ex: "C:\...\src\modulos\turno\turno.service.ts" → "src/modulos/turno/turno.service.ts"
 */
function normalizePath(absPath) {
  const rel = path.relative(path.join(__dirname, '..'), absPath);
  return rel.replace(/\\/g, '/');
}

/**
 * Verifica se uma ocorrência está coberta pela allowlist.
 * Regras:
 *  - file da allowlist é substring por padrão; exactFile=true exige igualdade
 *  - pattern da allowlist deve ser substring do label do padrão detectado
 *  - regras com line/source exigem linha e texto exatos do callsite
 */
function isAllowlisted(filePath, patternLabel, lineNumber, sourceLine) {
  const normalizedFile = normalizePath(filePath);
  return allowlistRules.some(rule => {
    const fileMatch = rule.exactFile
      ? normalizedFile === rule.file
      : normalizedFile.includes(rule.file) || rule.file.includes(normalizedFile);
    const patternMatch = patternLabel.includes(rule.pattern) || rule.pattern.includes(patternLabel);
    const lineMatch = rule.line === undefined || rule.line === lineNumber;
    const sourceMatch = rule.source === undefined || rule.source === sourceLine.trim();
    return fileMatch && patternMatch && lineMatch && sourceMatch;
  });
}

// ─── Scanner ──────────────────────────────────────────────────────────────────

function isTestFile(filePath) {
  return TEST_SUFFIXES.some(s => filePath.endsWith(s));
}

function scanDir(dir) {
  const violations = [];

  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      violations.push(...scanDir(fullPath));
      continue;
    }

    if (!entry.name.endsWith('.ts')) continue;

    // Arquivos de teste são ignorados (são allowlisted como TEST_ONLY por categoria)
    if (isTestFile(fullPath)) continue;

    const content = fs.readFileSync(fullPath, 'utf-8');
    const lines = content.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      for (const { regex, label } of UNSAFE_PATTERNS) {
        if (!regex.test(line)) continue;

        if (isAllowlisted(fullPath, label, i + 1, line)) continue;

        violations.push({
          file: normalizePath(fullPath),
          line: i + 1,
          pattern: label,
          snippet: line.trim().substring(0, 120),
        });
      }
    }
  }

  return violations;
}

// ─── Execução ─────────────────────────────────────────────────────────────────

console.log('🔍 Tenant unsafe usage check\n');
console.log(`   Allowlist: ${allowlistRules.length} regras carregadas`);
console.log(`   Scanning:  ${SRC_DIR}\n`);

const violations = scanDir(SRC_DIR);

if (violations.length === 0) {
  console.log('✅ PASS — Nenhum uso unsafe fora da allowlist encontrado.\n');
  process.exit(0);
}

console.error('❌ FAIL — Uso unsafe fora da allowlist encontrado:\n');
for (const v of violations) {
  console.error(`  ${v.file}:${v.line}`);
  console.error(`    Padrão: ${v.pattern}`);
  console.error(`    Código: ${v.snippet}`);
  console.error('');
}

console.error('─────────────────────────────────────────────────────────────');
console.error(`Total: ${violations.length} ocorrência(s) não allowlistada(s).`);
console.error('');
console.error('Para corrigir:');
console.error('  1. Revisar se o uso é realmente necessário.');
console.error('  2. Se sim, adicionar entrada em backend/scripts/tenant-unsafe-allowlist.json');
console.error('     com "reason" e "justification" preenchidos.');
console.error('  3. Rodar: npm run tenant:unsafe-check');
console.error('');

process.exit(1);
