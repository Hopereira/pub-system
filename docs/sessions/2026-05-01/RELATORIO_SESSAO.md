# Relatório de Sessão — 2026-05-01

## Objetivo / Situação Inicial

Dois problemas críticos identificados e corrigidos:

1. **Sidebar "Agenda de Eventos"** aparecia desbloqueada para tenant FREE (feature `EVENTOS` incorretamente presente no plano FREE na tabela `plans` do banco)
2. **Vazamento de dados multi-tenant (P0)** na página `/caixa/clientes` — dados de clientes de **outros tenants** sendo exibidos

---

## Diagnóstico

### Problema 1 — Sidebar EVENTOS desbloqueada no plano FREE

**Root cause:** A tabela `plans` no banco de produção (Oracle VM) tinha sido populada com valores incorretos. O plano `FREE` continha `eventos` e `clientes` nas features, contrariando o `PLAN_FEATURES` hardcoded em `plan-features.service.ts`.

**Evidência:**
```
FREE (banco, errado): pedidos, comandas, mesas, produtos, funcionarios, turnos, clientes, eventos, cardapio_digital
FREE (correto):       pedidos, comandas, mesas, produtos, funcionarios, cardapio_digital, turnos, avaliacoes
```

**Fix:** UPDATE direto no banco via SSH + base64 (para evitar escaping no PowerShell):
```sql
UPDATE plans
SET features = cast($f$["pedidos","comandas","mesas","produtos","funcionarios","cardapio_digital","turnos","avaliacoes"]$f$ as jsonb)
WHERE code = $c$FREE$c$;
```

---

### Problema 2 — Vazamento de dados multi-tenant em `/caixa/clientes`

**Root cause:** Três vetores simultâneos:

| # | Onde | Problema |
|---|------|----------|
| 1 | `frontend/caixa/clientes/page.tsx` | Dados **placeholder hardcoded** (`João Silva`, `Maria Santos`, `Pedro Oliveira`) sempre exibidos — simulava vazamento real |
| 2 | `backend GET /clientes/buscar` | Rota marcada `@Public()` + `rawRepository.createQueryBuilder` **sem `WHERE tenantId`** → retornava clientes de todos os tenants |
| 3 | `frontend buscarClientes()` | Usava `publicApi` (sem JWT/cookie) para chamar o endpoint — agravava #2 |

---

## Documentação Consultada

- `.windsurf/workflows/protocolo.md` — checklist P0/P1/P2
- `.windsurf/workflows/regra-de-ouro.md` — regras multi-tenant e garçom
- `backend/src/modulos/cliente/cliente.service.ts` — lógica buscar()
- `backend/src/modulos/cliente/cliente.controller.ts` — decoradores de rota
- `backend/src/modulos/cliente/cliente.repository.ts` — rawRepository vs tenant
- `backend/src/common/tenant/repositories/base-tenant.repository.ts` — createQueryBuilder com filtro

---

## Arquivos Modificados

| Arquivo | Tipo | Justificativa |
|---------|------|---------------|
| `backend/src/modulos/cliente/cliente.controller.ts` | fix | Removido `@Public()` de `GET /clientes/buscar`; adicionado `JwtAuthGuard + RolesGuard (ADMIN/GERENTE/CAIXA)` |
| `backend/src/modulos/cliente/cliente.service.ts` | fix | `buscar()` trocou `rawRepository` por `clienteRepository.findOne` e `createQueryBuilder` (com filtro de tenant automático) |
| `backend/src/modulos/cliente/cliente.service.spec.ts` | test | Mocks atualizados: `mockRawRepository` → `mockClienteRepository`; `.where()` → `.andWhere()` |
| `frontend/src/services/clienteService.ts` | fix | `buscarClientes()` trocou `publicApi` por `api` (autenticada com JWT) |
| `frontend/src/services/__tests__/clienteService.test.ts` | test | Teste atualiza asserção para `api` (era `publicApi`) |
| `frontend/src/app/(protected)/caixa/clientes/page.tsx` | fix | Removidos dados placeholder hardcoded de outros tenants |
| Banco `plans` (produção) | fix | UPDATE: features do plano FREE corrigidas (removidos `eventos` e `clientes`) |

---

## Testes Realizados

| Teste | Resultado |
|-------|-----------|
| CI/CD — `fix(P0)` commit `f1b23ac` | ❌ 4 falhas (mocks desatualizados) |
| CI/CD — `test:` commit `647bc3d` | ✅ 344/344 passing |
| Banco `plans` FREE após UPDATE | ✅ `["pedidos","comandas","mesas","produtos","funcionarios","cardapio_digital","turnos","avaliacoes"]` |

---

## Commits da Sessão

| Hash | Mensagem |
|------|----------|
| `f1b23ac` | `fix(P0): corrigir vazamento de dados multi-tenant no modulo cliente` |
| `647bc3d` | `test: corrigir mocks do buscar() apos refactor para filtro de tenant` |

---

## Estado Final

- ✅ Plano FREE não inclui `eventos` nem `clientes` — Sidebar mostra "Agenda de Eventos" bloqueada
- ✅ `GET /clientes/buscar` requer autenticação e filtra por `tenantId` automaticamente
- ✅ Frontend `buscarClientes()` envia JWT (filtro de tenant via interceptor)
- ✅ Página `/caixa/clientes` sem dados hardcoded
- ✅ 344 testes passando no CI

---

## Risco Residual / Próximas Ações

- ⚠️ Verificar se outros endpoints `@Public()` usam `BaseTenantRepository` sem `rawRepository` (auditoria completa)
- ⚠️ Adicionar teste de integração multi-tenant para `GET /clientes/buscar` confirmando isolamento
- ⚠️ Seed do banco deve refletir o `PLAN_FEATURES` hardcoded — revisar `DatabaseSeedService` para garantir consistência
