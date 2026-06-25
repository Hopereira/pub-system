# Relatório Sprint 2.2 — Divergências D1 e D6

**Data:** 2026-06-19  
**Origem:** Divergências D1 e D6 identificadas no `RELATORIO_SPRINT_2_0_CAPABILITIES.md`  
**Tipo:** Correção de permissões — RBAC  
**Status:** ✅ CONCLUÍDO

---

## D1 — GERENTE ausente em `GET /ambientes` e `GET /ambientes/:id`

### Estado Anterior

```typescript
// ANTES (divergente)
@Get()
@Roles(Cargo.ADMIN, Cargo.GARCOM, Cargo.CAIXA, Cargo.COZINHEIRO, Cargo.COZINHA, Cargo.BARTENDER)

@Get(':id')
@Roles(Cargo.ADMIN, Cargo.GARCOM, Cargo.CAIXA, Cargo.COZINHEIRO, Cargo.COZINHA, Cargo.BARTENDER)
```

`GERENTE` ausente. GARCOM, CAIXA, COZINHEIRO e BARTENDER listavam ambientes; GERENTE não.

### Auditoria

**Fontes consultadas:**

- `PERMISSOES.md` § 3.4: `Listar ambientes | ✅ | ✅ | ✅ | ✅ | ✅ | ✅` — GERENTE marcado como permitido
- `ADR 2026-06-19-gerente-supervisor-operacional.md`: "Criar/editar/deletar ambiente → 403" mas **listar não citado como bloqueado**
- Persona GERENTE: supervisiona mesas (organizadas por ambiente), pedidos (filtráveis por ambiente), ambientes de cozinha/bar/salão

### Divergência Confirmada?

**SIM.**

Motivo técnico: nenhum. A ausência de `GERENTE` não constava no ADR nem em nenhum documento de decisão. Foi omissão na implementação original.

Motivo funcional: é incoerente GARCOM poder listar ambientes e GERENTE — que supervisiona todos os ambientes — não poder. O GERENTE precisa de `GET /ambientes` para correlacionar pedidos com ambientes e verificar desempenho por setor.

### Alteração Realizada

```diff
 @Get()
-@Roles(Cargo.ADMIN, Cargo.GARCOM, Cargo.CAIXA, Cargo.COZINHEIRO, Cargo.COZINHA, Cargo.BARTENDER)
+@Roles(Cargo.ADMIN, Cargo.GERENTE, Cargo.GARCOM, Cargo.CAIXA, Cargo.COZINHEIRO, Cargo.COZINHA, Cargo.BARTENDER)

 @Get(':id')
-@Roles(Cargo.ADMIN, Cargo.GARCOM, Cargo.CAIXA, Cargo.COZINHEIRO, Cargo.COZINHA, Cargo.BARTENDER)
+@Roles(Cargo.ADMIN, Cargo.GERENTE, Cargo.GARCOM, Cargo.CAIXA, Cargo.COZINHEIRO, Cargo.COZINHA, Cargo.BARTENDER)
```

**Arquivo:** `backend/src/modulos/ambiente/ambiente.controller.ts`  
**Linhas alteradas:** 50 e 62 (+2 ocorrências de `Cargo.GERENTE`)

---

## D6 — GERENTE ausente em `GET /caixa/aberto`

### Estado Anterior

```typescript
// Controller class-level
@Roles(Cargo.ADMIN, Cargo.GERENTE, Cargo.CAIXA)  // GERENTE incluído

// Override na rota (sobrescrevia class-level)
@Get('aberto')
@Roles(Cargo.ADMIN, Cargo.CAIXA, Cargo.GARCOM, Cargo.COZINHEIRO, Cargo.COZINHA, Cargo.BARTENDER)
// GERENTE ausente do override → bloqueado efetivamente
```

O class-level declarava `GERENTE`, mas o override na rota o excluía. GARCOM e COZINHEIRO tinham acesso; GERENTE não.

### Auditoria

**Fontes consultadas:**

- `PERMISSOES.md` § 3.2: `Caixa — Abrir, fechar, sangria, suprimento, relatório → GERENTE: ✅` em todas as linhas
- `ADR gerente-supervisor-operacional.md` § "O que GERENTE pode fazer": `Caixa — Abrir, fechar, sangria, suprimento, relatórios → /caixa/*`
- Exemplos reais: início de turno GERENTE precisa saber se caixa está aberto antes de autorizar operação; conferência de fechamento; supervisão de múltiplos caixas simultâneos

### Divergência Confirmada?

**SIM.**

O GERENTE tinha acesso explícito no class-level e era removido silenciosamente pelo override. Isso é inconsistência de implementação — o class-level declarava a intenção correta, mas o override a cancelava sem documentação ou decisão técnica.

### Alteração Realizada

```diff
 @Get('aberto')
-@Roles(Cargo.ADMIN, Cargo.CAIXA, Cargo.GARCOM, Cargo.COZINHEIRO, Cargo.COZINHA, Cargo.BARTENDER)
+@Roles(Cargo.ADMIN, Cargo.GERENTE, Cargo.CAIXA, Cargo.GARCOM, Cargo.COZINHEIRO, Cargo.COZINHA, Cargo.BARTENDER)
```

**Arquivo:** `backend/src/modulos/caixa/caixa.controller.ts`  
**Linha alterada:** 112 (+`Cargo.GERENTE`)

---

## Testes

### Novos testes — `ambiente.controller.spec.ts`

Substituído spec mínimo (1 teste) por spec completo com 3 blocos:

| Grupo | Testes | Resultado |
|---|:---:|:---:|
| `GET /ambientes` — decorators e guards | 9 | ✅ PASS |
| `GET /ambientes/:id` — decorators e guards | 7 | ✅ PASS |
| `POST /ambientes` — ADMIN only (regressão) | 6 | ✅ PASS |

Cobertura explícita de ADMIN, GERENTE, SUPER_ADMIN, GARCOM, CAIXA, COZINHEIRO, BARTENDER para cada rota relevante.

### Novos testes — `caixa.controller.spec.ts`

Adicionado bloco `GET /caixa/aberto — @Roles (D6 corrigido)` sem remover testes existentes:

| Caso de Teste | Resultado |
|---|:---:|
| deve incluir GERENTE nas roles de getCaixaAberto | ✅ PASS |
| ADMIN → canActivate true | ✅ PASS |
| GERENTE → canActivate true | ✅ PASS |
| SUPER_ADMIN → canActivate true (bypass) | ✅ PASS |
| CAIXA → canActivate true | ✅ PASS |
| GARCOM → canActivate true | ✅ PASS |
| COZINHEIRO → canActivate true | ✅ PASS |
| BARTENDER → canActivate true | ✅ PASS |

---

## Regressão

### Backend

```
npm run lint   → 0 erros ✅ (151 warnings pré-existentes, sem novos)
npm run build  → exit 0 ✅
npm test       → 72 suítes / 1314 testes — TODOS PASSANDO ✅
```

### Frontend

Nenhuma página frontend identificada que consuma `GET /ambientes` com verificação de cargo GERENTE.  
O frontend usa `GET /ambientes` como listagem geral — o GERENTE agora recebe a resposta ao invés de 403.  
Nenhum arquivo frontend alterado.

### Capabilities alteradas

- `ambiente.view` — GE: ❌ → ✅
- `caixa.view_aberto` — GE: ❌ → ✅

---

## Conclusão

| Pergunta | Resposta |
|---|:---:|
| GERENTE consegue listar ambientes? | **SIM** ✅ |
| GERENTE consegue consultar caixa aberto? | **SIM** ✅ |
| Isso está alinhado com a persona oficial? | **SIM** — persona "supervisor operacional" declarada no ADR |
| `CAPABILITIES.md` foi atualizado? | **SIM** — v1.2 |

---

## Critério de Aceitação

- [x] D1 auditado e confirmado como divergência
- [x] D6 auditado e confirmado como divergência
- [x] Correção mínima aplicada (2 arquivos, 2 linhas cada)
- [x] Nenhuma migration criada
- [x] Nenhuma entidade alterada
- [x] Nenhum sistema novo criado
- [x] Testes adicionados (ambiente: +22 testes, caixa: +8 testes)
- [x] Backend lint passa (0 erros)
- [x] Backend build passa
- [x] Backend tests passam (1314/1314)
- [x] Relatório criado
