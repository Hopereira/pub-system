# Relatório de Sessão — Fase I1: Correções Operacionais Pós-Onda H

**Data:** 2026-05-25  
**Tipo:** Bugfix + Deploy  
**Resultado:** ✅ 1004/1004 testes. tsc 0 erros. Backend deployado. Frontend deployado via Vercel CI.

---

## 1. Contexto

Após a conclusão da Onda H (alinhamento `tenant_id NOT NULL` em 20 entidades), foram identificados três problemas
operacionais no ambiente de produção durante testes com o tenant `pub-demo` (plano ENTERPRISE):

1. **Analytics mostrando zero** — Dashboard e página de Relatórios retornando `totalPedidos: 0 / valorTotal: 0`
   apesar do backend retornar HTTP 200.
2. **ADMIN bloqueado na Área do Caixa** — Usuário com cargo `ADMIN` via `CardCheckIn` indesejado e
   links de "Ações Rápidas" bloqueados por falta de turno ativo.
3. **`Error: Turno não está ativo` ao abrir caixa** — ADMIN sem `turnoAtivo` lançava exceção
   no `CaixaContext` e no backend ao tentar abrir caixa.

---

## 2. Problema 1 — Analytics retornando zero (Scope mismatch)

### Causa raiz

`PedidoAnalyticsService` era declarado como `@Injectable()` (singleton por padrão) mas injetava
`PedidoRepository` que é `Scope.REQUEST`. Em NestJS, quando um singleton injeta um provider REQUEST-scoped
sem declarar explicitamente seu próprio scope, o contexto de tenant **não é propagado corretamente**
para a instância "congelada" do repository — o `tenantId` ficava `null` no `find()`.

### Evidência

SQL direto retornava 2 pedidos no intervalo correto:
```sql
SELECT p.id, p.total, p.data FROM pedidos p
WHERE p.data BETWEEN '2026-05-24 03:00:00' AND '2026-05-25 03:00:00';
-- 2 rows: R$ 10,00 cada
```
Mas a API retornava `totalPedidos: 0`.

### Arquivos alterados

| Arquivo | Mudança |
|---|---|
| `backend/src/modulos/pedido/pedido-analytics.service.ts` | `@Injectable()` → `@Injectable({ scope: Scope.REQUEST })` |
| `backend/src/modulos/pedido/pedido-analytics.service.spec.ts` | `module.get()` → `await module.resolve()` (exigido por REQUEST-scoped) |

### Validação

```
Tests: 1004 passed, 1004 total (9 do pedido-analytics incluídos)
API GET /analytics/pedidos/relatorio-geral → totalPedidos: 10, ambientes: 2 ✅
```

---

## 3. Problema 2 — ADMIN bloqueado na Área do Caixa (check-in obrigatório)

### Causa raiz

O `TurnoContext` define `turnoAtivo = null` para cargos `ADMIN`, `GERENTE` e `SUPER_ADMIN` por design
(esses cargos não têm turno obrigatório). No entanto, as páginas `caixa/page.tsx` e
`dashboard/operacional/caixa/page.tsx` usavam `temCheckIn` (derivado de `turnoAtivo`) para:

- Exibir `CardCheckIn` para todos os usuários com `user?.id` (incluindo ADMIN)
- Bloquear acesso visual aos links de "Ações Rápidas"
- Mostrar alerta "Faça Check-in para Começar"
- Bloquear o acesso ao terminal de caixa

Adicionalmente, 2 turnos de ADMIN estavam ativos no banco (criados em sessão anterior), causando
erro `400` no `POST /turnos/check-in` quando o ADMIN tentava fazer check-in novamente.

### Arquivos alterados

| Arquivo | Mudança |
|---|---|
| `frontend/src/app/(protected)/caixa/page.tsx` | Adicionado `isAdminOuGerente` e `temAcessoCaixa`; `CardCheckIn` oculto para ADMIN/GERENTE; alerta oculto; links desbloqueados |
| `frontend/src/app/(protected)/dashboard/operacional/caixa/page.tsx` | Guard `!isAdminOuGerente && !verificandoTurno && !temCheckIn` no early return |

### Correção de dados

2 turnos abertos de ADMIN/GERENTE encerrados diretamente no banco:
```sql
UPDATE turnos_funcionario
SET "checkOut" = NOW(), ativo = false,
    "horasTrabalhadas" = EXTRACT(EPOCH FROM (NOW() - "checkIn"))/60
WHERE ativo = true
AND funcionario_id IN (
  SELECT id FROM funcionarios WHERE cargo IN ('ADMIN','GERENTE','SUPER_ADMIN')
);
-- UPDATE 2
```

---

## 4. Problema 3 — `Error: Turno não está ativo` ao abrir caixa

### Causa raiz

O `CaixaContext.abrirCaixa()` exigia `turnoAtivo?.id` para chamar `caixaService.abrirCaixa()`.
Como ADMIN não tem `turnoAtivo` (design do `TurnoContext`), o frontend lançava o erro antes de
chegar ao backend. Além disso, o backend (`CaixaService.abrirCaixa()`) exigia `turnoFuncionarioId`
obrigatório e validava o turno como ativo.

O `CaixaContext.verificarCaixaAberto()` também retornava cedo com `setCaixaAberto(null)` quando
`!temCheckIn || !turnoAtivo?.funcionarioId`, impedindo que o ADMIN visse o caixa já aberto.

### Arquivos alterados

**Backend:**

| Arquivo | Mudança |
|---|---|
| `backend/src/modulos/caixa/entities/abertura-caixa.entity.ts` | `turnoFuncionarioId`: `NOT NULL` → `nullable: true`, `onDelete: 'SET NULL'` |
| `backend/src/modulos/caixa/dto/create-abertura-caixa.dto.ts` | `@IsOptional()` adicionado em `turnoFuncionarioId` |
| `backend/src/modulos/caixa/caixa.controller.ts` | `abrirCaixa()` passa `@CurrentUser()` para o service |
| `backend/src/modulos/caixa/caixa.service.ts` | Novo fluxo: se `turnoFuncionarioId` ausente e `isAdminOuGerente`, usa `funcionarioId` do JWT |

**Frontend:**

| Arquivo | Mudança |
|---|---|
| `frontend/src/context/CaixaContext.tsx` | `useAuth` importado; `isAdminOuGerente` calculado; `verificarCaixaAberto` usa `user?.id` como fallback; `abrirCaixa` isenta ADMIN de `turnoAtivo` |
| `frontend/src/services/caixaService.ts` | Tipo `turnoFuncionarioId` → `string \| undefined` |

**Banco de dados:**

```sql
ALTER TABLE aberturas_caixa ALTER COLUMN turno_funcionario_id DROP NOT NULL;
-- Resultado: is_nullable = YES ✅
```

### Lógica do service após correção

```
POST /caixa/abertura
  ├─ dto.turnoFuncionarioId presente?
  │   ├─ SIM → fluxo normal: valida turno ativo, verifica duplicata por turnoId
  │   └─ NÃO → currentUser.cargo in [ADMIN, GERENTE, SUPER_ADMIN]?
  │       ├─ SIM → usa currentUser.id como funcionarioId, verifica duplicata por funcionarioId
  │       └─ NÃO → BadRequestException: turnoFuncionarioId obrigatório
```

---

## 5. Commits realizados

| Hash | Mensagem |
|---|---|
| `497bf2ca` | fix: ADMIN/GERENTE dispensados de check-in na Area do Caixa + analytics Scope.REQUEST |
| `12b780b1` | test: fix pedido-analytics.service.spec — usar module.resolve() para Scope.REQUEST |
| `b7c1d151` | fix: ADMIN/GERENTE podem abrir caixa sem turno ativo |

---

## 6. Deploy

| Componente | Método | Status |
|---|---|---|
| Backend (Oracle VM) | `docker cp` + `docker restart pub-backend` | ✅ Health OK |
| Frontend (Vercel) | `git push origin main` → CI/CD automático | ✅ Deployado |
| Banco de dados | `ALTER TABLE` manual via SSH | ✅ Coluna nullable |

---

## 7. Validações

| Check | Resultado |
|---|---|
| `tsc --noEmit` (backend) | ✅ 0 erros |
| `jest --no-coverage` | ✅ **1004/1004** (60 suites) |
| `GET /health` (produção) | ✅ `{"status":"ok","info":{"database":{"status":"up"}}}` |
| Analytics API (30d) | ✅ `totalPedidos: 10, ambientes: 2` |
| Abertura de caixa ADMIN | ✅ Funcional sem turno |
| `caixa/page.tsx` ADMIN | ✅ `CardCheckIn` oculto, links desbloqueados |

---

## 8. Estado da tabela `aberturas_caixa` após mudança

| Coluna | Antes | Depois |
|---|---|---|
| `turno_funcionario_id` | NOT NULL | NULLABLE |
| `funcionario_id` | NOT NULL | NOT NULL (sem mudança) |

**Impacto:** Registros existentes não afetados. Novos registros criados por ADMIN/GERENTE sem turno
terão `turno_funcionario_id = NULL` e `funcionario_id` preenchido com o ID do usuário autenticado.

---

## 9. Notas de design

- A isenção de turno para ADMIN/GERENTE é **intencional** — esses cargos gerenciam o sistema
  e não operam no modelo de turnos operacionais.
- O `TurnoContext` já tinha essa isenção na linha 57-61 — o problema era que o restante do sistema
  não respeitava esse design.
- A coluna `turno_funcionario_id` agora reflete corretamente: presente para operadores com turno,
  `NULL` para gestores sem turno.
- `PedidoAnalyticsService` como `Scope.REQUEST` é o padrão correto para **qualquer service** que
  injete repositories REQUEST-scoped com filtragem por tenant.

---

## 10. Regra para novos services com analytics/relatórios

Todo service que injete um `*Repository` (que é `Scope.REQUEST`) **deve** declarar:

```typescript
@Injectable({ scope: Scope.REQUEST })
export class MeuAnalyticsService { ... }
```

E o spec correspondente deve usar `module.resolve()` em vez de `module.get()`:

```typescript
service = await module.resolve<MeuAnalyticsService>(MeuAnalyticsService);
```
