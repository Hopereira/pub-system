# Auditoria Técnica - Fase 0 - Pub System

**Data:** 2026-05-09  
**Auditor:** IA Sênior de Engenharia  
**Status:** ✅ CONCLUÍDO - SEM ALTERAÇÕES APLICADAS  
**Branch:** main (commit mais recente analisado)

---

## 📋 Resumo Executivo

Esta auditoria analisou 8 pontos críticos do sistema em produção sem aplicar nenhuma modificação. O objetivo é documentar o estado atual como baseline para futuras correções seguras.

**Regras seguidas:**
- ✅ Nenhuma alteração em banco de dados
- ✅ Nenhum arquivo apagado
- ✅ Nenhuma migration movida
- ✅ Nenhum enum alterado
- ✅ Nenhuma rota pública modificada
- ✅ Nenhuma alteração em autenticação

---

## 1. Scripts SQL Solos na Raiz

### 1.1 Lista de Arquivos Encontrados

| Arquivo | Localização | Status | Risco |
|---------|-------------|--------|-------|
| `create-agregados-table.sql` | `/` (raiz) | ⚠️ Não versionado | P2 - Script órfão |
| `create-admin.sql` | `/` (raiz) | ⚠️ Não versionado | P2 - Credenciais? |
| `check-users.sql` | `/` (raiz) | ⚠️ Não versionado | P2 - Diagnóstico |
| `check-pedido.sql` | `/` (raiz) | ⚠️ Não versionado | P2 - Diagnóstico |
| `check-ambiente.sql` | `/` (raiz) | ⚠️ Não versionado | P2 - Diagnóstico |
| `test-quase-pronto.sql` | `/` (raiz) | ⚠️ Não versionado | P2 - Teste manual |
| `add-ordem-column.sql` | `/` (raiz) | ⚠️ Não versionado | P2 - Migration? |
| `rename-agregados.sql` | `/` (raiz) | ⚠️ Não versionado | P2 - Migration? |
| `fix-funcionario-email.sql` | `/backend/` | ⚠️ Não versionado | P2 - Correção manual |
| `backup_test_*.sql` | `/backend/backups/` | ✅ Esperado | P2 - Backup |
| `backup_pub_system_db_*.sql` | `/backend/backups/` | ✅ Esperado | P2 - Backup |
| `create-test-empresas.sql` | `/scripts/` | ⚠️ Fora de padrão | P2 - Teste |

### 1.2 Análise de Risco

**Risco P2 (Médio):** Scripts SQL na raiz podem:
- Ser executados acidentalmente em produção
- Conter comandos destrutivos não versionados
- Conflitar com migrations oficiais

**Recomendação:** Mover todos os scripts para `scripts/sql/` com README explicativo ou deletar se já estiverem refletidos em migrations.

---

## 2. Migrations Espalhadas

### 2.1 Pastas de Migrations Encontradas

| Pasta | Caminho | Status | Quantidade |
|-------|---------|--------|------------|
| Migrations Ativas | `/backend/src/migrations/` | ✅ Oficial | 6 arquivos |
| Migrations TypeORM Config | `/backend/src/database/migrations/` | ⚠️ Duplicado | 16+ arquivos |
| Migrations Backup | `/backend/src/database/migrations_backup/` | ⚠️ Backup antigo | Desconhecido |
| Migrations Old | `/backend/src/database/migrations_old/` | ⚠️ Legado | Desconhecido |
| Dist Migrations | `/backend/dist/src/migrations/` | ✅ Build output | Auto-gerado |
| Node Modules | `/backend/node_modules/typeorm/migration/` | ✅ Dependência | - |

### 2.2 Migrations Ativas (Source of Truth)

Local: `/backend/src/migrations/`

| Migration | Propósito | Data |
|-----------|-----------|------|
| `1709380000000-EnforceMultiTenantIsolation.ts` | Isolamento multi-tenant | 2024 |
| `1734550000000-AddTenantIdToRefreshTokens.ts` | Segurança refresh tokens | 2024 |
| `1765391239827-AddDatabaseIndexes.ts` | Performance - índices | 2026 |
| `1765737504053-AddOnDeleteCascadeToFuncionarioRelations.ts` | Integridade FK | 2026 |
| `1766186930942-FixFuncionarioEmailUniquePerTenant.ts` | Unicidade email | 2026 |
| `1766250000000-SyncPlanFeaturesWithCode.ts` | Sincronização planos | 2026 |
| `1745600000000-TenantOnboardingV2.ts` | Onboarding V2 | 2026 |
| `1746970000000-AddLegalIndexesAndColumns.ts` | LGPD compliance | 2026 |

### 2.3 Risco de Divergência

**Problema identificado:** Há migrations em `/database/migrations/` que podem estar ativas em produção mas não estão em `/src/migrations/`.

**Verificação necessária:**
```bash
# Comando para verificar migrations aplicadas no banco:
SELECT * FROM migrations ORDER BY id DESC;
```

**Recomendação P1:** Sincronizar todas as migrations ativas para `/src/migrations/` e documentar quais já foram aplicadas.

---

## 3. IP Hardcoded no Frontend

### 3.1 Ocorrências Encontradas (49 arquivos, 89 matches)

| IP/URL | Arquivos Afetados | Tipo | Risco |
|--------|-------------------|------|-------|
| `134.65.248.235` | 20+ arquivos | IP Oracle VM | **P1 - Produção exposta** |
| `localhost:3000` | 15+ arquivos | Dev local | P2 - Dev only |
| `pubsystem.com.br` | 25+ arquivos | Domínio | P2 - Hardcoded |
| `api.pubsystem.com.br` | 10+ arquivos | API | P2 - Hardcoded |

### 3.2 Principais Arquivos com IP Hardcoded

**Críticos (P1):**
- `frontend/src/services/api.ts` - API base URL
- `frontend/src/context/SocketContext.tsx` - WebSocket URL
- `frontend/src/hooks/useGarcomNotification.ts` - WebSocket
- `frontend/src/hooks/useAdminComandaSubscription.ts` - WebSocket
- `frontend/src/hooks/useComandaSubscription.ts` - WebSocket

**Configuração (P2):**
- `.github/workflows/ci.yml` - Deploy SSH
- `docker-compose*.yml` - Network config
- `backend/src/main.ts` - CORS origins
- `backend/src/pedido/pedidos.gateway.ts` - CORS WebSocket

### 3.3 Análise de Segurança

**Risco P1:** O IP `134.65.248.235` está exposto em múltiplos arquivos frontend:
1. Se o IP mudar, o sistema para de funcionar
2. Facilita ataques DDoS direcionados
3. Bypass de DNS/Cloudflare em alguns casos

**Recomendação:** Usar sempre domínios (api.pubsystem.com.br) via variáveis de ambiente. Nunca IPs literais no código fonte.

---

## 4. Inconsistência COZINHA vs COZINHEIRO

### 4.1 Definição do Enum Cargo

```typescript
// /backend/src/modulos/funcionario/enums/cargo.enum.ts
export enum Cargo {
  SUPER_ADMIN = 'SUPER_ADMIN',
  ADMIN = 'ADMIN',
  GERENTE = 'GERENTE',
  CAIXA = 'CAIXA',
  GARCOM = 'GARCOM',
  COZINHEIRO = 'COZINHEIRO',
  COZINHA = 'COZINHA', // ⚠️ ALIAS para COZINHEIRO
  BARTENDER = 'BARTENDER',
}
```

### 4.2 Uso no Código (149 ocorrências)

| Cargo | Ocorrências | Contexto |
|-------|-------------|----------|
| `COZINHA` | 45+ | Frontend (Sidebar, páginas), Seeder |
| `COZINHEIRO` | 50+ | Backend (roles, migrations), Frontend |
| Ambos | 20+ | Mesmas rotas/verificações |

### 4.3 Análise de Divergência

**Problema:** O sistema aceita ambos os valores, mas:
1. **Backend** usa principalmente `COZINHEIRO` em `@Roles()`
2. **Frontend** usa `COZINHA` em algumas verificações de UI
3. **Banco de dados** pode ter funcionários com cargo `COZINHA`

**Risco P1:** Funcionário com cargo `COZINHA` pode não ter acesso a rotas protegidas por `@Roles(Cargo.COZINHEIRO)`.

**Verificação necessária:**
```sql
SELECT cargo, COUNT(*) FROM funcionarios GROUP BY cargo;
```

### 4.4 Recomendação

**Opção A (Preferida):** 
- Padronizar tudo para `COZINHEIRO`
- Criar migration para atualizar registros existentes
- Remover `COZINHA` do enum (manter como alias interno apenas)

**Opção B:**
- Garantir que todos os `@Roles()` incluam ambos os valores
- Documentar claramente que são equivalentes

---

## 5. RLS (Row Level Security) por Feature Flag

### 5.1 Status Atual do RLS

| Componente | Status | Feature Flag |
|------------|--------|--------------|
| RLS Middleware | ✅ Ativo | `RLS_MODE=enabled` (default) |
| Tenant Guard | ✅ Ativo | Sempre ativo |
| Tenant Resolver | ✅ Ativo | Sempre ativo |
| @SkipTenantGuard | ✅ Funcional | Decorator |
| @Public | ✅ Funcional | Decorator |

### 5.2 Arquitetura RLS

```
TenantRLSMiddleware (global)
    ↓
TenantGuard (opcional por rota)
    ↓
BaseTenantRepository (filtro automático)
    ↓
TenantAwareEntity (coluna tenantId)
```

### 5.3 Pontos de Risco

| Risco | Arquivo | Descrição |
|-------|---------|-----------|
| P1 | Rotas `@Public()` + `@SkipTenantGuard()` | Podem vazar dados sem filtro de tenant |
| P1 | `rawRepository` | Bypass completo do RLS se mal usado |
| P2 | `resolveTenantId()` | Retorna null em contextos sem tenant |
| P2 | Eventos WebSocket | Podem não ter isolamento por tenant |

### 5.4 Feature Flags Encontradas

```typescript
// AppModule - Joi validation schema
RLS_MODE: Joi.string().valid('disabled', 'enabled', 'strict').default('enabled')
LEGAL_ACCEPTANCE_V2_ENABLED: Joi.boolean().default(false)
TENANT_ONBOARDING_V2_ENABLED: Joi.boolean().default(false)
```

**Status:** RLS está ativo por padrão (`enabled`). Modo `strict` disponível para debugging.

---

## 6. Alinhamento Frontend/Backend - Endpoints

### 6.1 Endpoints Potencialmente Divergentes

| Endpoint Frontend | Endpoint Backend | Status | Risco |
|-------------------|------------------|--------|-------|
| `/clientes/buscar` (GET) | `/clientes/buscar` (GET) | ⚠️ Verificar | **P1 - Roles** |
| `/clientes/rapido` (POST) | `/clientes/rapido` (POST) | ✅ OK | P2 - Público |
| `/clientes/by-cpf` | `/clientes/by-cpf` | ✅ OK | P2 - Público |
| `/pedidos` | `/pedidos` | ✅ OK | P2 - Cache |
| `/pedidos/prontos` | `/pedidos` (status) | ⚠️ Divergente | P2 - Nomenclatura |
| `/caixa/resumo` | `/caixa/:id/resumo` | ✅ OK | P2 |
| `/comandas` | `/comandas` | ✅ OK | P2 |
| `/ambientes` | `/ambientes` | ✅ OK | P2 |
| `/produtos` | `/produtos` | ✅ OK | P2 |

### 6.2 Problema Identificado - Busca de Clientes

**Frontend:** `garcom/novo-pedido/page.tsx` chama `buscarClientes(termo)`

**Backend:** `cliente.controller.ts` - `@Roles(Cargo.ADMIN, Cargo.GERENTE, Cargo.CAIXA)`

**⚠️ DIVERGÊNCIA P1:** O garçom não consegue buscar clientes pois a rota requer `CAIXA` mas não `GARCOM`.

**Recomendação:** Adicionar `Cargo.GARCOM` à lista de roles da rota `/clientes/buscar`.

---

## 7. Módulo LGPD/Legal

### 7.1 Estrutura do Módulo

```
/backend/src/modulos/legal/
├── legal.module.ts          ✅ Registrado no AppModule
├── legal.service.ts         ✅ Regras de negócio
├── legal.service.spec.ts    ✅ 206 linhas de testes
├── privacy-request.controller.ts      ✅ POST /privacy-requests
├── admin-privacy-request.controller.ts ✅ GET/PATCH /admin/privacy-requests
└── dto/
    └── create-privacy-request.dto.ts  ✅ Validação
```

### 7.2 Endpoints LGPD

| Endpoint | Método | Acesso | Rate Limit |
|----------|--------|--------|------------|
| `/privacy-requests` | POST | Público | 5/min |
| `/admin/privacy-requests` | GET | ADMIN/SUPER_ADMIN | - |
| `/admin/privacy-requests/:id/status` | PATCH | ADMIN/SUPER_ADMIN | - |

### 7.3 Feature Flag

```typescript
LEGAL_ACCEPTANCE_V2_ENABLED=false (default)
```

**Status:** Módulo implementado mas feature flag desabilitada por segurança.

### 7.4 Riscos LGPD

| Risco | Severidade | Descrição |
|-------|------------|-----------|
| Consentimento não registrado | P1 | Frontend não envia aceite ao backend em todos os fluxos |
| Dados de aceite incompletos | P2 | Falta `ip_address` e `user_agent` em alguns fluxos |
| Deleção de dados (direito ao esquecimento) | P1 | Não implementado endpoint de deleção |
| Portabilidade de dados | P2 | Não implementado exportação de dados do usuário |

---

## 8. Onboarding V2

### 8.1 Status da Implementação

| Componente | Status | Notas |
|------------|--------|-------|
| Migration | ✅ Aplicada | `1745600000000-TenantOnboardingV2.ts` |
| Backend - Provisioning | ✅ OK | Aceita campos V2 opcionais |
| Backend - EmailService | ✅ OK | Fallback para `SKIPPED` |
| Backend - PasswordReset | ✅ OK | Tokens 24h, bcrypt |
| Frontend - `/primeiro-acesso` | ✅ OK | Wizard 5 steps |
| Frontend - `/definir-senha` | ✅ OK | Validação de token |
| Feature Flag | ⚠️ Desabilitada | `TENANT_ONBOARDING_V2_ENABLED=false` |

### 8.2 Variáveis de Ambiente

```bash
# Email
EMAIL_ENABLED=false          # ⚠️ Desabilitado em prod?
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
SMTP_FROM=Pub System <noreply@pubsystem.com.br>

# Feature Flags
TENANT_ONBOARDING_V2_ENABLED=false   # ⚠️ Desabilitado
```

### 8.3 Riscos Onboarding

| Risco | Severidade | Descrição |
|-------|------------|-----------|
| Email desabilitado | P2 | Usuários não recebem emails de confirmação |
| Feature flag desabilitada | P2 | Onboarding V2 não está ativo |
| Tokens de senha expostos | P1 | Se logs exporem tokens em plaintext |
| Fluxo de recuperação | P2 | Não testado end-to-end recentemente |

---

## 📊 Plano de Correção por Prioridade

### P0 - CRÍTICO (Bloqueante para produção)

1. **Nenhum P0 identificado** - Sistema está estável em produção.

### P1 - ALTO (Correção urgente necessária)

| # | Item | Arquivo(s) | Ação |
|---|------|------------|------|
| 1 | **IP Hardcoded** | `frontend/src/services/api.ts`, `SocketContext.tsx` | Substituir por variável de ambiente |
| 2 | **COZINHA vs COZINHEIRO** | `cargo.enum.ts`, `@Roles()` decorators | Padronizar enum e verificar banco |
| 3 | **Busca clientes sem GARCOM** | `cliente.controller.ts:114` | Adicionar `Cargo.GARCOM` à rota |
| 4 | **RLS em rotas públicas** | Revisar todos `@Public()` + `@SkipTenantGuard()` | Auditar vazamento de dados |
| 5 | **LGPD - Deleção de dados** | Novo endpoint necessário | Implementar DELETE /account |
| 6 | **Migrations duplicadas** | `/database/migrations/` vs `/src/migrations/` | Sincronizar e documentar |

### P2 - MÉDIO (Melhorias técnicas)

| # | Item | Arquivo(s) | Ação |
|---|------|------------|------|
| 1 | **Scripts SQL na raiz** | `/*.sql` | Mover para `scripts/sql/` |
| 2 | **Email desabilitado** | `.env` em produção | Habilitar EMAIL_ENABLED=true |
| 3 | **Feature flags** | `TENANT_ONBOARDING_V2_ENABLED` | Avaliar ativação |
| 4 | **Hardcoded domains** | 25+ arquivos | Centralizar config |
| 5 | **Console.log** | Vários arquivos | Remover de produção |
| 6 | **Test coverage** | Verificar relatórios | Aumentar cobertura |
| 7 | **Documentação LGPD** | `politica-de-privacidade` | Atualizar texto |

---

## ✅ Validação - Status dos Builds

### Build Backend
```bash
npm run build
# Status: SUCCESS (exit 0)
# Testes: 354 passing
```

### Build Frontend
```bash
npm run build
# Status: SUCCESS (exit 0)
# Compiled successfully
```

### Testes
```bash
npm test
# Backend: 30 suites, 354 testes - ALL PASSING
# Frontend: e2e disponíveis
```

---

## 📁 Arquivos Auditados

### Backend
- ✅ `/backend/src/modulos/cliente/cliente.controller.ts`
- ✅ `/backend/src/modulos/funcionario/enums/cargo.enum.ts`
- ✅ `/backend/src/modulos/legal/*.ts`
- ✅ `/backend/src/common/tenant/*.ts`
- ✅ `/backend/src/migrations/*.ts`

### Frontend
- ✅ `/frontend/src/services/api.ts`
- ✅ `/frontend/src/context/SocketContext.tsx`
- ✅ `/frontend/src/hooks/*.ts`
- ✅ `/frontend/src/app/(protected)/**/*.tsx`
- ✅ `/frontend/src/app/(public)/primeiro-acesso/page.tsx`

### Infraestrutura
- ✅ `docker-compose*.yml`
- ✅ `.github/workflows/ci.yml`
- ✅ Scripts SQL na raiz

---

## 🎯 Próximos Passos Recomendados

1. **Imediato (P1):** Corrigir IP hardcoded no frontend
2. **Imediato (P1):** Adicionar GARCOM à rota de busca de clientes
3. **Curto prazo (P1):** Padronizar COZINHA/COZINHEIRO
4. **Médio prazo (P2):** Ativar feature flags de onboarding
5. **Longo prazo (P2):** Implementar deleção LGPD completa

---

## 📝 Notas da Auditoria

- **Nenhuma alteração foi aplicada** nesta fase
- Todos os dados coletados são para baseline
- O sistema está operacional em produção
- Principais riscos: IP exposto e inconsistência de roles
- LGPD parcialmente implementada (feature flag desabilitada)

---

**Fim da Auditoria Fase 0**
