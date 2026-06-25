# Relatório Sprint 2.1 — Segurança do AuditController (D2)

**Data:** 2026-06-19  
**Origem:** Divergência D2 identificada no `RELATORIO_SPRINT_2_0_CAPABILITIES.md`  
**Tipo:** Correção de segurança — RBAC  
**Status:** ✅ CONCLUÍDO

---

## 1. Estado Anterior

O `AuditController` era protegido **somente por `JwtAuthGuard`**:

```typescript
// ANTES (vulnerável)
@ApiTags('Auditoria')
@Controller('audit')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class AuditController {
```

Nenhum `RolesGuard` aplicado. Nenhum `@Roles(...)` declarado.  
Qualquer funcionário com token JWT válido tinha acesso a todos os endpoints.

---

## 2. Auditoria — Endpoints Encontrados

Controller: `backend/src/modulos/audit/audit.controller.ts`  
Repositório: `AuditLogRepository extends BaseTenantRepository<AuditLog>`

| Endpoint | Método | Scoped? | Descrição |
|---|---|:---:|---|
| `GET /audit` | `findAll` | ✅ tenant | Lista todos os registros de auditoria com filtros |
| `GET /audit/entity/:name/:id` | `getEntityHistory` | ✅ tenant | Histórico de alterações de uma entidade |
| `GET /audit/user/:funcionarioId` | `getUserActivity` | ✅ tenant | Atividades de qualquer funcionário |
| `GET /audit/report` | `generateReport` | ✅ tenant | Exporta relatório completo (até 10.000 registros) |
| `GET /audit/statistics` | `getStatistics` | ✅ tenant | Estatísticas de ações, entidades, top usuários |
| `GET /audit/failed-logins` | `getFailedLogins` | ✅ tenant | IPs, emails e horários de logins falhados |

**Isolamento de tenant:** O `AuditLogRepository.createQueryBuilder` aplica automaticamente `WHERE tenantId = ?` do contexto JWT — nenhum vazamento cross-tenant.

**Controllers Super Admin (não alterados):**
- `super-admin-audit.controller.ts` — `GET /super-admin/audit-logs` — protegido por verificação interna `user.cargo === 'SUPER_ADMIN'`
- `super-admin-tenant-audit.controller.ts` — `GET /super-admin/tenants/:id/audit-logs` — idem

---

## 3. Confirmação da Vulnerabilidade

**VULNERABILIDADE CONFIRMADA — SIM**

**Justificativa:**  
Apesar do isolamento de tenant estar funcionando (GARCOM não vê logs de outro bar), a ausência de `@Roles` permitia que **qualquer funcionário autenticado** de um tenant acessasse logs sensíveis **do próprio tenant**, incluindo:

- `GET /audit/failed-logins` → endereços IP, emails e horários de tentativas de invasão
- `GET /audit/report` → exportação de todo o histórico de ações administrativas (até 10.000 registros)
- `GET /audit/user/:funcionarioId` → atividades de qualquer colega, inclusive do ADMIN
- `GET /audit/statistics` → ranking de ações por usuário

**Cargos vulneráveis confirmados:**
- `GARCOM` → **conseguia acessar** auditoria
- `COZINHEIRO` → **conseguia acessar** auditoria
- `BARTENDER` → **conseguia acessar** auditoria
- `CAIXA` → **conseguia acessar** auditoria

---

## 4. Alteração Realizada

**Arquivo modificado:** `backend/src/modulos/audit/audit.controller.ts`

```diff
 import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
+import { RolesGuard } from '../../auth/guards/roles.guard';
+import { Roles } from '../../auth/decorators/roles.decorator';
+import { Cargo } from '../funcionario/enums/cargo.enum';

 @ApiTags('Auditoria')
 @Controller('audit')
-@UseGuards(JwtAuthGuard)
+@UseGuards(JwtAuthGuard, RolesGuard)
+@Roles(Cargo.ADMIN, Cargo.GERENTE)
 @ApiBearerAuth()
 export class AuditController {
```

**Princípios seguidos:**
- Correção cirúrgica — 4 linhas alteradas (+3 imports, +1 decorator, +1 guard)
- Reutilização de `RolesGuard` e `@Roles` já existentes no projeto
- Nenhuma migration criada
- Nenhuma entidade alterada
- Nenhum sistema novo criado
- Controllers Super Admin **não foram tocados**

**Arquivo criado:** `backend/src/modulos/audit/tests/audit.controller.spec.ts`

---

## 5. Testes

**Arquivo:** `backend/src/modulos/audit/tests/audit.controller.spec.ts`

| Grupo | Caso de Teste | Resultado |
|---|---|:---:|
| Decorators | `@Roles` contém ADMIN | ✅ PASS |
| Decorators | `@Roles` contém GERENTE | ✅ PASS |
| Decorators | Exatamente 2 roles declaradas | ✅ PASS |
| Decorators | Nenhum cargo operacional nas roles | ✅ PASS |
| Roles autorizadas | ADMIN → `canActivate` retorna `true` | ✅ PASS |
| Roles autorizadas | GERENTE → `canActivate` retorna `true` | ✅ PASS |
| Roles autorizadas | SUPER_ADMIN → `canActivate` retorna `true` (bypass) | ✅ PASS |
| Roles bloqueadas | GARCOM → `canActivate` retorna `false` (→ 403) | ✅ PASS |
| Roles bloqueadas | CAIXA → `canActivate` retorna `false` (→ 403) | ✅ PASS |
| Roles bloqueadas | COZINHEIRO → `canActivate` retorna `false` (→ 403) | ✅ PASS |
| Roles bloqueadas | COZINHA (alias) → `canActivate` retorna `false` (→ 403) | ✅ PASS |
| Roles bloqueadas | BARTENDER → `canActivate` retorna `false` (→ 403) | ✅ PASS |
| Endpoints | `findAll` delega para `AuditService.findAll` | ✅ PASS |
| Endpoints | `findAll` com filtros passa args corretamente | ✅ PASS |
| Endpoints | `getEntityHistory` delega corretamente | ✅ PASS |
| Endpoints | `getUserActivity` delega corretamente | ✅ PASS |
| Endpoints | `generateReport` delega corretamente | ✅ PASS |
| Endpoints | `getStatistics` delega corretamente | ✅ PASS |
| Endpoints | `getFailedLogins` delega corretamente | ✅ PASS |

---

## 6. Regressão

### Backend

```
npm run lint   → exit 0 ✅
npm run build  → exit 0 ✅
npm test       → 72 suítes / 1283 testes — TODOS PASSANDO ✅
```

### Validação por cargo

| Cargo | Antes | Depois |
|---|:---:|:---:|
| `ADMIN` | ✅ acesso | ✅ acesso |
| `GERENTE` | ✅ acesso | ✅ acesso |
| `SUPER_ADMIN` | ✅ acesso (via bypass JWT check) | ✅ acesso (bypass no RolesGuard) |
| `GARCOM` | ⚠️ acesso indevido | ❌ 403 |
| `CAIXA` | ⚠️ acesso indevido | ❌ 403 |
| `COZINHEIRO` | ⚠️ acesso indevido | ❌ 403 |
| `COZINHA` (alias) | ⚠️ acesso indevido | ❌ 403 |
| `BARTENDER` | ⚠️ acesso indevido | ❌ 403 |

### Frontend

Nenhuma página frontend identificada que consuma `/audit`.  
Nenhum arquivo frontend foi alterado.  
Nenhum E2E impactado.

---

## 7. Documentação Atualizada

- `docs/current/CAPABILITIES.md` v1.1 — seção 2.18 corrigida com roles reais; D2 marcado como resolvido

---

## 8. Conclusão

| Pergunta | Resposta |
|---|:---:|
| GARCOM consegue acessar auditoria? | **NÃO** — 403 Forbidden |
| COZINHEIRO consegue acessar auditoria? | **NÃO** — 403 Forbidden |
| BARTENDER consegue acessar auditoria? | **NÃO** — 403 Forbidden |
| CAIXA consegue acessar auditoria? | **NÃO** — 403 Forbidden |
| ADMIN consegue acessar auditoria? | **SIM** |
| GERENTE consegue acessar auditoria? | **SIM** |
| SUPER_ADMIN consegue acessar auditoria? | **SIM** (bypass automático no RolesGuard) |

---

## 9. Critério de Aceitação

- [x] Vulnerabilidade confirmada
- [x] Correção mínima aplicada
- [x] Nenhuma migration criada
- [x] Nenhuma entidade alterada
- [x] Nenhum sistema novo criado
- [x] Testes adicionados (19 testes)
- [x] Backend lint passa
- [x] Backend build passa
- [x] Backend tests passam (1283/1283)
- [x] Relatório criado
