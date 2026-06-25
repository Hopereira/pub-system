# Relatório Sprint 1.6 — Atualização de Documentação Oficial e ADRs

**Data:** 2026-06-19  
**Tipo:** Documentação — sem alteração de código, sem build necessário  
**Código alterado:** NÃO  
**Migration criada:** NÃO

---

## 1. Documentos Lidos

| Arquivo | Motivo |
|---|---|
| `docs/current/PERMISSOES.md` | Verificar divergências de GERENTE em produto/mesa |
| `docs/current/ARQUITETURA.md` | Verificar descrição de roles |
| `docs/current/API.md` | Verificar roles de endpoints produto, mesa, analytics |
| `docs/personas/personas-e-casos-de-uso.md` | Verificar casos de uso do GERENTE |
| `docs/personas/auditoria-personas-e-casos-de-uso.md` | Auditoria histórica Sprint 1.3 |
| `docs/testing/e2e-personas.md` | Verificar cobertura E2E e divergências registradas |
| `docs/architecture/adr/ADR-CLIENTES-GLOBAIS-VS-TENANT-SCOPED.md` | Verificar pasta ADR existente |

---

## 2. Documentos Atualizados

### `docs/current/PERMISSOES.md`

**Versão:** 1.0 → 1.2  
**Divergências corrigidas:**
- Linha 54: `Criar/editar mesa` — GERENTE era ✅, corrigido para ❌
- Linha 59: `Criar/editar produto` — GERENTE era ✅, corrigido para ❌
- Seção 6.1 — Implementação Técnica: exemplo atualizado para refletir uso correto de `@Roles(Cargo.ADMIN)` vs `@Roles(Cargo.ADMIN, Cargo.GERENTE)`, com nota sobre ROLES_GERENCIAIS
- Changelog: adicionadas entradas v1.1 (Sprint 1.1) e v1.2 (Sprint 1.5)

### `docs/current/ARQUITETURA.md`

**Divergência corrigida:**
- Linha 178: GERENTE estava descrito como `"Definido no enum mas não usado em nenhum @Roles()"` — **completamente errado**. Corrigido para: `"Supervisor operacional. Pedidos, comandas, caixa, analytics, mapa, turnos. Não cria/edita produtos ou mesas."`
- Data atualizada: 2026-05-15 → 2026-06-19

### `docs/current/API.md`

**Divergências corrigidas:**
- `GET /mesas/ambiente/:ambienteId` — roles era `ADMIN/GARCOM`, faltava `GERENTE`. Corrigido para `ADMIN/GERENTE/GARCOM`
- `GET /mesas/mapa/visualizar` — roles era `ADMIN/GARCOM/CAIXA`, faltava `GERENTE`. Corrigido para `ADMIN/GERENTE/GARCOM/CAIXA`
- Seção analytics (5 endpoints) — todos diziam apenas `ADMIN`, mas o backend tem `[ADMIN, GERENTE]`. Corrigido para `ADMIN/GERENTE`
- `GET /analytics/garcons/ranking` e `GET /analytics/garcons/:id/estatisticas` — adicionado `GERENTE` à lista
- Data atualizada: 2026-02-11 → 2026-06-19

### `docs/personas/personas-e-casos-de-uso.md`

**Divergências corrigidas:**
- Adicionado campo `Última atualização`
- Seção 2.3 GERENTE — casos de uso: removida linha "Criar ou editar produtos, mesas e clientes quando permitido pela matriz" → substituída por "Criar ou editar clientes quando necessário" (produto e mesa foram removidos)
- Seção 2.3 GERENTE — restrições: adicionadas duas linhas explícitas sobre bloqueio de produto e mesa
- Tabela de módulos (seção 4): suporte atualizado de `"Admin, Gerente, Super Admin"` para `"Todos os funcionários autenticados, Super Admin"` — alinhado com o `SupportController` que usa apenas `JwtAuthGuard`

### `docs/testing/e2e-personas.md`

**Adicionado:**
- Seção "Divergências documentadas": 3 novas entradas registrando correções feitas nas Sprints 1.5 e 1.6

### `docs/personas/auditoria-personas-e-casos-de-uso.md`

**Adicionado:** nota de resolução no topo indicando que este é um documento histórico e que as divergências foram resolvidas nas Sprints 1.4/1.5/1.6. Mantido íntegro por valor histórico.

---

## 3. ADRs Criados

| Arquivo | Decisão |
|---|---|
| `docs/adr/2026-06-19-super-admin-plataforma.md` | SUPER_ADMIN nunca criado/promovido via módulo funcionários |
| `docs/adr/2026-06-19-gerente-supervisor-operacional.md` | GERENTE não cria/edita produtos nem mesas |
| `docs/adr/2026-06-19-bartender-subtipo-preparo.md` | BARTENDER usa fluxo de preparo idêntico ao COZINHEIRO |

**Pasta utilizada:** `docs/adr/` (criada — a pasta `docs/architecture/adr/` existente continha apenas `ADR-CLIENTES-GLOBAIS-VS-TENANT-SCOPED.md` de escopo diferente)

---

## 4. Divergências Corrigidas

| Documento | Divergência | Resolução |
|---|---|---|
| `PERMISSOES.md` | GERENTE ✅ em Criar/editar mesa e produto | Corrigido para ❌ |
| `ARQUITETURA.md` | GERENTE "não usado em nenhum @Roles()" | Corrigido com descrição real |
| `API.md` | Analytics sem GERENTE nas roles | Corrigido para ADMIN/GERENTE |
| `API.md` | Mesas sem GERENTE em ambiente/mapa | Corrigido para incluir GERENTE |
| `personas-e-casos-de-uso.md` | Caso de uso GERENTE incluía criar produto/mesa | Removido |
| `personas-e-casos-de-uso.md` | Suporte apenas para Admin/Gerente/Super Admin | Corrigido para todos autenticados |

---

## 5. Arquivos Removidos

**Nenhum arquivo removido.**

---

## 6. Arquivos Mantidos por Valor Histórico

| Arquivo | Razão |
|---|---|
| `docs/personas/auditoria-personas-e-casos-de-uso.md` | Auditoria Sprint 1.3 — contexto de decisão do Sprint 1.5. Marcado com nota de resolução. |
| `docs/sessions/2026-05-16/RELATORIO_AUDITORIA_MIDIAS_PRODUTOS.md` | Relatório histórico — menciona roles antigas `ADMIN,GERENTE`. Contexto válido para entender evolução. |
| `docs/sessions/2026-06-19/RELATORIO_SPRINT_1_3_AUDITORIA_GERENTE.md` | Auditoria que gerou o Sprint 1.5 — valor histórico. |
| Todos os demais relatórios de sessão em `docs/sessions/` | Histórico de implementação imutável. |

---

## 7. Busca Final de Termos Críticos

### Resultado em `docs/current/` (documentos oficiais)

| Termo buscado | Ocorrências problemáticas restantes |
|---|---|
| `GERENTE.*cria` / `GERENTE.*edita` produto/mesa | ❌ Nenhuma — somente texto que descreve bloqueio |
| `SUPER_ADMIN.*criado.*funcionário` | ❌ Nenhuma |
| `Criar/editar produto GERENTE ✅` | ❌ Nenhuma — corrigido para ❌ |
| `Criar/editar mesa GERENTE ✅` | ❌ Nenhuma — corrigido para ❌ |
| `não usado em nenhum @Roles()` | ❌ Nenhuma — removido |

### Ocorrências em documentos históricos (esperadas, não são bugs)

| Arquivo | Termo | Status |
|---|---|---|
| `docs/sessions/*/RELATORIO_SPRINT_1_3_*` | `@Roles(ADMIN, GERENTE)` para produto/mesa | ✅ Histórico — descreve estado anterior |
| `docs/sessions/*/RELATORIO_SPRINT_1_5_*` | `[ADMIN, GERENTE]` no "Estado Anterior" | ✅ Histórico — relatório de mudança |
| `docs/personas/auditoria-personas-e-casos-de-uso.md` | `gerente criar/editar mesa/produto` | ✅ Histórico — marcado com nota de resolução |
| `docs/sessions/2026-05-16/RELATORIO_AUDITORIA_MIDIAS_PRODUTOS.md` | `ADMIN,GERENTE` | ✅ Histórico de sessão |

---

## 8. Riscos Analisados

| Risco | Análise | Conclusão |
|---|---|---|
| Documentação oficial ainda contradiz o código | Verificado: `PERMISSOES.md`, `ARQUITETURA.md`, `API.md` e `personas-e-casos-de-uso.md` agora espelham o código real | ✅ Mitigado |
| ADR incorreto | Todos os ADRs baseados em código verificado (controllers, spec files, e2e) | ✅ Mitigado |
| Histórico apagado indevidamente | Nenhum arquivo histórico foi removido | ✅ Mitigado |
| `docs/adr/` vs `docs/architecture/adr/` — pasta duplicada | `docs/architecture/adr/` contém apenas ADR de clientes globais (escopo diferente). Nova pasta `docs/adr/` para ADRs de RBAC/personas. Não são duplicatas. | ✅ Sem conflito |
| Código alterado sem testes | Nenhum código alterado nesta sprint | ✅ N/A |

---

## 9. Conclusão

### Respostas explícitas

| Pergunta | Resposta |
|---|---|
| A documentação oficial ainda diz que GERENTE cria/edita produtos? | **NÃO** — `PERMISSOES.md` v1.2, `personas-e-casos-de-uso.md` e `ARQUITETURA.md` dizem ❌ |
| A documentação oficial ainda diz que GERENTE cria/edita mesas? | **NÃO** — idem |
| A documentação oficial ainda diz que SUPER_ADMIN pode ser criado/promovido por funcionários? | **NÃO** — `PERMISSOES.md` seção 4.1/4.2 já dizia que GERENTE não cria funcionários; ADR documenta explicitamente |
| Suporte está documentado como disponível para todos os funcionários autenticados? | **SIM** — `personas-e-casos-de-uso.md` tabela de módulos atualizada |
| BARTENDER está documentado como subtipo de preparo? | **SIM** — `personas-e-casos-de-uso.md` seção 2.7 + ADR criado |
| COZINHA está documentado como alias legado? | **SIM** — `personas-e-casos-de-uso.md` seção 1 e 2.6 + ADR BARTENDER menciona |
| ADRs foram criados? | **SIM** — 3 ADRs em `docs/adr/` |

### Critério de aceitação

- [x] `PERMISSOES.md` atualizado (v1.2)
- [x] `ARQUITETURA.md` atualizado
- [x] `API.md` atualizado (analytics + mesas)
- [x] `personas-e-casos-de-uso.md` atualizado
- [x] `e2e-personas.md` atualizado (divergências)
- [x] ADR SUPER_ADMIN criado (`docs/adr/2026-06-19-super-admin-plataforma.md`)
- [x] ADR GERENTE criado (`docs/adr/2026-06-19-gerente-supervisor-operacional.md`)
- [x] ADR BARTENDER criado (`docs/adr/2026-06-19-bartender-subtipo-preparo.md`)
- [x] Nenhum histórico importante apagado
- [x] Relatório criado
