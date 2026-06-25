# ADR: GERENTE é supervisor operacional

**Data:** 2026-06-19  
**Status:** Aceito  
**Sprints de referência:** Sprint 1.3 (auditoria), Sprint 1.4 (TabBar), Sprint 1.5 (produto/mesa)

---

## Contexto

O cargo `GERENTE` foi criado para supervisão operacional do estabelecimento. Sua persona é:

> **"Supervisor operacional"** — acompanha, supervisiona e intervém na operação diária, mas não configura nem administra o establishment.

Antes das Sprints 1.3–1.5, o código tinha divergências em relação a essa decisão:

1. `POST /produtos` e `PATCH /produtos/:id` permitiam `GERENTE` — sem interface no frontend, sem caso de uso documentado.
2. `POST /mesas` e `PATCH /mesas/:id` permitiam `GERENTE` — idem.
3. O frontend mobile (`TabBar.tsx`) exibia a tab "Gestão" com link para `/dashboard/admin/mesas`, rota administrativa restrita ao `ADMIN`.

Auditoria da Sprint 1.3 confirmou: nenhum GERENTE criou produto ou mesa em produção. A permissão era legado de implementação inicial.

---

## Decisão

**`GERENTE` não cria nem edita produtos ou mesas.**

Os decorators `@Roles` dos endpoints de create/update de produto e mesa foram alterados de `[ADMIN, GERENTE]` para `[ADMIN]`.

---

## O que GERENTE pode fazer

| Módulo | Ação | Endpoint |
|---|---|---|
| Pedidos | Criar, atualizar, listar, buscar | `POST/PATCH/GET /pedidos` |
| Comandas | Abrir, fechar, listar | `POST/PATCH/GET /comandas` |
| Caixa | Abrir, fechar, sangria, suprimento, relatórios | `/caixa/*` |
| Mesas | **Listar**, visualizar mapa, buscar por ambiente | `GET /mesas`, `GET /mesas/mapa/visualizar`, `GET /mesas/ambiente/:id` |
| Produtos | **Listar**, visualizar | `GET /produtos`, `GET /produtos/:id` |
| Funcionários | Listar, buscar | `GET /funcionarios` |
| Turno | Check-in, check-out, listar ativos | `/turno/*` |
| Analytics | Relatórios, performance, ranking | `/analytics/*` |
| Suporte | Abrir e acompanhar tickets | `/support/*` |

## O que GERENTE não pode fazer

| Módulo | Ação bloqueada | Código HTTP |
|---|---|---|
| Produtos | Criar produto | `POST /produtos` → 403 |
| Produtos | Editar produto | `PATCH /produtos/:id` → 403 |
| Mesas | Criar mesa | `POST /mesas` → 403 |
| Mesas | Editar mesa | `PATCH /mesas/:id` → 403 |
| Mesas | Deletar mesa | `DELETE /mesas/:id` → 403 |
| Funcionários | Criar funcionário | `POST /funcionarios` → 403 |
| Funcionários | Editar funcionário | `PATCH /funcionarios/:id` → 403 |
| Funcionários | Deletar funcionário | `DELETE /funcionarios/:id` → 403 |
| Empresa | Editar empresa | `PATCH /empresa/:id` → 403 |
| Ambientes | Criar/editar/deletar ambiente | `/ambientes` create/update/delete → 403 |
| Planos/Pagamentos | Qualquer ação | → 403 |
| Plataforma | Qualquer ação super-admin | → 403 |

---

## Endpoints alterados (Sprint 1.5)

| Endpoint | Antes | Depois |
|---|---|---|
| `POST /produtos` | `@Roles(ADMIN, GERENTE)` | `@Roles(ADMIN)` |
| `PATCH /produtos/:id` | `@Roles(ADMIN, GERENTE)` | `@Roles(ADMIN)` |
| `POST /mesas` | `@Roles(ADMIN, GERENTE)` | `@Roles(ADMIN)` |
| `PATCH /mesas/:id` | `@Roles(ADMIN, GERENTE)` | `@Roles(ADMIN)` |

**Frontend alterado (Sprint 1.4):** `frontend/src/components/mobile/TabBar.tsx` — separados `adminTabs` e `gerenteTabs`. GERENTE não vê mais tab "Gestão" → `/dashboard/admin/mesas`.

---

## Consequências

**Positivas:**
- GERENTE alinhado com a persona declarada.
- Elimina permissões não usadas, reduzindo superfície de ataque.
- Documentação, código e testes são consistentes.

**Neutras:**
- Nenhum GERENTE usava essas permissões em produção (confirmado na auditoria Sprint 1.3).
- Nenhuma migration necessária.
- Nenhuma entidade alterada.

---

## Rollback

Se necessário reverter, alterar apenas 4 linhas em 2 arquivos:

```typescript
// produto.controller.ts — linhas 53 e 85
@Roles(Cargo.ADMIN, Cargo.GERENTE)  // restaurar de @Roles(Cargo.ADMIN)

// mesa.controller.ts — linhas 57 e 106
@Roles(Cargo.ADMIN, Cargo.GERENTE)  // restaurar de @Roles(Cargo.ADMIN)
```

Não há rollback de banco, migration ou entidade.

---

## Referências

- `backend/src/modulos/produto/produto.controller.ts`
- `backend/src/modulos/mesa/mesa.controller.ts`
- `backend/src/modulos/produto/produto.controller.spec.ts`
- `backend/src/modulos/mesa/mesa.controller.spec.ts`
- `backend/test/gerente-permissions.e2e-spec.ts`
- `frontend/src/components/mobile/TabBar.tsx`
- `docs/sessions/2026-06-19/RELATORIO_SPRINT_1_3_AUDITORIA_GERENTE.md`
- `docs/sessions/2026-06-19/RELATORIO_SPRINT_1_4_TABBAR_GERENTE.md` (ou `RELATORIO_SPRIT_1_4_TABBAR_GERENTE.md`)
- `docs/sessions/2026-06-19/RELATORIO_SPRINT_1_5_GERENTE_PRODUTO_MESA.md`
