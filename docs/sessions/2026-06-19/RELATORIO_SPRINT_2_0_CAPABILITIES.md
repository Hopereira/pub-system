# Relatório da Sprint 2.0 — Auditoria Completa de Capabilities

**Data:** 2026-06-19  
**Sprint:** 2.0  
**Tipo:** Auditoria e Documentação (sem alterações de código)  
**Status:** ✅ Concluído

---

## 1. Objetivo da Sprint

Mapear todas as capabilities (ações atômicas) do Pub System a partir dos controllers backend, construir a primeira matriz oficial de permissões por capability, validar contra frontend e testes, e formalizar capabilities como fonte de verdade via documento oficial e ADR.

### Restrições observadas
- Zero alterações de código, roles, guards, banco ou frontend
- Apenas auditoria, mapeamento e documentação
- Zero alterações de comportamento do sistema

---

## 2. Entregáveis

| Entregável | Arquivo | Status |
|---|---|---|
| Capabilities document | `docs/current/CAPABILITIES.md` | ✅ Criado |
| ADR capabilities source of truth | `docs/adr/2026-06-19-capabilities-source-of-truth.md` | ✅ Criado |
| Este relatório | `docs/sessions/2026-06-19/RELATORIO_SPRINT_2_0_CAPABILITIES.md` | ✅ Criado |

---

## 3. Método de Auditoria

### Controllers auditados (tenant-scoped)

Todos os controllers em `backend/src/modulos/` foram lidos diretamente. A extração de capabilities foi feita inspecionando:

1. Método HTTP + rota → nome da capability (`produto.create` para `POST /produtos`)
2. `@Roles(...)` decorator → roles com acesso
3. Guards de nível do controller vs. guards de nível de rota (sobrescrita)
4. `@Public()` → rota sem autenticação
5. `FeatureGuard` + `@RequireFeature(...)` → gating por plano

### Controllers auditados

| Controller | Arquivo |
|---|---|
| ProdutoController | `produto/produto.controller.ts` |
| MesaController | `mesa/mesa.controller.ts` |
| PedidoController | `pedido/pedido.controller.ts` |
| ComandaController | `comanda/comanda.controller.ts` |
| CaixaController | `caixa/caixa.controller.ts` |
| AnalyticsController | `analytics/analytics.controller.ts` |
| PedidoAnalyticsController | `pedido/pedido-analytics.controller.ts` |
| FuncionarioController | `funcionario/funcionario.controller.ts` |
| TurnoController | `turno/turno.controller.ts` |
| AmbienteController | `ambiente/ambiente.controller.ts` |
| ClienteController | `cliente/cliente.controller.ts` |
| EmpresaController | `empresa/empresa.controller.ts` |
| EventoController | `evento/evento.controller.ts` |
| SupportController | `support/support.controller.ts` |
| AvaliacaoController | `avaliacao/avaliacao.controller.ts` |
| MedalhaController | `medalha/medalha.controller.ts` |
| PontoEntregaController | `ponto-entrega/ponto-entrega.controller.ts` |
| PaginaEventoController | `pagina-evento/pagina-evento.controller.ts` |
| AuditController | `audit/audit.controller.ts` |
| TenantSettingsController | `tenant-settings/tenant-settings.controller.ts` |

---

## 4. Resultados Quantitativos

### 4.1 Total de capabilities mapeadas

| Categoria | Quantidade |
|---|---|
| Capabilities públicas (sem autenticação) | **20** |
| Capabilities autenticadas sem `@Roles` (qualquer JWT) | **~18** |
| Capabilities com `@Roles` específico | **~110** |
| **Total geral** | **148** |

### 4.2 Distribuição por domínio

| Domínio | Total Capabilities | Com plano PRO |
|---|:---:|:---:|
| Comanda | 14 | ❌ |
| Pedido | 12 | ❌ |
| Funcionário | 12 | ❌ |
| Caixa | 14 | ❌ |
| Mesa | 10 | ❌ |
| Ponto de Entrega | 10 | ❌ |
| Produto | 6 | ❌ |
| Página de Evento | 8 | ❌ |
| Evento | 8 | ❌ |
| Suporte | 7 | ❌ |
| Analytics | 7 | ✅ |
| Turno | 7 | ✅ |
| Cliente | 7 | ❌ |
| Auditoria | 6 | ❌ |
| Empresa | 5 | ❌ |
| Ambiente | 5 | ❌ |
| Avaliação | 4 | ❌ |
| Medalha | 3 | ✅ |
| Configurações Tenant | 3 | ❌ |

### 4.3 Capabilities por role (excluindo SUPER_ADMIN)

| Role | Capabilities totais (estimado) | Domínios com acesso |
|---|:---:|:---:|
| ADMIN | ~128 (todas) | Todos |
| GERENTE | ~52 | pedido, comanda, caixa, analytics, funcionário, turno, cliente, suporte |
| CAIXA | ~28 | caixa, comanda, pedido (view), cliente, mesa (view), turno, ponto entrega, avaliação |
| GARCOM | ~25 | pedido, comanda, mesa, cliente (buscar), turno, analytics (ranking), medalha |
| COZINHEIRO/COZINHA | ~12 | pedido (view/status), ambiente, turno, avaliação hoje |
| BARTENDER | ~12 | idêntico ao COZINHEIRO |

---

## 5. Cobertura de Testes por Capability

### 5.1 Estado atual

| Tipo de Teste | Coverage |
|---|---|
| Testes unitários (controller specs) | **Parcial** — 11 specs existem, cobertura de roles em produto e mesa (Sprint 1.5) |
| Testes de integração | **Nenhum** identificado para capabilities |
| Testes E2E de capabilities | **Parcial** — `gerente-permissions.e2e-spec.ts` cobre ~15 capabilities do GERENTE |

### 5.2 Capabilities com cobertura E2E confirmada (GERENTE)

Cobertas em `backend/test/gerente-permissions.e2e-spec.ts`:

- `funcionario.view_all` — GERENTE pode listar funcionários ✅
- `funcionario.view_one` — GERENTE pode buscar por ID ✅
- `pedido.view` — GERENTE pode listar pedidos ✅
- `comanda.view` — GERENTE pode listar comandas ✅
- `mesa.view_map` — GERENTE pode ver mapa ✅
- `produto.create` — GERENTE recebe 403 ✅
- `produto.update` — GERENTE recebe 403 ✅
- `mesa.create` — GERENTE recebe 403 ✅
- `mesa.update` — GERENTE recebe 403 ✅
- `analytics.pedidos_relatorio` — GERENTE recebe 403 (implícito via ADMIN-only) ✅

### 5.3 Capabilities sem qualquer teste

- `analytics.*` (exceto via E2E GERENTE)
- `turno.*`
- `caixa.*` (parcial — spec básico existe mas sem role assertions)
- `suporte.*`
- `avaliacao.*`
- `medalha.*`
- `audit.*`
- `empresa.*`
- `evento.*`
- `pagina_evento.*`
- `ponto_entrega.*`
- `cliente.*`
- `ambiente.*` (spec básico sem role assertions)

---

## 6. Validação Frontend vs. Capabilities

### 6.1 Páginas que consomem capabilities

| Página Frontend | Capability(ies) consumida(s) | Roles na UI |
|---|---|---|
| `/dashboard/admin/cardapio` | `produto.create`, `produto.update`, `produto.delete`, `produto.view` | ADMIN |
| `/dashboard/admin/mesas` | `mesa.create`, `mesa.update`, `mesa.delete`, `mesa.view` | ADMIN |
| `/dashboard/admin/ambientes` | `ambiente.create`, `ambiente.update`, `ambiente.delete`, `ambiente.view` | ADMIN |
| `/dashboard/admin/funcionarios` | `funcionario.create`, `funcionario.update`, `funcionario.delete`, `funcionario.view_all` | ADMIN |
| `/dashboard/admin/empresa` | `empresa.view`, `empresa.update` | ADMIN |
| `/dashboard/admin/agenda-eventos` | `evento.create`, `evento.update`, `evento.delete`, `evento.view` | ADMIN |
| `/dashboard/admin/pontos-entrega` | `ponto_entrega.*` | ADMIN |
| `/dashboard/mapa/visualizar` | `mesa.view_map` | ADMIN, GERENTE, GARCOM, CAIXA |
| `/dashboard/mapa/configurar` | `mesa.update_position`, `mesa.update_positions_batch` | ADMIN |
| `/dashboard/gestaopedidos` | `pedido.view`, `pedido.update`, `pedido.item.update_status` | ADMIN, GERENTE |
| `/dashboard/comandas/:id` | `comanda.view`, `comanda.close` | ADMIN, GERENTE, CAIXA |
| `/caixa/*` | `caixa.*`, `comanda.close` | ADMIN, GERENTE, CAIXA |
| `/dashboard/operacional/:ambienteId` | `pedido.view`, `pedido.item.update_status` | COZINHEIRO, BARTENDER |
| `/dashboard/cardapio` | `produto.view` | Todos autenticados |

### 6.2 Capabilities sem UI identificada

| Capability | Observação |
|---|---|
| `audit.*` | Sem página no tenant frontend |
| `caixa.auditoria` | Sem página identificada |
| `avaliacao.view` | Sem página identificada |
| `turno.view_estatisticas` | Sem página identificada |
| `analytics.pedidos.relatorio-geral` | Sem página no tenant frontend |

---

## 7. Divergências Documentadas

### D1 — GERENTE ausente em `GET /ambientes`
- **Código:** `@Roles(ADMIN, GARCOM, CAIXA, COZINHEIRO, COZINHA, BARTENDER)` — GERENTE ausente
- **Impacto:** GERENTE recebe 403 ao tentar listar ambientes
- **Risco:** Médio — afeta capacidade de supervisão
- **Ação:** Sprint futura

### D2 — `AuditController` sem `@Roles`
- **Código:** `@UseGuards(JwtAuthGuard)` apenas — qualquer JWT pode ler logs de auditoria
- **Impacto:** GARCOM, BARTENDER, COZINHEIRO podem ler logs de auditoria e logins falhados
- **Risco:** Alto — vazamento de informações sensíveis
- **Ação:** Prioritária — adicionar `@Roles(ADMIN, GERENTE)` em sprint de segurança

### D3 — `GET /analytics/pedidos/relatorio-geral` — GERENTE ausente
- **Código:** `@Roles(ADMIN)` em `PedidoAnalyticsController`
- **Impacto:** GERENTE não pode ver relatório completo de pedidos
- **Risco:** Baixo — pode ser intencional
- **Ação:** Discussão de negócio

### D4 — `GET /analytics/pedidos/tempos` — GERENTE ausente
- **Código:** `@Roles(ADMIN, GARCOM)` — GERENTE ausente
- **Risco:** Baixo
- **Ação:** Sprint futura

### D5 — Duplicação em `ClienteController`
- **Código:** Dois `@Get()` handlers sem separação clara
- **Risco:** Baixo — funcional mas confuso
- **Ação:** Refatoração futura

### D6 — `GET /caixa/aberto` exclui GERENTE
- **Código:** Controller tem `@Roles(ADMIN, GERENTE, CAIXA)`, mas rota `GET /caixa/aberto` sobrescreve com `@Roles(ADMIN, CAIXA, GARCOM, COZINHEIRO, COZINHA, BARTENDER)` — GERENTE ausente na sobrescrita
- **Risco:** Médio — GERENTE não consegue consultar caixa aberto
- **Ação:** Verificar e corrigir em sprint futura

---

## 8. Respostas às Perguntas da Sprint

### Q1: Quantas capabilities existem no sistema?
**R: 148 capabilities** mapeadas — 20 públicas, 128 autenticadas.

### Q2: Quantas capabilities têm cobertura de testes?
**R: ~15 capabilities** têm cobertura E2E (concentradas no GERENTE). Cobertura unitária parcial em produto, mesa, pedido, comanda, caixa, funcionário, ambiente. Estimativa global: **~30 capabilities cobertas (~20%)**.

### Q3: Quantas capabilities têm representação na UI?
**R: ~80–90 capabilities** têm páginas correspondentes no frontend. ~10–15 capabilities existem no backend sem UI identificada.

### Q4: Quantas divergências foram encontradas?
**R: 6 divergências** formalmente documentadas (D1–D6). A mais crítica é D2 (AuditController sem roles — risco de segurança).

### Q5: O sistema está pronto para evolução do RBAC?
**R: Parcialmente.** 

**Favorável:**
- Capabilities mapeadas e documentadas (148 no total)
- ADR formalizando capabilities como fonte de verdade
- `RolesGuard` centralizado e extensível
- Nenhum controle de acesso espalhado no código de negócio (services)

**Desfavorável:**
- Capabilities não são entidades de primeira classe no código
- Faltam testes para ~80% das capabilities
- 6 divergências abertas
- Capabilities são estáticas — qualquer mudança exige código
- Não há mecanismo de discovery automático (ex: scraping dos decorators em CI)

**Recomendação:** antes de implementar RBAC dinâmico, fechar D2 (segurança), aumentar cobertura de testes de capabilities para >60%, e resolver D1 e D6.

---

## 9. Artefatos Produzidos

| Arquivo | Tipo | Descrição |
|---|---|---|
| `docs/current/CAPABILITIES.md` | Documento oficial | Matriz completa de 148 capabilities, divergências, cobertura de testes e UI |
| `docs/adr/2026-06-19-capabilities-source-of-truth.md` | ADR | Decisão formal de adotar capabilities como fonte de verdade |
| `docs/sessions/2026-06-19/RELATORIO_SPRINT_2_0_CAPABILITIES.md` | Relatório | Este documento |

### Artefatos NÃO produzidos (fora do escopo)

- Nenhuma alteração de código
- Nenhuma alteração de banco de dados
- Nenhum teste novo
- Nenhuma alteração de roles, guards ou decorators

---

## 10. Próximas Sprints Recomendadas

| Prioridade | Sprint | Objetivo |
|---|---|---|
| 🔴 Alta | Sprint 2.1 — Segurança Audit | Adicionar `@Roles(ADMIN, GERENTE)` em `AuditController` (D2) |
| 🟡 Média | Sprint 2.2 — Fix Ambiente + Caixa | Adicionar GERENTE em `GET /ambientes` (D1) e `GET /caixa/aberto` (D6) |
| 🟢 Normal | Sprint 2.3 — Testes de Capabilities | Criar suite de testes E2E cobrindo capabilities críticas de ADMIN, CAIXA, GARCOM |
| 🟢 Normal | Sprint 2.4 — UI de Auditoria | Criar página de auditoria no tenant para ADMIN/GERENTE |
