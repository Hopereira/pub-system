# ADR — Clientes globais por CPF vs clientes tenant-scoped

**Status:** Provisório — decisão final pendente  
**Data:** 2026-05-24  
**Contexto:** Fase G4-A — auditoria pré-NOT NULL em `clientes.tenant_id`

---

## Contexto

O Pub System hoje trata clientes como entidades globais por CPF:

- Um CPF pode existir uma única vez no sistema (índice único global em `clientes.cpf`).
- Rotas públicas (`@Public()`) conseguem criar/buscar cliente sem tenant:
  - `POST /clientes` — usa `savePublic()`
  - `POST /clientes/rapido` — usa `savePublic()`
- `ClienteRepository` expõe `createPublic`, `savePublic`, `findByCpfPublic` intencionalmente.
- Comandas e avaliações são tenant-scoped e referenciam clientes via `clienteId`.
- A tabela `clientes` herda de `TenantAwareEntity`, que define `tenant_id` com `nullable: true`.

O comentário no `ClienteService` documenta essa decisão explicitamente:

> "DECISÃO DE DESIGN: CLIENTES SÃO GLOBAIS  
> O tenant_id do cliente é definido quando associado a uma comanda."

---

## Problema

A herança de `TenantAwareEntity` em `Cliente` cria conflito entre:

1. **Isolamento multi-tenant estrito** — cada entidade pertence a um tenant
2. **Reutilização global de CPF** — um cliente frequenta múltiplos bares
3. **LGPD/privacidade** — dados do cliente não devem vazar entre tenants
4. **UX de comanda pública** — criação de cliente antes de autenticação/tenant
5. **Constraints `NOT NULL`** — impossível com rotas `@Public()` sem tenant

---

## Decisão provisória

**`clientes.tenant_id` permanece `nullable`.**

Não aplicar `NOT NULL` em `clientes.tenant_id` sem decisão arquitetural explícita.

---

## Opções avaliadas

### Opção A — Cliente global por CPF (status quo)

**Descrição:** Manter o design atual. `clientes` são globais. `tenant_id` em `clientes` é nullable e pode permanecer assim.

| | |
|---|---|
| ✅ Vantagens | CPF único no sistema; sem duplicidade; compatível com código atual; sem refactor |
| ❌ Desvantagens | `tenant_id` na tabela fica conceitualmente confuso; risco de vazamento em queries mal feitas; `NOT NULL` impossível |

### Opção B — Cliente tenant-scoped (um cliente por tenant)

**Descrição:** Cada tenant tem seu próprio registro de cliente. Mesmo CPF pode existir em múltiplos tenants.

| | |
|---|---|
| ✅ Vantagens | Isolamento claro; compatível com `NOT NULL`; mais simples para LGPD por estabelecimento |
| ❌ Desvantagens | CPF duplicado por tenant; refactor de `findByCpfPublic`, `createPublic`, `savePublic`; adaptação de todas as rotas públicas; migração de dados existentes |

### Opção C — Cliente global + tabela de vínculo `cliente_tenants` ⭐ Recomendada a longo prazo

**Descrição:** `clientes` permanecem globais por CPF (sem `tenant_id`). Uma tabela intermediária `cliente_tenants` registra a relação N:N entre clientes e tenants, com metadados por tenant (última visita, pontos de fidelidade, etc.).

| | |
|---|---|
| ✅ Vantagens | CPF único global; isolamento por tenant via vínculo; modelo correto para LGPD; histórico cross-bar possível |
| ❌ Desvantagens | Exige migration nova (`cliente_tenants`); refactor de queries e permissões; maior complexidade inicial |

---

## Recomendação futura

Avaliar **Opção C** como arquitetura mais correta para longo prazo.

Pré-requisitos antes de migrar para C:
- Decisão de produto sobre histórico cross-bar
- Auditoria de todas as queries que leem `clientes` com filtro tenant
- Migration com rollback testado em staging

---

## Regras operacionais até decisão final

1. **Não aplicar `NOT NULL` em `clientes.tenant_id`.**
2. Não criar queries `@Public()` que retornem lista de clientes globais.
3. Rotas autenticadas devem continuar usando filtro tenant ao exibir clientes (via `BaseTenantRepository`).
4. Revisar qualquer novo fluxo que crie cliente — garantir que não introduz nova fonte de órfãos.
5. O ciclo G1→G3 limpou os órfãos existentes. Monitorar periodicamente com a query de diagnóstico em `docs/database/orphan-tenant-audit.md`.

---

## Referências

- `backend/src/modulos/cliente/cliente.service.ts` — comentário de design "CLIENTES SÃO GLOBAIS"
- `backend/src/modulos/cliente/cliente.repository.ts` — `createPublic`, `savePublic`, `findByCpfPublic`
- `backend/src/common/tenant/entities/tenant-aware.entity.ts` — `nullable: true`
- `docs/sessions/2026-05-24/RELATORIO_SESSAO_FASE_G4A_AUDITORIA_PRE_NOT_NULL.md`
- `docs/database/orphan-tenant-audit.md`
