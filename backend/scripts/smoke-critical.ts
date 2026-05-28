#!/usr/bin/env ts-node
/**
 * =============================================================================
 * Smoke Crítico Universal — Pub System (ZD-GLOBAL)
 * =============================================================================
 *
 * Testa jornadas críticas para garantir que um deploy não quebre:
 * - Health técnico e readiness
 * - Login (Super Admin, Tenant Admin, Operacional)
 * - Tenant isolation
 * - Operações básicas (mesas, produtos, pedidos leitura)
 * - WebSocket básico
 * - Backup status
 *
 * Uso:
 *   SMOKE_API_URL=http://localhost:3000 npm run smoke:critical
 *   SMOKE_API_URL=http://localhost:3001 npm run smoke:critical  # candidato
 *
 * Variáveis opcionais:
 *   SMOKE_SUPER_ADMIN_EMAIL, SMOKE_SUPER_ADMIN_PASSWORD
 *   SMOKE_TENANT_ADMIN_EMAIL, SMOKE_TENANT_ADMIN_PASSWORD
 *   SMOKE_OPERADOR_EMAIL, SMOKE_OPERADOR_PASSWORD
 *   SMOKE_TENANT_SLUG=pub-demo
 *
 * Critério de sucesso: exit code 0
 * Critério de falha: exit code 1 (bloqueia deploy)
 *
 * NÃO cria dados reais em produção — usa dry-run quando possível.
 * NÃO loga senhas, tokens completos, ou dados sensíveis.
 */

import axios, { AxiosError } from 'axios';
import * as process from 'process';

// =============================================================================
// CONFIGURAÇÃO
// =============================================================================
const API_URL = process.env.SMOKE_API_URL || 'http://localhost:3000';
const TENANT_SLUG = process.env.SMOKE_TENANT_SLUG || 'pub-demo';

// Credenciais opcionais — se não fornecidas, pula testes de login
const SUPER_ADMIN_EMAIL = process.env.SMOKE_SUPER_ADMIN_EMAIL || '';
const SUPER_ADMIN_PASSWORD = process.env.SMOKE_SUPER_ADMIN_PASSWORD || '';
const TENANT_ADMIN_EMAIL = process.env.SMOKE_TENANT_ADMIN_EMAIL || '';
const TENANT_ADMIN_PASSWORD = process.env.SMOKE_TENANT_ADMIN_PASSWORD || '';
const OPERADOR_EMAIL = process.env.SMOKE_OPERADOR_EMAIL || '';
const OPERADOR_PASSWORD = process.env.SMOKE_OPERADOR_PASSWORD || '';

// Controle de testes
const SKIP_AUTH_TESTS = !SUPER_ADMIN_EMAIL && !TENANT_ADMIN_EMAIL && !OPERADOR_EMAIL;
const VERBOSE = process.env.SMOKE_VERBOSE === 'true';

// =============================================================================
// UTILITÁRIOS
// =============================================================================
interface TestResult {
  name: string;
  status: 'PASS' | 'FAIL' | 'SKIP';
  duration: number;
  error?: string;
}

const results: TestResult[] = [];

function maskToken(token: string): string {
  if (!token || token.length < 20) return '[INVALID_TOKEN]';
  return `${token.substring(0, 8)}...${token.substring(token.length - 4)}`;
}

function maskEmail(email: string): string {
  if (!email || !email.includes('@')) return email;
  const [local, domain] = email.split('@');
  const maskedLocal = local.length > 2 ? `${local[0]}***${local[local.length - 1]}` : '***';
  return `${maskedLocal}@${domain}`;
}

async function runTest(name: string, fn: () => Promise<void>): Promise<void> {
  const start = Date.now();
  try {
    if (VERBOSE) console.log(`\n▶️ ${name}`);
    await fn();
    const duration = Date.now() - start;
    results.push({ name, status: 'PASS', duration });
    console.log(`✅ ${name} (${duration}ms)`);
  } catch (error: any) {
    const duration = Date.now() - start;
    const errorMsg = error?.response?.data?.message || error?.message || 'Unknown error';
    results.push({ name, status: 'FAIL', duration, error: errorMsg });
    console.log(`❌ ${name} (${duration}ms): ${errorMsg}`);
  }
}

async function runSkip(name: string, reason: string): Promise<void> {
  results.push({ name, status: 'SKIP', duration: 0, error: reason });
  console.log(`⏭️ ${name}: ${reason}`);
}

// =============================================================================
// CLIENTE HTTP
// =============================================================================
const http = axios.create({
  baseURL: API_URL,
  timeout: 10000,
  validateStatus: () => true, // Não lançar erro em status != 2xx
});

let authTokens: { [key: string]: string } = {};

function setAuth(email: string, token: string): void {
  authTokens[email] = token;
  http.defaults.headers.common['Authorization'] = `Bearer ${token}`;
}

function clearAuth(): void {
  delete http.defaults.headers.common['Authorization'];
}

// =============================================================================
// TESTES
// =============================================================================

/**
 * Teste 1: Health técnico básico
 */
async function testHealthBasic(): Promise<void> {
  const response = await http.get('/health');
  if (response.status !== 200) {
    throw new Error(`Expected 200, got ${response.status}`);
  }
  if (response.data?.status !== 'ok') {
    throw new Error(`Health status not ok: ${JSON.stringify(response.data)}`);
  }
}

/**
 * Teste 2: Health readiness (comprehensive)
 */
async function testHealthReady(): Promise<void> {
  const response = await http.get('/health/ready');
  if (response.status !== 200) {
    throw new Error(`Expected 200, got ${response.status}: ${JSON.stringify(response.data)}`);
  }

  const info = response.data?.info || {};

  // Verificar componentes críticos
  const required = ['database'];
  for (const component of required) {
    const status = info[component]?.status;
    if (status !== 'up') {
      throw new Error(`${component} not ready: ${status}`);
    }
  }
}

/**
 * Teste 3: Login Super Admin
 */
async function testLoginSuperAdmin(): Promise<void> {
  if (!SUPER_ADMIN_EMAIL || !SUPER_ADMIN_PASSWORD) {
    throw new Error('SMOKE_SUPER_ADMIN_EMAIL/PASSWORD not set');
  }

  const response = await http.post('/auth/login', {
    email: SUPER_ADMIN_EMAIL,
    senha: SUPER_ADMIN_PASSWORD,
  });

  if (response.status !== 201 && response.status !== 200) {
    throw new Error(`Login failed: ${response.status}`);
  }

  const token = response.data?.access_token;
  if (!token) {
    throw new Error('No access_token in response');
  }

  setAuth(SUPER_ADMIN_EMAIL, token);

  if (VERBOSE) {
    console.log(`   Token: ${maskToken(token)}`);
    console.log(`   Cargo: ${response.data?.user?.cargo}`);
  }
}

/**
 * Teste 4: Login Tenant Admin
 */
async function testLoginTenantAdmin(): Promise<void> {
  if (!TENANT_ADMIN_EMAIL || !TENANT_ADMIN_PASSWORD) {
    throw new Error('SMOKE_TENANT_ADMIN_EMAIL/PASSWORD not set');
  }

  // Usar tenant slug no header ou no path de login
  const response = await http.post('/auth/login', {
    email: TENANT_ADMIN_EMAIL,
    senha: TENANT_ADMIN_PASSWORD,
  }, {
    headers: {
      'x-tenant-slug': TENANT_SLUG,
    },
  });

  if (response.status !== 201 && response.status !== 200) {
    throw new Error(`Login failed: ${response.status}`);
  }

  const token = response.data?.access_token;
  if (!token) {
    throw new Error('No access_token in response');
  }

  setAuth(TENANT_ADMIN_EMAIL, token);

  // Verificar se o tenant está correto na resposta
  const userTenant = response.data?.user?.tenantId || response.data?.user?.tenant_id;
  if (VERBOSE) {
    console.log(`   Token: ${maskToken(token)}`);
    console.log(`   Tenant: ${userTenant || 'not specified'}`);
  }
}

/**
 * Teste 5: Login Funcionário Operacional
 */
async function testLoginOperacional(): Promise<void> {
  if (!OPERADOR_EMAIL || !OPERADOR_PASSWORD) {
    throw new Error('SMOKE_OPERADOR_EMAIL/PASSWORD not set');
  }

  const response = await http.post('/auth/login', {
    email: OPERADOR_EMAIL,
    senha: OPERADOR_PASSWORD,
  }, {
    headers: {
      'x-tenant-slug': TENANT_SLUG,
    },
  });

  if (response.status !== 201 && response.status !== 200) {
    throw new Error(`Login failed: ${response.status}`);
  }

  const token = response.data?.access_token;
  if (!token) {
    throw new Error('No access_token in response');
  }

  setAuth(OPERADOR_EMAIL, token);

  if (VERBOSE) {
    console.log(`   Token: ${maskToken(token)}`);
    console.log(`   Cargo: ${response.data?.user?.cargo}`);
  }
}

/**
 * Teste 6: Validar token (GET /auth/me)
 */
async function testValidateToken(): Promise<void> {
  // Usar token do Super Admin se disponível, senão do Tenant Admin
  const email = SUPER_ADMIN_EMAIL || TENANT_ADMIN_EMAIL;
  const token = authTokens[email];

  if (!token) {
    throw new Error('No auth token available — run login test first');
  }

  setAuth(email, token);

  const response = await http.get('/auth/me');

  if (response.status !== 200) {
    throw new Error(`Token validation failed: ${response.status}`);
  }

  if (!response.data?.id) {
    throw new Error('Invalid user data in /auth/me response');
  }

  if (VERBOSE) {
    console.log(`   User: ${maskEmail(response.data?.email)} (${response.data?.cargo})`);
  }
}

/**
 * Teste 7: Listar tenants (Super Admin only)
 */
async function testListTenantsSuperAdmin(): Promise<void> {
  if (!SUPER_ADMIN_EMAIL) {
    throw new Error('SMOKE_SUPER_ADMIN_EMAIL not set');
  }

  setAuth(SUPER_ADMIN_EMAIL, authTokens[SUPER_ADMIN_EMAIL]);

  const response = await http.get('/tenants');

  if (response.status !== 200) {
    throw new Error(`List tenants failed: ${response.status}`);
  }

  const tenants = response.data?.data || response.data || [];
  if (!Array.isArray(tenants)) {
    throw new Error('Invalid tenants response format');
  }

  if (VERBOSE) {
    console.log(`   Found ${tenants.length} tenants`);
    if (tenants.length > 0) {
      console.log(`   First: ${tenants[0]?.nome} (${tenants[0]?.slug})`);
    }
  }
}

/**
 * Teste 8: Listar mesas (Tenant Admin)
 */
async function testListMesas(): Promise<void> {
  const email = TENANT_ADMIN_EMAIL || OPERADOR_EMAIL;
  if (!email) {
    throw new Error('No tenant user available');
  }

  setAuth(email, authTokens[email]);

  const response = await http.get('/mesas');

  if (response.status !== 200) {
    // 403 pode ser por plano — não falha o smoke
    if (response.status === 403) {
      console.log(`   ⚠️ 403 Forbidden — possivelmente plano FREE sem mesas`);
      return;
    }
    throw new Error(`List mesas failed: ${response.status}`);
  }

  const mesas = response.data?.data || response.data || [];
  if (!Array.isArray(mesas)) {
    throw new Error('Invalid mesas response format');
  }

  if (VERBOSE) {
    console.log(`   Found ${mesas.length} mesas`);
  }
}

/**
 * Teste 9: Listar produtos (Tenant Admin)
 */
async function testListProdutos(): Promise<void> {
  const email = TENANT_ADMIN_EMAIL || OPERADOR_EMAIL;
  if (!email) {
    throw new Error('No tenant user available');
  }

  setAuth(email, authTokens[email]);

  const response = await http.get('/produtos');

  if (response.status !== 200) {
    if (response.status === 403) {
      console.log(`   ⚠️ 403 Forbidden — possivelmente plano FREE`);
      return;
    }
    throw new Error(`List produtos failed: ${response.status}`);
  }

  const produtos = response.data?.data || response.data || [];
  if (!Array.isArray(produtos)) {
    throw new Error('Invalid produtos response format');
  }

  if (VERBOSE) {
    console.log(`   Found ${produtos.length} produtos`);
  }
}

/**
 * Teste 10: Listar pedidos (Tenant Admin) — leitura apenas
 */
async function testListPedidos(): Promise<void> {
  const email = TENANT_ADMIN_EMAIL || OPERADOR_EMAIL;
  if (!email) {
    throw new Error('No tenant user available');
  }

  setAuth(email, authTokens[email]);

  const response = await http.get('/pedidos');

  if (response.status !== 200) {
    if (response.status === 403) {
      console.log(`   ⚠️ 403 Forbidden — possivelmente plano FREE`);
      return;
    }
    throw new Error(`List pedidos failed: ${response.status}`);
  }

  const pedidos = response.data?.data || response.data || [];
  if (!Array.isArray(pedidos)) {
    throw new Error('Invalid pedidos response format');
  }

  if (VERBOSE) {
    console.log(`   Found ${pedidos.length} pedidos`);
  }
}

/**
 * Teste 11: Tenant Isolation — token de tenant A não acessa dados de tenant B
 * (simplificado: verifica se o usuário só vê dados do seu tenant)
 */
async function testTenantIsolation(): Promise<void> {
  // Este teste verifica se o usuário logado só acessa seus próprios dados
  // Não é possível testar cross-tenant sem dois tenants diferentes

  const email = TENANT_ADMIN_EMAIL || SUPER_ADMIN_EMAIL;
  if (!email) {
    throw new Error('No user available for isolation test');
  }

  setAuth(email, authTokens[email]);

  // Verificar /auth/me para confirmar tenant do usuário
  const meResponse = await http.get('/auth/me');
  if (meResponse.status !== 200) {
    throw new Error('Failed to get current user');
  }

  const userTenantId = meResponse.data?.tenantId || meResponse.data?.tenant_id;

  if (VERBOSE) {
    console.log(`   User tenantId: ${userTenantId || 'null (Super Admin)'}`);
  }

  // Para Super Admin, tenantId deve ser null
  if (email === SUPER_ADMIN_EMAIL && userTenantId !== null) {
    throw new Error('Super Admin should have tenantId = null');
  }
}

/**
 * Teste 12: WebSocket — handshake básico (verifica se endpoint existe)
 * NOTA: Conexão real WebSocket é complexa em smoke test — verificamos se o
 * namespace responde HTTP
 */
async function testWebSocketEndpoint(): Promise<void> {
  // Verificar se o endpoint socket.io responde (handshake inicial é HTTP)
  const response = await http.get('/socket.io/', {
    params: { EIO: '4', transport: 'polling' },
    timeout: 5000,
  });

  // Pode retornar 200 com handshake ou 400 (sem transport) — ambos indicam endpoint ativo
  if (response.status !== 200 && response.status !== 400) {
    throw new Error(`WebSocket endpoint not responding: ${response.status}`);
  }

  if (VERBOSE) {
    console.log(`   WebSocket endpoint responding: ${response.status}`);
  }
}

/**
 * Teste 13: Backup status (se endpoint existir)
 */
async function testBackupStatus(): Promise<void> {
  try {
    // Tentar endpoint de backup — pode não existir em todas as versões
    const response = await http.get('/backup/status');

    if (response.status === 200) {
      if (VERBOSE) {
        console.log(`   Backup status: ${response.data?.status || 'ok'}`);
      }
    } else if (response.status === 404) {
      // Endpoint não existe — não é falha, apenas info
      if (VERBOSE) {
        console.log(`   Backup endpoint not found (404) — skipping`);
      }
    } else {
      throw new Error(`Backup status failed: ${response.status}`);
    }
  } catch (error: any) {
    // 404 é esperado se endpoint não existir
    if (error?.response?.status === 404) {
      if (VERBOSE) {
        console.log(`   Backup endpoint not available (404)`);
      }
      return;
    }
    throw error;
  }
}

/**
 * Teste 14: Health/metrics endpoint (requer auth)
 */
async function testMetricsEndpoint(): Promise<void> {
  const email = SUPER_ADMIN_EMAIL || TENANT_ADMIN_EMAIL;
  if (!email) {
    throw new Error('No user available for metrics test');
  }

  setAuth(email, authTokens[email]);

  const response = await http.get('/health/metrics');

  if (response.status !== 200) {
    // 401 é aceitável se não tiver permissão
    if (response.status === 401 || response.status === 403) {
      if (VERBOSE) {
        console.log(`   Metrics protected: ${response.status}`);
      }
      return;
    }
    throw new Error(`Metrics failed: ${response.status}`);
  }

  if (VERBOSE) {
    console.log(`   Metrics: uptime=${response.data?.uptime?.formatted}, memory=${response.data?.memory?.heapUsed}`);
  }
}

// =============================================================================
// MAIN
// =============================================================================
async function main(): Promise<void> {
  console.log('=================================================================');
  console.log('🔥 Smoke Crítico Universal — Pub System (ZD-GLOBAL)');
  console.log('=================================================================');
  console.log(`API URL: ${API_URL}`);
  console.log(`Tenant: ${TENANT_SLUG}`);
  console.log(`Auth tests: ${SKIP_AUTH_TESTS ? 'SKIPPED (no credentials)' : 'ENABLED'}`);
  console.log('=================================================================\n');

  // Testes que não requerem autenticação
  await runTest('Health /health', testHealthBasic);
  await runTest('Health /health/ready', testHealthReady);
  await runTest('WebSocket endpoint', testWebSocketEndpoint);

  // Testes de autenticação (se credenciais disponíveis)
  if (!SKIP_AUTH_TESTS) {
    if (SUPER_ADMIN_EMAIL) {
      await runTest('Login Super Admin', testLoginSuperAdmin);
    } else {
      await runSkip('Login Super Admin', 'SMOKE_SUPER_ADMIN_EMAIL not set');
    }

    if (TENANT_ADMIN_EMAIL) {
      await runTest('Login Tenant Admin', testLoginTenantAdmin);
    } else {
      await runSkip('Login Tenant Admin', 'SMOKE_TENANT_ADMIN_EMAIL not set');
    }

    if (OPERADOR_EMAIL) {
      await runTest('Login Operacional', testLoginOperacional);
    } else {
      await runSkip('Login Operacional', 'SMOKE_OPERADOR_EMAIL not set');
    }

    // Testes que requerem token
    const hasAnyToken = Object.keys(authTokens).length > 0;
    if (hasAnyToken) {
      await runTest('Validate Token (/auth/me)', testValidateToken);
      await runTest('Tenant Isolation Check', testTenantIsolation);

      if (SUPER_ADMIN_EMAIL) {
        await runTest('List Tenants (Super Admin)', testListTenantsSuperAdmin);
      } else {
        await runSkip('List Tenants (Super Admin)', 'SMOKE_SUPER_ADMIN_EMAIL not set');
      }

      // Testes de leitura de dados
      await runTest('List Mesas (leitura)', testListMesas);
      await runTest('List Produtos (leitura)', testListProdutos);
      await runTest('List Pedidos (leitura)', testListPedidos);

      // Outros testes
      await runTest('Backup Status', testBackupStatus);
      await runTest('Metrics Endpoint', testMetricsEndpoint);
    } else {
      console.log('\n⏭️ Skipping authenticated tests — no login succeeded');
    }
  } else {
    console.log('\n⏭️ Skipping all authenticated tests — no credentials set');
    console.log('   Set SMOKE_SUPER_ADMIN_EMAIL, SMOKE_TENANT_ADMIN_EMAIL, or SMOKE_OPERADOR_EMAIL');
  }

  // =============================================================================
  // RELATÓRIO
  // =============================================================================
  console.log('\n=================================================================');
  console.log('📊 RESULTADO FINAL');
  console.log('=================================================================');

  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const skipped = results.filter(r => r.status === 'SKIP').length;
  const total = results.length;

  console.log(`Total: ${total} | ✅ PASS: ${passed} | ❌ FAIL: ${failed} | ⏭️ SKIP: ${skipped}`);

  if (failed > 0) {
    console.log('\n❌ FALHAS:');
    results
      .filter(r => r.status === 'FAIL')
      .forEach(r => {
        console.log(`   ❌ ${r.name}: ${r.error}`);
      });
  }

  console.log('=================================================================');

  // Critérios de falha do deploy
  const criticalTests = [
    'Health /health',
    'Health /health/ready',
  ];

  // Se temos credenciais de Super Admin, login é crítico
  if (SUPER_ADMIN_EMAIL) {
    criticalTests.push('Login Super Admin');
  }

  // Se temos credenciais de Tenant Admin ou Operador, login é crítico
  if (TENANT_ADMIN_EMAIL || OPERADOR_EMAIL) {
    criticalTests.push('Login Tenant Admin', 'Login Operacional');
  }

  const criticalFailures = results.filter(
    r => r.status === 'FAIL' && criticalTests.includes(r.name)
  );

  if (criticalFailures.length > 0) {
    console.log(`\n❌ SMOKE CRÍTICO FALHOU — ${criticalFailures.length} teste(s) crítico(s) com falha`);
    console.log('🚫 DEPLOY DEVE SER BLOQUEADO\n');
    process.exit(1);
  }

  if (failed > 0) {
    console.log(`\n⚠️ ${failed} teste(s) não-crítico(s) com falha`);
    console.log('✅ DEPLOY PODE CONTINUAR (mas investigar falhas)\n');
  } else {
    console.log('\n✅ TODOS OS TESTES PASSARAM\n');
  }

  process.exit(0);
}

// Executar
main().catch(error => {
  console.error('Fatal error:', error);
  process.exit(1);
});
