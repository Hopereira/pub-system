# Tenant Unsafe Usage Allowlist

## Objetivo

Controlar usos intencionais de queries que escapam do filtro automático de tenant
(`BaseTenantRepository`). Todo novo uso fora desta allowlist **falha no CI**.

## Métodos monitorados pelo script

| Padrão | Descrição |
|--------|-----------|
| `createQueryBuilderUnsafe` | QueryBuilder sem filtro de tenant |
| `findWithoutTenant` | Find sem filtro de tenant |
| `.rawRepository` | Acesso direto ao repositório TypeORM sem tenant |
| `dataSource.query` | Query SQL raw via DataSource |
| `manager.query` | Query SQL raw via EntityManager |
| `repository.query` | Query SQL raw via Repository |
| `queryRunner.query` | Query SQL raw via QueryRunner |
| `.createQueryBuilder` | QueryBuilder (coberto pelo BaseTenantRepository, mas monitorado) |

## Política

1. **Todo uso novo** fora da allowlist gera exit code 1 no CI e bloqueia o merge.
2. **Arquivos de teste** (`*.spec.ts`, `*.e2e-spec.ts`) são ignorados — test-only por categoria.
3. **Migrations** (`src/database/`) são ignoradas — schema-level sem tenant context.
4. **`BaseTenantRepository`** é permitido como infraestrutura — é a definição, não o uso.

## Categorias de reason permitidas

| Reason | Descrição |
|--------|-----------|
| `TENANT_INFRASTRUCTURE` | Definição de API no repositório base — não é um uso |
| `SAFE_TENANT_SCOPED` | Uso via BaseTenantRepository com filtro automático, ou filtro explícito garantido |
| `PUBLIC_ROUTE_SAFE` | Rota pública sem JWT; tenant herdado da entidade ou filtro explícito |
| `SUPER_ADMIN_GLOBAL` | Operação intencional de plataforma pelo Super Admin |
| `PLATFORM_HEALTH` | Health check, métricas de infra, ping de banco |
| `RLS_INFRASTRUCTURE` | Infraestrutura de Row Level Security |
| `PAYMENT_RECONCILIATION` | Reconciliação de pagamentos (operação global) |
| `TENANT_DATA_REPAIR` | Auto-reparo de dados órfãos (turno check-in) |
| `AUDIT_GLOBAL` | Log de auditoria cross-tenant por design |

## Arquivo de allowlist

`backend/scripts/tenant-unsafe-allowlist.json`

## Como adicionar uma nova exceção

1. Verificar se o uso é realmente necessário (consultar arquitetura de tenant).
2. Adicionar entrada no JSON com todos os campos obrigatórios:
   ```json
   {
     "file": "src/modulos/meu-modulo/meu.service.ts",
     "pattern": "rawRepository",
     "reason": "PUBLIC_ROUTE_SAFE",
     "justification": "Descrição detalhada do por quê é seguro.",
     "owner": "backend",
     "reviewedAt": "YYYY-MM-DD"
   }
   ```
3. Rodar `npm run tenant:unsafe-check` — deve passar com PASS.
4. Incluir no PR a justificativa para revisão.

## Como rodar localmente

```bash
cd backend
npm run tenant:unsafe-check
```

## Inventário resumido (65 regras — 2026-05-24)

| Categoria | Qtd | Exemplos |
|-----------|-----|---------|
| `TENANT_INFRASTRUCTURE` | 3 | `BaseTenantRepository`, `TenantResolverService` |
| `SAFE_TENANT_SCOPED` | 18 | analytics, caixa, turno, auth, funcionario |
| `PUBLIC_ROUTE_SAFE` | 18 | avaliacao, cliente, comanda, evento, mesa, ponto-entrega, produto, pedido |
| `SUPER_ADMIN_GLOBAL` | 14 | super-admin.service, audit, support, incidents, trial-lifecycle |
| `PLATFORM_HEALTH` | 5 | health controller, incidents health, legal, RLS check |
| `RLS_INFRASTRUCTURE` | 2 | tenant-rls.subscriber, tenant-rls.middleware |
| `PAYMENT_RECONCILIATION` | 1 | payment-reconciliation.service |
| `TENANT_DATA_REPAIR` | 1 | turno.service check-in |
| `AUDIT_GLOBAL` | 1 | audit.service |
| `JOB_INTERNAL` | 1 | backup-monitor.service |
| `TENANT_DELETION` | 1 | tenant-deletion.service (SUPER_ADMIN_GLOBAL) |

## Riscos residuais documentados

### `turno.service.ts` — TENANT_DATA_REPAIR

O check-in de funcionários usa `rawRepository` para detectar funcionários com `tenantId=null`
e corrigir automaticamente. Este é o único ponto de auto-reparo de dados e foi mantido
intencionalmente. A correção só ocorre quando o funcionário não existe com filtro de tenant
(proteção por fallback).

### `mesa.repository.ts:findPublic`

`findPublic()` não tem filtro de tenant no método — é responsabilidade do caller aplicar o
filtro. `mesa.service.ts` aplica `WHERE tenantId` explicitamente antes de chamar.
Risco: se um novo caller chamar `findPublic()` sem filtro de tenant.
Mitigação: o script detectaria apenas o uso de `rawRepository` no repositório — o caller
também deve ter entrada na allowlist.

## Próxima revisão sugerida

- Quando RLS strict for ativado em produção: reavaliar usos de `PUBLIC_ROUTE_SAFE` que
  não passam tenantId explícito.
- `mesa.repository.ts:findPublic` — considerar exigir tenantId como parâmetro obrigatório.
- `funcionario.repository.ts:findByEmailAndTenantForAuth` — candidato a migrar para query
  com repositório base após refactoring do fluxo de autenticação.
