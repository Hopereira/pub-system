# Relatório Sprint 1.3 — Auditoria de Uso Real do GERENTE

**Data:** 2026-06-19  
**Escopo:** Somente auditoria. Nenhum código alterado, nenhuma migration criada, nenhuma permissão modificada.  
**Método:** Leitura direta de código-fonte (controllers + serviços + entidades), análise do schema de audit log.

---

## Documentação consultada

| Documento | Status antes desta sprint |
|---|---|
| `.devin/workflows/protocolo.md` | ✅ Lido |
| `.devin/workflows/regra-de-ouro.md` | ✅ Lido |
| `docs/sessions/2026-06-19/RELATORIO_SPRINT1_PERSONAS_E_PERMISSOES.md` | ✅ Lido |
| `docs/sessions/2026-06-19/RELATORIO_SPRINT_1_1_SUPER_ADMIN_UPDATE.md` | ✅ Contexto assimilado |
| `docs/sessions/2026-06-19/RELATORIO_SPRINT_1_2_FRONTEND_ROUTE_GUARDS.md` | ✅ Contexto assimilado |
| `docs/current/PERMISSOES.md` | ✅ Lido — versão 1.0, data 2026-02-11 |
| `docs/current/ARQUITETURA.md` | ✅ Contexto assimilado da sessão anterior |

---

## FASE 1 — Permissões Reais do GERENTE

### Mapa completo por módulo (código como fonte de verdade)

| Módulo | Rota | Método | GERENTE pode? | Observação |
|---|---|---|---|---|
| **Produto** | `POST /produtos` | Criar produto | ✅ SIM | `@Roles(ADMIN, GERENTE)` — **divergente** da documentação |
| **Produto** | `PATCH /produtos/:id` | Editar produto | ✅ SIM | `@Roles(ADMIN, GERENTE)` — **divergente** |
| **Produto** | `DELETE /produtos/:id` | Excluir produto | ❌ NÃO | `@Roles(ADMIN)` only — alinhado |
| **Produto** | `GET /produtos` | Listar produtos | ✅ SIM | `@UseGuards(JwtAuthGuard)` sem RolesGuard — qualquer autenticado |
| **Mesa** | `POST /mesas` | Criar mesa | ✅ SIM | `@Roles(ADMIN, GERENTE)` — **divergente** |
| **Mesa** | `PATCH /mesas/:id` | Editar mesa | ✅ SIM | `@Roles(ADMIN, GERENTE)` — **divergente** |
| **Mesa** | `DELETE /mesas/:id` | Excluir mesa | ❌ NÃO | `@Roles(ADMIN)` only — alinhado |
| **Mesa** | `PUT /mesas/:id/posicao` | Posição no mapa | ❌ NÃO | `@Roles(ADMIN)` only — alinhado |
| **Mesa** | `PUT /mesas/posicoes/batch` | Posições em lote | ❌ NÃO | `@Roles(ADMIN)` only — alinhado |
| **Mesa** | `GET /mesas/mapa/visualizar` | Visualizar mapa | ✅ SIM | `@Roles(ADMIN, GERENTE, GARCOM, CAIXA)` — alinhado (leitura operacional) |
| **Mesa** | `GET /mesas/ambiente/:id` | Mesas por ambiente | ✅ SIM | `@Roles(ADMIN, GERENTE, GARCOM)` — alinhado |
| **Funcionário** | `POST /funcionarios` | Criar funcionário | ❌ NÃO | `@Roles(ADMIN, SUPER_ADMIN)` — alinhado |
| **Funcionário** | `GET /funcionarios` | Listar funcionários | ✅ SIM | `@Roles(ADMIN, SUPER_ADMIN, GERENTE)` — alinhado (leitura supervisão) |
| **Funcionário** | `GET /funcionarios/:id` | Ver funcionário | ✅ SIM | `@Roles(ADMIN, SUPER_ADMIN, GERENTE)` — alinhado (leitura) |
| **Funcionário** | `PATCH /funcionarios/:id` | Editar funcionário | ❌ NÃO | `@Roles(ADMIN, SUPER_ADMIN)` — alinhado |
| **Funcionário** | `DELETE /funcionarios/:id` | Excluir funcionário | ❌ NÃO | `@Roles(ADMIN, SUPER_ADMIN)` — alinhado |
| **Ambiente** | `POST /ambientes` | Criar ambiente | ❌ NÃO | `@Roles(ADMIN)` only — alinhado |
| **Ambiente** | `PUT /ambientes/:id` | Editar ambiente | ❌ NÃO | `@Roles(ADMIN)` only — alinhado |
| **Ambiente** | `DELETE /ambientes/:id` | Excluir ambiente | ❌ NÃO | `@Roles(ADMIN)` only — alinhado |
| **Ambiente** | `GET /ambientes` | Listar ambientes | ❌ GERENTE não listado | `@Roles(ADMIN, GARCOM, CAIXA, COZINHEIRO, COZINHA, BARTENDER)` — **GERENTE ausente** (ver observação) |
| **Empresa** | `GET /empresa` | Ver dados empresa | ❌ GERENTE não listado | `@Roles(ADMIN)` no controller inteiro — GERENTE bloqueado por backend |
| **Empresa** | `PATCH /empresa/:id` | Editar empresa | ❌ NÃO | `@Roles(ADMIN)` only — alinhado |
| **Pedido** | `POST /pedidos` | Criar pedido | ✅ SIM | `@Roles(ADMIN, GERENTE, GARCOM)` — alinhado (supervisão operacional) |
| **Pedido** | `GET /pedidos` | Listar pedidos | ✅ SIM | `@Roles(ADMIN, GERENTE, GARCOM, CAIXA, ...)` — alinhado |
| **Pedido** | `PATCH /pedidos/:id` | Editar pedido | ✅ SIM | `@Roles(ADMIN, GERENTE, GARCOM, ...)` — alinhado |
| **Pedido** | `PATCH /pedidos/item/:id/status` | Atualizar item | ✅ SIM | `@Roles(ADMIN, GERENTE, COZINHEIRO, GARCOM, ...)` — alinhado |
| **Comanda** | `GET /comandas` | Listar comandas | ✅ SIM | `@Roles(ADMIN, GERENTE, GARCOM, CAIXA)` — alinhado |
| **Comanda** | `PATCH /comandas/:id/fechar` | Fechar comanda | ✅ SIM | `@Roles(ADMIN, GERENTE, CAIXA)` — alinhado |
| **Comanda** | `PATCH /comandas/:id` | Editar comanda | ✅ SIM | `@Roles(ADMIN, GERENTE, GARCOM, CAIXA)` — alinhado |
| **Caixa** | `POST /caixa/abertura` | Abrir caixa | ✅ SIM | `@Roles(ADMIN, GERENTE, CAIXA)` no controller — alinhado |
| **Caixa** | `POST /caixa/fechamento` | Fechar caixa | ✅ SIM | `@Roles(ADMIN, GERENTE, CAIXA)` no controller — alinhado |
| **Caixa** | `GET /caixa/analytics/resumo` | Relatório financeiro | ✅ SIM | `@Roles(ADMIN, GERENTE)` — alinhado (supervisão financeira) |
| **Caixa** | `GET /caixa/auditoria/vendas-dashboard` | Auditoria vendas | ✅ SIM | `@Roles(ADMIN, GERENTE)` — alinhado |
| **Turno** | `POST /turnos/check-in` | Check-in | ✅ SIM | `@Roles(ADMIN, GERENTE, ...)` — alinhado |
| **Turno** | `GET /turnos/ativos` | Ver ativos | ✅ SIM | `@Roles(ADMIN, GERENTE, CAIXA)` — alinhado (supervisão) |
| **Analytics** | `GET /analytics/garcons/performance` | Perf garçons | ✅ SIM | `@Roles(ADMIN, GERENTE)` + `FeatureGuard(ANALYTICS)` — alinhado |
| **Analytics** | `GET /analytics/produtos/mais-vendidos` | Mais vendidos | ✅ SIM | `@Roles(ADMIN, GERENTE)` + `FeatureGuard(ANALYTICS)` — alinhado |
| **Evento** | `POST /eventos` | Criar evento | ❌ NÃO | `@Roles(ADMIN)` + `FeatureGuard(EVENTOS)` — alinhado |
| **Evento** | `PATCH /eventos/:id` | Editar evento | ❌ NÃO | `@Roles(ADMIN)` — alinhado |
| **Suporte** | `POST /support/tickets` | Abrir ticket | ✅ SIM | `@UseGuards(JwtAuthGuard)` sem RolesGuard — qualquer autenticado — alinhado |
| **Cliente** | `GET /clientes` | Listar clientes | ❌ GERENTE não listado | `@Roles(ADMIN, GERENTE)` — **GERENTE presente, mas omitido do Sidebar** |

> **Observação — `GET /ambientes`:** GERENTE não está na lista de roles, mas o Sidebar busca ambientes ao carregar para ADMIN/GERENTE via `getAmbientes()` no frontend. Se a rota retornar 403 para GERENTE, o Sidebar pode falhar silenciosamente. Esta é uma inconsistência menor que não impacta segurança.

---

## FASE 2 — Fluxos de Escrita do GERENTE

### Produtos

| Operação | GERENTE pode? | Evidência |
|---|---|---|
| Criar produto | ✅ SIM | `@Roles(Cargo.ADMIN, Cargo.GERENTE)` em `POST /produtos` |
| Editar produto | ✅ SIM | `@Roles(Cargo.ADMIN, Cargo.GERENTE)` em `PATCH /produtos/:id` |
| Excluir produto | ❌ NÃO | `@Roles(Cargo.ADMIN)` em `DELETE /produtos/:id` |

### Mesas

| Operação | GERENTE pode? | Evidência |
|---|---|---|
| Criar mesa | ✅ SIM | `@Roles(Cargo.ADMIN, Cargo.GERENTE)` em `POST /mesas` |
| Editar mesa | ✅ SIM | `@Roles(Cargo.ADMIN, Cargo.GERENTE)` em `PATCH /mesas/:id` |
| Excluir mesa | ❌ NÃO | `@Roles(Cargo.ADMIN)` em `DELETE /mesas/:id` |
| Reposicionar mesa no mapa | ❌ NÃO | `@Roles(Cargo.ADMIN)` em `PUT /mesas/:id/posicao` |

### Funcionários

| Operação | GERENTE pode? | Evidência |
|---|---|---|
| Criar funcionário | ❌ NÃO | `@Roles(Cargo.ADMIN, Cargo.SUPER_ADMIN)` em `POST /funcionarios` |
| Editar funcionário | ❌ NÃO | `@Roles(Cargo.ADMIN, Cargo.SUPER_ADMIN)` em `PATCH /funcionarios/:id` |
| Alterar cargo | ❌ NÃO | Mesma rota acima; `funcionario.service.ts` também bloqueia SUPER_ADMIN via ForbiddenException |
| Ver lista de funcionários | ✅ SIM | `@Roles(ADMIN, SUPER_ADMIN, GERENTE)` em `GET /funcionarios` — somente leitura |

### Configuração de Tenant

| Operação | GERENTE pode? | Evidência |
|---|---|---|
| Ver/editar empresa | ❌ NÃO | `@Roles(Cargo.ADMIN)` no controller inteiro (`EmpresaController`) |
| Criar/editar ambiente | ❌ NÃO | `@Roles(Cargo.ADMIN)` em todos os endpoints de escrita de `AmbienteController` |
| Criar/editar evento | ❌ NÃO | `@Roles(Cargo.ADMIN)` em todos os endpoints de escrita de `EventoController` |

---

## FASE 3 — Auditoria de Uso Real

### Limitação crítica encontrada

**O sistema de audit log (`AuditLog`) não registra o `cargo` do ator.**

A entidade `AuditLog` armazena `funcionarioEmail`, `actorId` e `requestId`, mas **não armazena o campo `cargo` do funcionário que executou a ação**.

Adicionalmente, os serviços de produto (`ProdutoService`) e mesa (`MesaService`) **não chamam `auditService.log()`** para operações de create/update. Portanto, não é possível reconstruir, via logs de auditoria, quantas vezes um GERENTE criou ou editou produtos ou mesas.

**Fontes disponíveis para rastreamento por cargo:**
- ✅ Logs de aplicação (Winston) — presentes mas não estruturados por cargo
- ❌ Tabela `audit_logs` — não cobre produto/mesa, não armazena cargo
- ❌ Banco de dados direto — não há campo `cargo` em `produtos`, `mesas` ou em qualquer log de alteração

### Conclusão da FASE 3

**NÃO há fonte confiável para quantificar uso real por cargo nos últimos 30 dias.**

Não será inventado nenhum número. A limitação é documentada aqui, e uma proposta de instrumentação é incluída na seção de Recomendação.

---

## FASE 4 — Classificação de Uso

Com base apenas nas evidências disponíveis (código, documentação, histórico de sprints):

| Permissão | Classificação | Justificativa |
|---|---|---|
| `produto.create` (GERENTE) | **Não comprovada** | Sidebar e layout admin não expõem criação para GERENTE; nenhuma tela admin usa essa permissão; nenhum log rastreável |
| `produto.update` (GERENTE) | **Não comprovada** | Idem acima |
| `mesa.create` (GERENTE) | **Não comprovada** | Sidebar e layout admin não expõem criação para GERENTE; TabBar mobile envia GERENTE para `/dashboard/admin/mesas` mas a página criava erro UX antes da Sprint 1.2 |
| `mesa.update` (GERENTE) | **Não comprovada** | Idem acima |
| `pedido.create` (GERENTE) | **Uso plausível** | GERENTE aparece na interface operacional; pode precisar lançar pedido em atendimento supervisão |
| `comanda.fechar` (GERENTE) | **Uso plausível** | GERENTE no caixa como supervisor pode fechar comandas |
| `caixa.abrir/fechar` (GERENTE) | **Uso plausível** | Supervisão financeira — PERMISSOES.md alinha isso |
| `analytics.*` (GERENTE) | **Uso plausível** | Relatórios de supervisão — totalmente alinhado com persona Supervisor Operacional |
| `funcionario.list/findOne` (GERENTE) | **Uso plausível** | Supervisão de equipe — leitura apenas, não escrita |
| `turno.ativos` (GERENTE) | **Uso plausível** | Ver quem está em turno — supervisão operacional |

**Legenda:**
- **Não comprovada:** sem evidência de uso real e sem tela no frontend que habilite o fluxo para GERENTE
- **Uso plausível:** permissão de leitura ou operacional alinhada com a persona Supervisor Operacional

---

## FASE 5 — Impacto de Remoção

### Se remover `produto.create` e `produto.update` do GERENTE

| Área | Impacto |
|---|---|
| Backend | Alterar `@Roles` em `POST /produtos` e `PATCH /produtos/:id` de `[ADMIN, GERENTE]` para `[ADMIN]` |
| Frontend | Nenhuma — Sidebar e layout admin já bloqueiam GERENTE das páginas de cardápio (Sprint 1.2) |
| E2E | Nenhum teste cobre GERENTE criando/editando produto; nenhuma regressão esperada |
| Tenants em produção | **Risco desconhecido** — não há rastreabilidade de uso por cargo |

**Classificação: Médio** — sem tela exposta, mas sem prova de não-uso.

### Se remover `mesa.create` e `mesa.update` do GERENTE

| Área | Impacto |
|---|---|
| Backend | Alterar `@Roles` em `POST /mesas` e `PATCH /mesas/:id` de `[ADMIN, GERENTE]` para `[ADMIN]` |
| Frontend | `TabBar` mobile envia GERENTE para `/dashboard/admin/mesas` com aba "Gestão" — essa aba precisa ser removida do `adminTabs` do `TabBar` para GERENTE. Após Sprint 1.2, o layout admin já bloqueia a rota via `RoleGuard`. |
| E2E | Nenhum teste cobre GERENTE criando/editando mesa; nenhuma regressão esperada |
| Tenants em produção | **Risco desconhecido** — idem produto |

**Classificação: Médio** — mas existe uma superfície de bug ativa no TabBar mobile que pode confundir GERENTE.

### Se NÃO remover (manter status quo)

| Risco | Impacto |
|---|---|
| GERENTE faz chamadas diretas via API para criar/editar produtos e mesas | Possível mas requer conhecimento técnico da API |
| Frontend admin bloqueado (Sprint 1.2) mas API permanece aberta | Proteção em profundidade incompleta |
| Documentação divergente induz erros futuros | Médio |

---

## FASE 6 — Código Morto e Legado

| Arquivo | Tipo de legado | Descrição | Pode remover agora? |
|---|---|---|---|
| `frontend/src/components/mobile/TabBar.tsx` linha 35 | Guard visual incorreto | `adminTabs` inclui `{ label: 'Gestão', href: '/dashboard/admin/mesas' }` que é renderizado para GERENTE (cases 'ADMIN' e 'GERENTE' compartilham o mesmo array). Após Sprint 1.2, clicar nessa aba mostra o card "Acesso Negado" do RoleGuard — mas o link continua existindo. | ❌ Não (requer sprint dedicada com E2E mobile) |
| `backend/src/modulos/produto/produto.controller.ts` linhas 53, 85 | Permissão divergente | `@Roles(Cargo.ADMIN, Cargo.GERENTE)` em create/update — diverge da regra de produto definida nos docs | ❌ Não (requer sprint com testes negativos) |
| `backend/src/modulos/mesa/mesa.controller.ts` linhas 57, 106 | Permissão divergente | `@Roles(Cargo.ADMIN, Cargo.GERENTE)` em create/update — diverge da regra de mesa | ❌ Não (requer sprint com testes negativos) |
| `docs/current/PERMISSOES.md` seção 3.1 | Documentação que permite o que queremos remover | Tabela "Criar/editar mesa" e "Criar/editar produto" marcam GERENTE como ✅ — isso está incorreto perante a decisão aprovada | ❌ Não (atualizar junto com a remoção das permissões) |
| `frontend/src/types/funcionario.ts` | Comentário desatualizado | Comentário sugere que SUPER_ADMIN pode criar qualquer cargo via UI | ❌ Não (baixo risco, correção documental simples) |
| `backend/src/modulos/ambiente/ambiente.controller.ts` linhas 50, 62 | Inconsistência menor | `GET /ambientes` não lista GERENTE nos roles, mas Sidebar tenta buscar ambientes para GERENTE | ❌ Não (analisar se causa 403 real no Sidebar) |

### Endpoints nunca usados por GERENTE (sem tela no frontend)

| Endpoint | Nunca exposto ao GERENTE no frontend? |
|---|---|
| `POST /produtos` | ✅ Nunca exposto — Sidebar e layout admin bloqueiam |
| `PATCH /produtos/:id` | ✅ Nunca exposto — idem |
| `POST /mesas` | ✅ Nunca exposto diretamente — TabBar leva para página bloqueada pelo RoleGuard |
| `PATCH /mesas/:id` | ✅ Nunca exposto — idem |

---

## FASE 7 — Recomendação por Permissão

| Capacidade | Recomendação | Justificativa |
|---|---|---|
| `produto.create` (GERENTE) | **Remover** | Sem tela de acesso, sem evidência de uso, divergente da persona documentada. Sprint dedicada com teste negativo. |
| `produto.update` (GERENTE) | **Remover** | Idem acima. |
| `mesa.create` (GERENTE) | **Remover** | Sem tela de acesso, sem evidência de uso, divergente da persona. Sprint dedicada + corrigir TabBar mobile. |
| `mesa.update` (GERENTE) | **Remover** | Idem acima. |
| `pedido.create` (GERENTE) | **Manter** | Alinhado com supervisão operacional; GERENTE supervisionando atendimento pode precisar lançar pedido. |
| `comanda.fechar` (GERENTE) | **Manter** | Alinhado com supervisão financeira. |
| `caixa.abrir/fechar/sangria/suprimento` (GERENTE) | **Manter** | Alinhado com PERMISSOES.md seção 3.2. |
| `caixa.analytics.*` (GERENTE) | **Manter** | Relatórios de supervisão — persona totalmente alinhada. |
| `analytics.*` (GERENTE) | **Manter** | Relatórios de performance — persona totalmente alinhada. |
| `funcionario.list/findOne` (GERENTE) | **Manter** | Leitura de supervisão de equipe — sem risco de escrita. |
| `turno.ativos` (GERENTE) | **Manter** | Supervisão de presença — totalmente alinhado. |
| `TabBar.adminTabs` com link Gestão para GERENTE | **Revisar** | Remover o link `/dashboard/admin/mesas` do array `adminTabs` para GERENTE, ou criar `gerenteTabs` separado sem esse link. Sprint 1.2 já bloqueia a rota, mas o link confunde o usuário. |

---

## Estado Atual (resumo executivo)

### Permissões divergentes encontradas (2 pares de create/update)

| Controller | Endpoint | Roles atuais | Deveria ser |
|---|---|---|---|
| `produto.controller.ts:53` | `POST /produtos` | `[ADMIN, GERENTE]` | `[ADMIN]` |
| `produto.controller.ts:85` | `PATCH /produtos/:id` | `[ADMIN, GERENTE]` | `[ADMIN]` |
| `mesa.controller.ts:57` | `POST /mesas` | `[ADMIN, GERENTE]` | `[ADMIN]` |
| `mesa.controller.ts:106` | `PATCH /mesas/:id` | `[ADMIN, GERENTE]` | `[ADMIN]` |

### Permissões alinhadas (não alterar)

Todas as demais permissões do GERENTE — operacionais, financeiras, de supervisão — estão alinhadas com a persona documentada de "Supervisor Operacional".

---

## Uso Real

**Não foi encontrada nenhuma fonte de dados confiável para quantificar uso real do GERENTE nas operações de create/update de produto e mesa nos últimos 30 dias.**

Razões:

1. `AuditLog` não registra `cargo` do ator
2. `ProdutoService` e `MesaService` não chamam `auditService.log()` para create/update
3. Logs de aplicação (Winston) não são estruturados por cargo
4. Não existe instrumento de rastreamento por cargo em operações CRUD de mesa/produto

### Instrumentação futura proposta

Para habilitar auditorias futuras por cargo, recomenda-se implementar em `ProdutoService.create()`, `ProdutoService.update()`, `MesaService.create()` e `MesaService.update()`:

```typescript
await this.auditService.log({
  action: AuditAction.CREATE,
  entityName: 'Produto',
  entityId: produto.id,
  funcionarioEmail: actorEmail,
  // PROPOSTA: adicionar campo 'actorCargo' ao DTO de log
  description: `Produto criado por ${actorCargo}`,
  tenantId,
});
```

Isso exigiria que o controller passe `actorCargo` e `actorEmail` para o serviço (atualmente `actorCargo` já é extraído do `req.user` no controller mas é ignorado).

---

## Impacto

### Se remover produto.create e produto.update do GERENTE

- **Backend:** 2 linhas alteradas em `produto.controller.ts`
- **Frontend:** zero alterações necessárias (layout admin já bloqueia)
- **E2E:** adicionar 2 testes negativos (GERENTE → 403) e 2 positivos (ADMIN → 200/201)
- **Tenants produção:** risco desconhecido por ausência de audit trail por cargo

### Se remover mesa.create e mesa.update do GERENTE

- **Backend:** 2 linhas alteradas em `mesa.controller.ts`
- **Frontend:** remoção do link "Gestão" do `adminTabs` do `TabBar` para GERENTE (ou criação de `gerenteTabs` separado)
- **E2E:** adicionar 2 testes negativos (GERENTE → 403) e 2 positivos (ADMIN → 200/201)
- **Tenants produção:** risco desconhecido por ausência de audit trail por cargo

---

## Código Legado

Ver FASE 6 acima para lista completa. Resumo de prioridade:

| Prioridade | Item |
|---|---|
| 🔴 Alto | `TabBar.tsx` — link Gestão para GERENTE mostra card "Acesso Negado" (UX quebrada pós Sprint 1.2) |
| 🟠 Médio | `produto.controller.ts` e `mesa.controller.ts` — permissões divergentes |
| 🟡 Baixo | `docs/current/PERMISSOES.md` — tabela desatualizada |
| 🟡 Baixo | `frontend/src/types/funcionario.ts` — comentário desatualizado |
| 🟡 Baixo | `ambiente.controller.ts` — GERENTE ausente em GET mas frontend tenta buscar |

---

## Conclusão

### É seguro remover as permissões administrativas do GERENTE?

**PARCIALMENTE SIM, com condição.**

Detalhamento por permissão:

| Permissão | Seguro remover? | Condição |
|---|---|---|
| `produto.create` (GERENTE) | ✅ SIM | Adicionar teste negativo (GERENTE → 403) antes do deploy |
| `produto.update` (GERENTE) | ✅ SIM | Idem acima |
| `mesa.create` (GERENTE) | ✅ SIM | Adicionar teste negativo + corrigir TabBar antes do deploy |
| `mesa.update` (GERENTE) | ✅ SIM | Idem acima |

**Justificativa técnica:**

1. **Nenhuma tela no frontend expõe essas operações para GERENTE** — o Sidebar filtra por cargo e nunca exibiu `/dashboard/admin/cardapio` ou `/dashboard/admin/mesas` para GERENTE. O layout admin (Sprint 1.2) agora reforça esse bloqueio via `RoleGuard`.

2. **Não há evidence de uso** — nenhum audit trail registra operações por cargo. Isso é uma limitação da infraestrutura de observabilidade, não uma evidência de uso.

3. **A persona documentada não inclui essas operações** — `PERMISSOES.md` versão 1.0 (2026-02-11) define GERENTE como "Supervisão operacional. Relatórios, pedidos, comandas. **Sem configurações admin.**" A tabela da seção 3.1 que marca GERENTE como ✅ em criar/editar mesa/produto é uma inconsistência interna do documento que deve ser corrigida junto com a remoção.

4. **O rollback é simples** — restaurar duas linhas em cada controller. Não envolve migration de banco, mudança de schema, ou alteração de dados.

**Condição obrigatória antes do deploy de remoção:**  
Criar testes negativos automatizados (backend + E2E) que garantam GERENTE recebe 403 em `POST /produtos`, `PATCH /produtos/:id`, `POST /mesas` e `PATCH /mesas/:id`, e que ADMIN continua recebendo 201/200. Sem esses testes, a remoção não tem proteção contra regressão futura.

---

## Critério de Aceitação

- [x] Nenhum código alterado
- [x] Nenhuma migration criada
- [x] Nenhuma tabela alterada
- [x] Nenhum deploy realizado
- [x] Permissões reais mapeadas (FASE 1 e FASE 2)
- [x] Uso real auditado — limitação documentada, nenhum dado inventado (FASE 3)
- [x] Impacto analisado (FASE 5)
- [x] Código legado identificado (FASE 6)
- [x] Relatório criado
