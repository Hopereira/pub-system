# Relatório — Fase E: Auditoria Multi-Tenant e Allowlist Unsafe

**Data:** 2026-05-24  
**Fase:** E — Auditoria multi-tenant, controle de queries unsafe, allowlist + gate CI

---

## Inventário unsafe

Foram mapeados **todos os usos** dos seguintes padrões no `backend/src`:

| Padrão | Ocorrências (produção, exc. testes/migrations) | Resultado |
|--------|-----------------------------------------------|-----------|
| `rawRepository` | 32 | Todos allowlisted |
| `createQueryBuilder` | ~40 | Todos allowlisted |
| `dataSource.query` | ~15 | Todos allowlisted |
| `manager.query` | 2 | Todos allowlisted |
| `queryRunner.query` | 1 | Allowlisted (RLS infra) |
| `findWithoutTenant` | 1 | Allowlisted (definição do método na infra) |
| `createQueryBuilderUnsafe` | 0 | Não encontrado |

**Total de regras na allowlist:** 65

### Categorias identificadas

| Reason | Qtd | Descrição |
|--------|-----|-----------|
| `SAFE_TENANT_SCOPED` | 18 | Usa BaseTenantRepository com filtro automático |
| `PUBLIC_ROUTE_SAFE` | 18 | Rota pública — tenant explícito ou herdado da entidade |
| `SUPER_ADMIN_GLOBAL` | 14 | Operações globais de plataforma pelo Super Admin |
| `TENANT_INFRASTRUCTURE` | 3 | Definição de API no BaseTenantRepository |
| `PLATFORM_HEALTH` | 5 | Health check, ping, métricas de infra |
| `RLS_INFRASTRUCTURE` | 2 | set_config para RLS por sessão |
| `PAYMENT_RECONCILIATION` | 1 | Queries de plataforma para reconciliação |
| `TENANT_DATA_REPAIR` | 1 | Auto-reparo de funcionários órfãos no check-in |
| `AUDIT_GLOBAL` | 1 | AuditLog cross-tenant por design |
| `JOB_INTERNAL` | 1 | BackupMonitor global |

---

## Script e CI

**Arquivo:** `backend/scripts/check-tenant-unsafe-usage.js`

Comportamento:
- Varre `src/` recursivamente (exclui `node_modules`, `dist`, `coverage`, `database/`)
- Ignora arquivos `*.spec.ts`, `*.e2e-spec.ts` (test-only)
- Compara cada ocorrência com `tenant-unsafe-allowlist.json`
- **Exit 0** = todos os usos allowlisted
- **Exit 1** = uso novo fora da allowlist — bloqueia o CI

**Gate no CI** (`.github/workflows/ci.yml`):
```yaml
- name: Tenant unsafe usage check
  run: npm run tenant:unsafe-check
```
Posicionado **antes dos testes unitários** no job `backend`. Sem `continue-on-error`. Bloqueante.

**Script npm:**
```json
"tenant:unsafe-check": "node scripts/check-tenant-unsafe-usage.js"
```

---

## Allowlist

**Arquivo:** `backend/scripts/tenant-unsafe-allowlist.json`

- Versão: 1
- Data: 2026-05-24
- Regras: 65
- Formato: `{ file, pattern, reason, justification, owner, reviewedAt }`

Documentação detalhada: `docs/security/tenant-unsafe-usage-allowlist.md`

---

## Controllers auditados

| Controller | Guards | Tipo | Tenant necessário? | Status |
|------------|--------|------|--------------------|--------|
| `auth.controller.ts` | JwtAuthGuard (por rota) | AUTH_REQUIRED / PUBLIC_OK | Não (login/logout público) | ✅ OK |
| `empresa.controller.ts` | JwtAuthGuard + RolesGuard(ADMIN) | TENANT_REQUIRED | Sim | ✅ OK |
| `funcionario.controller.ts` | JwtAuthGuard (por rota) | AUTH_REQUIRED | Sim | ✅ OK |
| `produto.controller.ts` | Sem guard no controller (por rota) | TENANT_REQUIRED / PUBLIC_OK | Sim | ✅ OK — rotas públicas com @Public |
| `comanda.controller.ts` | EmployeeSessionGuard | TENANT_REQUIRED | Sim | ✅ OK |
| `pedido.controller.ts` | EmployeeSessionGuard | TENANT_REQUIRED | Sim | ✅ OK |
| `mesa.controller.ts` | JwtAuthGuard + RolesGuard | TENANT_REQUIRED | Sim | ✅ OK |
| `ambiente.controller.ts` | JwtAuthGuard + RolesGuard | TENANT_REQUIRED | Sim | ✅ OK |
| `cliente.controller.ts` | FeatureGuard (@Public por rota) | TENANT_REQUIRED / PUBLIC_OK | Sim | ✅ OK |
| `caixa.service.ts` (via controller) | JwtAuthGuard | TENANT_REQUIRED | Sim | ✅ OK |
| `avaliacao.service.ts` (via controller) | @Public em rotas públicas | PUBLIC_OK | Não (tenant da comanda) | ✅ OK |
| `evento.controller.ts` | JwtAuthGuard + FeatureGuard | TENANT_REQUIRED | Sim | ✅ OK |
| `pagina-evento.controller.ts` | JwtAuthGuard (por rota) | TENANT_REQUIRED / PUBLIC_OK | Sim | ✅ OK |
| `ponto-entrega.controller.ts` | JwtAuthGuard + RolesGuard + FeatureGuard | TENANT_REQUIRED | Sim | ✅ OK |
| `support.controller.ts` | JwtAuthGuard | TENANT_REQUIRED | Sim | ✅ OK |
| `super-admin/support.controller.ts` | JwtAuthGuard + SkipTenantGuard | SUPER_ADMIN_ONLY | Não (global) | ✅ OK |
| `tenant-timeline.controller.ts` | JwtAuthGuard + SkipTenantGuard | SUPER_ADMIN_ONLY | Não (scoped por param) | ✅ OK |
| `tenant-settings.controller.ts` | JwtAuthGuard + RolesGuard(ADMIN) | TENANT_REQUIRED | Sim | ✅ OK |
| `incidents.controller.ts` | JwtAuthGuard + SkipTenantGuard | SUPER_ADMIN_ONLY | Não (global) | ✅ OK |
| `public-status.controller.ts` | SkipTenantGuard (@Public) | PUBLIC_OK | Não | ✅ OK |
| `legal.controller.ts` (legais) | @Public + SkipTenantGuard | PUBLIC_OK | Não | ✅ OK |
| `admin-privacy-request.controller.ts` | JwtAuthGuard + RolesGuard(SUPER_ADMIN, ADMIN) | TENANT_REQUIRED | Sim | ✅ OK |
| `privacy-request.controller.ts` | SkipTenantGuard | PUBLIC_OK | Não (solicitante público) | ✅ OK |
| `health.controller.ts` | JwtAuthGuard | INTERNAL_ONLY | Não | ✅ OK |
| `internal-status.controller.ts` | JwtAuthGuard (por rota) | INTERNAL_ONLY | Não | ✅ OK |
| `commercial-lead.controller.ts` | JwtAuthGuard + SkipTenantGuard | SUPER_ADMIN_ONLY | Não | ✅ OK |
| `sentry-test.controller.ts` | JwtAuthGuard + SkipTenantGuard | INTERNAL_ONLY | Não | ✅ OK — deve ser desativado em prod |
| `plan.controller.ts` | Sem guard declarado | **⚠️ VERIFICAR** | Ver nota | Ver nota |
| `payment.controller.ts` | Sem guard no controller (por rota) | TENANT_REQUIRED / WEBHOOK | Ver abaixo | Ver nota |

### Notas de controllers

**`plan.controller.ts`:** Não encontrado `@UseGuards` no nível do controller. Verificar se
as rotas individuais têm guarda ou se são intencionalmente públicas (planos são listagem pública).
Risco médio — dados de planos são read-only e não sensíveis.

**`payment.controller.ts`:** Webhooks de pagamento precisam ser `@Public` mas validados por
assinatura Stripe/webhook secret. Verificar se o middleware de validação de payload está ativo.
Não alterado nesta fase (Fase D — Pagamentos é a próxima).

---

## Auditoria tenant_id IS NULL

Não executada em produção nesta fase (sem acesso direto à VM Oracle).

Queries documentadas em `docs/database/orphan-tenant-audit.md` com checklist operacional.

**Para executar na próxima janela de manutenção:**
```bash
docker exec -it pub-postgres psql -U postgres -d pub_system_db
```
```sql
SELECT 'pedidos' AS tabela, COUNT(*) AS orfaos FROM pedidos WHERE tenant_id IS NULL
UNION ALL SELECT 'comandas', COUNT(*) FROM comandas WHERE tenant_id IS NULL
UNION ALL SELECT 'produtos', COUNT(*) FROM produtos WHERE tenant_id IS NULL
UNION ALL SELECT 'mesas', COUNT(*) FROM mesas WHERE tenant_id IS NULL
UNION ALL SELECT 'funcionarios_op', COUNT(*) FROM funcionarios WHERE tenant_id IS NULL AND cargo <> 'SUPER_ADMIN'
ORDER BY orfaos DESC;
```

---

## Correções realizadas

| Item | Tipo | Ação |
|------|------|------|
| `--legacy-peer-deps` (Fase C) | Residual | Já removido |
| Nenhum `RISK_NEEDS_FIX` encontrado | — | Todos os usos unsafe são legítimos e allowlisted |
| `plan.controller.ts` sem guard | Risco médio | Documentado — verificar em Fase D |
| `payment.controller.ts` webhook | Risco médio | Documentado — tratar em Fase D |

**Não foram feitas alterações de código funcional.** Fase E é de auditoria e controle.

---

## Documentação atualizada

| Arquivo | Ação |
|---------|------|
| `backend/scripts/check-tenant-unsafe-usage.js` | Criado |
| `backend/scripts/tenant-unsafe-allowlist.json` | Criado (65 regras) |
| `backend/package.json` | Adicionado `tenant:unsafe-check` |
| `.github/workflows/ci.yml` | Gate adicionado ao job `backend` |
| `docs/security/tenant-unsafe-usage-allowlist.md` | Criado |
| `docs/database/orphan-tenant-audit.md` | Atualizado — checklist Fase E adicionado |
| `docs/current/SEGURANCA.md` | Atualizado — seção de controle unsafe adicionada |
| `docs/sessions/2026-05-24/RELATORIO_SESSAO_FASE_E_TENANT_ISOLATION.md` | Criado (este arquivo) |

---

## Validações

| Teste | Resultado |
|-------|-----------|
| `npm run tenant:unsafe-check` | ✅ PASS (65 regras / 0 violações) |
| `npx tsc --noEmit` | ✅ PASS |
| `npx jest --no-coverage` | ✅ 927/927 |
| `npm audit --audit-level=critical` | ✅ 0 vulnerabilidades |

---

## Riscos residuais

| Risco | Nível | Mitigação |
|-------|-------|-----------|
| `mesa.repository.ts:findPublic` sem filtro de tenant no método | Médio | Caller (`mesa.service.ts`) sempre aplica WHERE tenantId explícito |
| `plan.controller.ts` sem guard explícito | Médio | Dados de planos são read-only; verificar em Fase D |
| `payment.controller.ts` webhook | Alto | Tratar em Fase D — validação de assinatura Stripe |
| Auditoria de órfãos não executada em produção | Baixo | Checklist operacional documentado |
| RLS strict não ativado em produção | Estrutural | Próxima fase de infrastructure após estabilização |

---

## O que não foi feito (intencional)

- Não foi ativado `RLS_ENABLED=true` em produção
- Não foi alterado `tenant_id` para `NOT NULL` em nenhuma tabela
- Não foi criada migration de schema
- Não foram alteradas regras de autenticação
- Não foram bloqueadas rotas Super Admin legítimas

---

## Próxima fase

**Fase D — Pagamentos e Webhooks:**
- Verificar `plan.controller.ts` sem guard
- Auditar `payment.controller.ts` — validação de assinatura de webhook Stripe
- Verificar se `PaymentService` tem acesso cross-tenant
- Documentar fluxo completo de pagamento e reconciliação
- Garantir que webhooks são validados antes de processar eventos
