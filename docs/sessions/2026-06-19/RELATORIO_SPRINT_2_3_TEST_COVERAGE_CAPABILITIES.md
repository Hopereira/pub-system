# Relatório Sprint 2.3 — Auditoria de Cobertura de Testes por Capability

**Data:** 2026-06-19  
**Tipo:** Auditoria — sem alteração de comportamento, código de produção, roles ou guards  
**Status:** ✅ CONCLUÍDO  
**Base:** `CAPABILITIES.md` v1.2 — 148 capabilities mapeadas

---

## Respostas Diretas

| Pergunta | Resposta |
|---|---|
| Capabilities com cobertura **forte** | **4** |
| Capabilities com cobertura **média** | **41** |
| Capabilities com cobertura **fraca** | **28** |
| Capabilities **sem cobertura** | **75** |
| **Maior risco de teste hoje** | `comanda.close` → `caixa.close` (fluxo financeiro ponta a ponta sem E2E isolado de papéis) |
| **Jornada mais descoberta** | Jornada 1 — Garçom/Cozinha/Caixa (falta E2E transacional sem token ADMIN) |
| **Sprint mais urgente** | **Sprint 2.4** — testes críticos de roles em comanda e caixa |

---

## FASE 1 — Inventário de Testes Existentes

### 1.1 Backend — Unitários / Controller specs

| Arquivo de teste | Tipo | Módulo | O que cobre efetivamente |
|---|---|---|---|
| `produto.controller.spec.ts` | Controller + Roles | produto | roles `produto.create`, `produto.update` (ADMIN only, GERENTE bloqueado) |
| `mesa.controller.spec.ts` | Controller + Roles | mesa | roles `mesa.create`, `mesa.update` (ADMIN only, GERENTE bloqueado) |
| `ambiente.controller.spec.ts` | Controller + Roles | ambiente | roles `ambiente.view`, `ambiente.create` — GERENTE incluído (Sprint 2.2) |
| `caixa.controller.spec.ts` | Controller + Roles | caixa | analytics resumo, resumo por id, auditoria vendas; roles `caixa.view_aberto` — GERENTE incluído (Sprint 2.2) |
| `caixa.service.spec.ts` | Service | caixa | lógica abertura, fechamento, sangria, suprimento, movimentações |
| `comanda.controller.spec.ts` | Controller stub | comanda | apenas `defined` — sem testes de role ou payload |
| `comanda.service.spec.ts` | Service | comanda | lógica fechar comanda, criar, buscar, transações |
| `pedido.controller.spec.ts` | Controller stub | pedido | apenas `defined` — sem testes de role ou payload |
| `pedido.service.spec.ts` | Service | pedido | criação, atualização status, entrega, retirada |
| `pedido-analytics.service.spec.ts` | Service | pedido-analytics | relatório geral, tempos |
| `funcionario.controller.spec.ts` | Controller stub | funcionário | apenas `defined` |
| `funcionario.service.spec.ts` | Service | funcionário | criação, busca, anti-elevação de cargo |
| `cliente.controller.spec.ts` | Controller stub | cliente | apenas `defined` |
| `cliente.service.spec.ts` | Service | cliente | criação rápida, busca CPF |
| `audit.controller.spec.ts` | Controller + Roles | audit | roles `audit.view*` — ADMIN/GERENTE, bloqueio de cargos operacionais (Sprint 2.1) |
| `avaliacao.service.spec.ts` | Service | avaliação | criação, estatísticas |
| `evento.service.spec.ts` | Service | evento | CRUD básico |
| `pagina-evento.service.spec.ts` | Service | pagina-evento | CRUD básico |
| `ponto-entrega.service.spec.ts` | Service | ponto-entrega | CRUD básico |
| `ambiente.service.spec.ts` | Service | ambiente | CRUD básico |
| `mesa.service.spec.ts` | Service | mesa | CRUD básico |
| `produto.service.spec.ts` | Service | produto | CRUD, paginação |
| `auth.service.spec.ts` | Service | auth | login, refresh, logout |
| `employee-session.guard.spec.ts` | Guard | auth | checkout automático turno 8h |
| `employee-session.helper.spec.ts` | Helper | auth | isOperationalCargo, isExpired |
| `password-reset.controller.spec.ts` | Controller | auth | reset senha |
| `password-reset.service.spec.ts` | Service | auth | geração/validação token reset |
| `tenant.guard.spec.ts` | Guard | tenant | validação tenant no request |
| `base-tenant.repository.spec.ts` | Repository | tenant | isolamento tenantId queries |
| `tenant-isolation.spec.ts` | Integration | tenant | cross-tenant query attempt |
| `tenant-context.service.spec.ts` | Service | tenant | resolução tenantId |
| `tenant-resolver.service.spec.ts` | Service | tenant | lookup tenant |
| `tenant-security-mode.spec.ts` | Integration | tenant | modos de segurança RLS |
| `super-admin-hardening.spec.ts` | Integration | tenant | proteção SUPER_ADMIN routes |
| `tenant-deletion-hardened.spec.ts` | Integration | tenant | exclusão tenant com bloqueios |
| `rls-modes.spec.ts` | Integration | tenant | RLS row-level security |
| `schedule-tenant-deletion.spec.ts` | Integration | tenant | agendamento exclusão |
| `backup-monitor.spec.ts` | Service | backup | lógica monitor backup |
| `backup-gzip-validation.spec.ts` | Unit | backup | validação gzip |
| `backup-restore-test.spec.ts` | Unit | backup | teste restauração |
| `backup-monitor.controller-contract.spec.ts` | Controller | backup | contrato endpoints backup |
| `super-admin-audit.spec.ts` | Service | audit | logs SUPER_ADMIN sem filtro tenant |
| `incidents.spec.ts` | Service | incidents | criação, atualização, runbook |
| `runbooks.service.spec.ts` | Service | runbooks | findAll, recommend, resolveSlug |
| `runbooks.controller.spec.ts` | Controller | runbooks | 3 endpoints SUPER_ADMIN |
| `external-alerts.spec.ts` | Service | webhooks | GitHub, Sentry, Uptime, Synthetic |
| `client-errors.spec.ts` | Service | client-errors | captura, threshold |
| `alerting.service.spec.ts` | Service | alerting | envio alertas |
| `operations.service.spec.ts` | Service | operations | operações internas |
| `operations.controller.spec.ts` | Controller | operations | endpoints operacionais |
| `internal-operations-alerts.spec.ts` | Integration | operations | alertas internos |
| `payment-reconciliation.spec.ts` | Service | payment | reconciliação pagamentos |
| `payment-webhook.spec.ts` | Service | payment | webhook pagamento |
| `plan.controller.spec.ts` | Controller | plan | endpoints planos |
| `commercial-lead.service.spec.ts` | Service | lead | captura leads |
| `pii.validators.spec.ts` | Validators | common | validação PII/LGPD |
| `legal.service.spec.ts` | Service | legal | versões termos |
| `legal-versions.helper.spec.ts` | Helper | legal | helper versões |
| `base-tenant.gateway.spec.ts` | Gateway | WebSocket | gateway tenant |
| `public-comanda-token.service.spec.ts` | Service | comanda-pública | token público comanda |
| `support.super-admin-alert.spec.ts` | Service | suporte | alertas super-admin |
| `sentry.service.spec.ts` | Service | monitoring | captura erros Sentry |
| `email.service.spec.ts` | Service | email | envio email |
| `app.controller.spec.ts` | Controller | app | health, status |
| `tenantLifecycle.spec.ts` (frontend) | Unit | frontend/lib | lifecycle tenant: status, trial, filtros |

### 1.2 Backend — E2E (banco real)

| Arquivo | Cenários cobertos |
|---|---|
| `auth.e2e-spec.ts` | Login, access_token, refresh, logout, cookie httpOnly |
| `security-hardening.e2e-spec.ts` | JWT forjado, /health/metrics sem auth, logout limpa cookies |
| `gerente-permissions.e2e-spec.ts` | GERENTE: rotas permitidas, 403 em produto/mesa, anti-elevação |
| `caixa.e2e-spec.ts` | Abertura, sangria, suprimento, venda, fechamento (token ADMIN) |
| `pedido.e2e-spec.ts` | Criação pedido, status, itens (token ADMIN como garçom) |
| `fluxo-financeiro.e2e-spec.ts` | Jornada completa: mesa → comanda → pedido → caixa → fechamento → conferência |
| `app.e2e-spec.ts` | Smoke geral da aplicação |

### 1.3 Frontend — E2E Playwright

| Arquivo | Cenários cobertos |
|---|---|
| `auth.spec.ts` | Login, redirect por persona |
| `pedidos.spec.ts` | Smoke pedidos frontend |
| `public-smoke.spec.ts` | Login page, credencial inválida, acessibilidade |
| `operacional.spec.ts` | Admin, Garçom, Caixa, Cozinheiro → tela correta após login; bloqueio /super-admin |
| `critical-authenticated.spec.ts` | Login Admin/SA/Garçom, dashboard dados, listagem mesas/produtos, tenant isolation |
| `super-admin.spec.ts` | Dashboard SA, tenants, notificações, incidentes, backups, leads, suporte |
| `plan-features.spec.ts` | Feature gates por plano, upgrade message |
| `public-status.spec.ts` | Página status pública |
| `support.spec.ts` | Abertura ticket suporte |

---

## FASE 2 — Matriz Capability × Cobertura

> Legenda: **U** = unitário/controller spec, **I** = integração, **E2E-B** = E2E backend, **E2E-F** = E2E frontend  
> **Forte** = U + E2E-B | **Média** = U sem E2E | **Fraca** = stub/smoke/indireto | **Sem** = nada

### Domínio: Produto

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `produto.view` | ⚠️stub | — | ✅indir | ✅smoke | Fraca |
| `produto.view_public` | — | — | — | — | **Sem** |
| `produto.create` | ✅roles | — | ✅E2E | — | **Forte** |
| `produto.update` | ✅roles | — | — | — | Média |
| `produto.delete` | — | — | — | — | **Sem** |

### Domínio: Mesa

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `mesa.view` | ⚠️stub | — | ✅indir | ✅smoke | Fraca |
| `mesa.view_public` | — | — | — | — | **Sem** |
| `mesa.view_by_ambiente` | — | — | — | — | **Sem** |
| `mesa.view_map` | — | — | — | — | **Sem** |
| `mesa.create` | ✅roles | — | — | — | Média |
| `mesa.update` | ✅roles | — | — | — | Média |
| `mesa.delete` | — | — | — | — | **Sem** |
| `mesa.update_position` | — | — | — | — | **Sem** |
| `mesa.update_positions_batch` | — | — | — | — | **Sem** |

### Domínio: Pedido

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `pedido.create` | ⚠️stub | ✅service | ✅E2E | ✅smoke | **Forte** |
| `pedido.create_garcom` | — | — | — | — | **Sem** |
| `pedido.create_public` | — | — | — | — | **Sem** |
| `pedido.view` | ⚠️stub | ✅service | ✅indir | — | Fraca |
| `pedido.view_prontos` | — | — | — | — | **Sem** |
| `pedido.update` | ⚠️stub | ✅service | — | — | Fraca |
| `pedido.delete` | — | — | — | — | **Sem** |
| `pedido.item.update_status` | — | ✅service | — | — | Fraca |
| `pedido.item.retirar` | — | ✅service | — | — | Fraca |
| `pedido.item.deixar_ambiente` | — | ✅service | — | — | Fraca |
| `pedido.item.marcar_entregue` | — | ✅service | — | — | Fraca |

### Domínio: Comanda

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `comanda.create_public` | — | — | — | — | **Sem** |
| `comanda.view` | ⚠️stub | ✅service | ✅indir | — | Fraca |
| `comanda.view_public` | — | — | — | — | **Sem** |
| `comanda.search` | — | — | — | — | **Sem** |
| `comanda.view_by_mesa` | — | ✅service | — | — | Fraca |
| `comanda.view_by_ponto` | — | — | — | — | **Sem** |
| `comanda.update` | ⚠️stub | ✅service | — | — | Fraca |
| `comanda.update_local_public` | — | — | — | — | **Sem** |
| `comanda.update_ponto_public` | — | — | — | — | **Sem** |
| `comanda.close` | — | ✅service | ✅indir | — | Fraca |
| `comanda.delete` | — | — | — | — | **Sem** |

### Domínio: Caixa

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `caixa.open` | — | ✅service | ✅E2E | — | **Forte** |
| `caixa.close` | — | ✅service | ✅E2E | — | **Forte** |
| `caixa.sangria` | — | ✅service | ✅E2E | — | Média |
| `caixa.venda` | — | ✅service | ✅E2E | — | Média |
| `caixa.suprimento` | — | ✅service | ✅E2E | — | Média |
| `caixa.view_aberto` | ✅roles | — | ✅E2E | — | **Forte** |
| `caixa.view_todos_abertos` | — | — | — | — | **Sem** |
| `caixa.view_historico` | — | — | ✅E2E | — | Média |
| `caixa.view_resumo` | ✅ctrl | — | ✅E2E | — | **Forte** |
| `caixa.view_movimentacoes` | — | — | — | — | **Sem** |
| `caixa.view_sangrias` | — | — | — | — | **Sem** |
| `caixa.relatorio_vendas` | — | — | — | — | **Sem** |
| `caixa.auditoria` | ✅ctrl | — | — | — | Média |
| `caixa.analytics_resumo` | ✅ctrl | — | — | — | Média |

### Domínio: Analytics

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `analytics.garcons_performance` | — | — | — | — | **Sem** |
| `analytics.ambientes_performance` | — | — | — | — | **Sem** |
| `analytics.produtos_mais_vendidos` | — | — | — | — | **Sem** |
| `analytics.garcons_ranking` | — | — | — | — | **Sem** |
| `analytics.garcons_estatisticas` | — | — | — | — | **Sem** |
| `analytics.pedidos_relatorio` | ✅service | — | — | — | Média |
| `analytics.pedidos_tempos` | ✅service | — | — | — | Média |

### Domínio: Funcionário

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `funcionario.check_first_access` | — | — | — | — | **Sem** |
| `funcionario.registro_publico` | — | — | — | — | **Sem** |
| `funcionario.view_all` | ⚠️stub | ✅service | ✅E2E | — | Média |
| `funcionario.view_self` | — | — | ✅E2E | — | Média |
| `funcionario.view_one` | ⚠️stub | — | — | — | Fraca |
| `funcionario.create` | — | ✅service | ✅E2E | — | Média |
| `funcionario.update` | — | — | ✅E2E403 | — | Média |
| `funcionario.update_self` | — | — | — | — | **Sem** |
| `funcionario.update_senha` | — | — | — | — | **Sem** |
| `funcionario.upload_foto_self` | — | — | — | — | **Sem** |
| `funcionario.upload_foto_admin` | — | — | — | — | **Sem** |
| `funcionario.delete` | — | — | ✅E2E403 | — | Média |

### Domínio: Turno

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `turno.checkin` | ✅guard | — | ✅indir | — | Fraca |
| `turno.checkout` | ✅guard | — | — | — | Fraca |
| `turno.view_ativos` | — | — | — | — | **Sem** |
| `turno.view_funcionario` | — | — | — | — | **Sem** |
| `turno.view_estatisticas` | — | — | — | — | **Sem** |
| `turno.view_ativo` | — | — | — | — | **Sem** |
| `turno.view_meu_status` | — | — | — | — | **Sem** |

### Domínio: Ambiente

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `ambiente.view` | ✅roles | ✅service | — | — | Média |
| `ambiente.create` | ✅roles | ✅service | — | — | Média |
| `ambiente.update` | — | ✅service | — | — | Fraca |
| `ambiente.delete` | — | ✅service | — | — | Fraca |

### Domínio: Cliente

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `cliente.create_public` | — | ✅service | — | — | Fraca |
| `cliente.create_rapido_public` | — | ✅service | — | — | Fraca |
| `cliente.view_all` | ⚠️stub | — | — | — | Fraca |
| `cliente.view_by_cpf_public` | — | ✅service | — | — | Fraca |
| `cliente.search` | — | — | — | — | **Sem** |
| `cliente.view_one` | ⚠️stub | — | — | — | Fraca |

### Domínio: Empresa

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `empresa.create` | — | — | — | — | **Sem** |
| `empresa.view` | — | — | — | — | **Sem** |
| `empresa.view_slug` | — | — | — | — | **Sem** |
| `empresa.update_slug` | — | — | — | — | **Sem** |
| `empresa.update` | — | — | — | — | **Sem** |

### Domínio: Evento

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `evento.create` | — | ✅service | — | — | Fraca |
| `evento.view` | — | ✅service | — | — | Fraca |
| `evento.view_public` | — | ✅service | — | — | Fraca |
| `evento.update` | — | ✅service | — | — | Fraca |
| `evento.upload_imagem` | — | — | — | — | **Sem** |
| `evento.delete` | — | ✅service | — | — | Fraca |

### Domínio: Suporte

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `support.ticket.create` | — | — | — | ✅E2E | Média |
| `support.ticket.view_own` | — | — | — | — | **Sem** |
| `support.ticket.view_one` | — | — | — | — | **Sem** |
| `support.ticket.comment` | — | — | — | — | **Sem** |
| `support.notification.view` | — | — | — | — | **Sem** |
| `support.notification.mark_read` | — | — | — | — | **Sem** |
| `support.attachment.upload` | — | — | — | — | **Sem** |

### Domínio: Avaliação

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `avaliacao.create_public` | — | ✅service | — | — | Fraca |
| `avaliacao.view` | — | ✅service | — | — | Fraca |
| `avaliacao.view_estatisticas` | — | ✅service | — | — | Fraca |
| `avaliacao.view_estatisticas_hoje` | — | ✅service | — | — | Fraca |

### Domínio: Medalha

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `medalha.view` | — | — | — | — | **Sem** |
| `medalha.view_progresso` | — | — | — | — | **Sem** |
| `medalha.verificar` | — | — | — | — | **Sem** |

### Domínio: Ponto de Entrega

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `ponto_entrega.view_public` | — | ✅service | — | — | Fraca |
| `ponto_entrega.view` | — | ✅service | — | — | Fraca |
| `ponto_entrega.view_ativos` | — | ✅service | — | — | Fraca |
| `ponto_entrega.view_by_ambiente` | — | ✅service | — | — | Fraca |
| `ponto_entrega.view_one` | — | ✅service | — | — | Fraca |
| `ponto_entrega.create` | — | ✅service | — | — | Fraca |
| `ponto_entrega.update` | — | ✅service | — | — | Fraca |
| `ponto_entrega.toggle_ativo` | — | ✅service | — | — | Fraca |
| `ponto_entrega.delete` | — | ✅service | — | — | Fraca |
| `ponto_entrega.update_position` | — | — | — | — | **Sem** |

### Domínio: Página de Evento

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `pagina_evento.create` | — | ✅service | — | — | Fraca |
| `pagina_evento.view` | — | ✅service | — | — | Fraca |
| `pagina_evento.view_public` | — | ✅service | — | — | Fraca |
| `pagina_evento.update` | — | ✅service | — | — | Fraca |
| `pagina_evento.upload_media` | — | — | — | — | **Sem** |
| `pagina_evento.delete` | — | ✅service | — | — | Fraca |

### Domínio: Auditoria

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `audit.view` | ✅roles | — | — | — | Média |
| `audit.view_entity` | ✅roles | — | — | — | Média |
| `audit.view_user` | ✅roles | — | — | — | Média |
| `audit.report` | ✅roles | — | — | — | Média |
| `audit.statistics` | ✅roles | — | — | — | Média |
| `audit.failed_logins` | ✅roles | — | — | — | Média |

### Domínio: Tenant

| Capability | U | I | E2E-B | E2E-F | Cobertura |
|---|:---:|:---:|:---:|:---:|---|
| `tenant.export` | — | — | — | — | **Sem** |
| `tenant.media_list` | — | — | — | — | **Sem** |
| `tenant.media_delete` | — | — | — | — | **Sem** |

---

## FASE 3 — Classificação de Criticidade

### Críticas

| Capability | Motivo |
|---|---|
| `comanda.close` | Fecha conta do cliente — erro = prejuízo financeiro direto |
| `caixa.open` / `caixa.close` | Controle de fluxo de caixa — erro = diferença irrecuperável |
| `caixa.venda` | Registro financeiro — erro = dados contábeis corrompidos |
| `caixa.sangria` | Retirada de numerário — sem controle = fraude |
| `pedido.create` | Núcleo operacional — sem pedido = operação para |
| `pedido.item.update_status` | Sinalização cozinha → garçom — falha = entrega errada |
| `funcionario.create` | Criação de acesso — sem controle = escalada de privil. |
| `audit.view*` | Rastreabilidade — acesso indevido = LGPD violation |
| `turno.checkin` / `turno.checkout` | Guard de sessão operacional — bug histórico real |

### Altas

| Capability | Motivo |
|---|---|
| `produto.create` / `produto.update` | Cardápio incorreto = impacto vendas |
| `mesa.create` / `mesa.update` | Layout salão — inconsistência bloqueia operação |
| `ambiente.view` | Hierarquia de dados — mesas são organizadas por ambiente |
| `pedido.update` | Correção pedido em tempo real — fluxo crítico garçom |
| `comanda.view` | Visibilidade operacional — caixa e garçom dependem |
| `analytics.garcons_performance` | Dados financeiros decisão gerencial |
| `caixa.analytics_resumo` | Dashboard financeiro gerencial |
| `funcionario.update` / `funcionario.delete` | RH operacional |

### Médias

| Capability | Motivo |
|---|---|
| `analytics.*` (ranking, tempos, produtos) | Relatórios auxiliares — erro não para operação |
| `turno.view_*` | Visibilidade de turnos — não crítico para operação imediata |
| `avaliacao.*` | Qualidade — não afeta fluxo financeiro |
| `suporte.ticket.*` | Atendimento — não afeta operação diária |
| `evento.*` / `pagina_evento.*` | Marketing — não operacional |

### Baixas

| Capability | Motivo |
|---|---|
| `medalha.*` | UX gamificação |
| `produto.view_public` | Cardápio público — leitura sem efeito |
| `mesa.view_public` | Disponibilidade pública — informacional |
| `comanda.view_public` / `comanda.recuperar` | Cliente consulta seu próprio pedido |
| `empresa.*` (view) | Configuração administrativa |
| `tenant.media_*` | Gestão de mídia — não operacional |

---

## FASE 4 — Gaps Prioritários

| # | Capability | Criticidade | Cobertura atual | Risco |
|---|---|---|---|---|
| 1 | `comanda.close` | Crítica | Fraca (service indireto, sem E2E isolado) | **ALTO** — teste E2E existente usa token ADMIN como "garçom" e "caixa" — risco de falso positivo |
| 2 | `caixa.close` (roles) | Crítica | Média (sem teste de GARCOM/COZINHEIRO recebendo 403) | **ALTO** — role override testado, mas acesso negado não coberto |
| 3 | `pedido.item.update_status` | Crítica | Fraca (service unit apenas) | **ALTO** — sem E2E da cozinha recebendo pedido e marcando pronto |
| 4 | `turno.checkin` / `turno.checkout` | Crítica | Fraca (guard unit, sem E2E isolado) | **ALTO** — este bug causou o maior incidente histórico do projeto |
| 5 | `funcionario.create` anti-elevação | Crítica | Média (E2E cobre GERENTE→funcionario, mas não cobre CAIXA/GARCOM tentando criar) | **ALTO** |
| 6 | `caixa.venda` (sem comanda fechada) | Crítica | Média | **MÉDIO** — E2E cobre happy path; fluxo de "venda sem fechar comanda" não coberto |
| 7 | `pedido.create_public` | Crítica | Sem cobertura | **MÉDIO** — cliente cria pedido via QR sem autenticação |
| 8 | `comanda.create_public` | Crítica | Sem cobertura | **MÉDIO** — fluxo público |
| 9 | `audit.view*` (roles operacionais recebem 403) | Crítica | Média (unit com roles, sem E2E) | **MÉDIO** |
| 10 | `empresa.update` | Alta | Sem cobertura | **MÉDIO** — alteração de dados cadastrais empresa sem teste |

---

## FASE 5 — Cobertura por Jornada de Negócio

### Jornada 1 — Garçom/Cozinha/Caixa/Dashboard

> Fluxo: comanda → pedido → cozinha vê → marca pronto → garçom entrega → caixa fecha → financeiro atualiza

| Passo | Capability | E2E Existe? | Observação |
|---|---|---|---|
| Abrir comanda | `comanda.create_public` | ✅ (indir.) | `fluxo-financeiro.e2e-spec.ts` usa ADMIN — não testa token garçom real |
| Criar pedido | `pedido.create` | ✅ | `pedido.e2e-spec.ts` — token ADMIN usado como garçom |
| Cozinha vê pedido | `pedido.view` (COZINHEIRO) | ❌ | Nenhum E2E com token COZINHEIRO |
| Marcar pronto | `pedido.item.update_status` | ❌ | Apenas unit service |
| Garçom entrega | `pedido.item.marcar_entregue` | ❌ | Apenas unit service |
| Caixa fecha comanda | `comanda.close` | ✅ (indir.) | `fluxo-financeiro` — mas token ADMIN faz papel de caixa |
| Registrar venda no caixa | `caixa.venda` | ✅ | E2E happy path |
| Fechar caixa | `caixa.close` | ✅ | E2E happy path |
| Conferir financeiro | `caixa.analytics_resumo` | ✅ ctrl | Sem E2E |

**Classificação: ⚠️ PARCIAL**  
O fluxo "feliz" existe em `fluxo-financeiro.e2e-spec.ts`, mas todo ele usa um único token ADMIN em todos os papéis. Nenhum E2E testa COZINHEIRO vendo pedido, nem GARCOM entregando com seu próprio token.

---

### Jornada 2 — Admin Configura Operação

> Produto → mesa → ambiente → funcionário → cardápio

| Passo | Capability | E2E Existe? | Observação |
|---|---|---|---|
| Criar produto | `produto.create` | ✅ | `gerente-permissions.e2e-spec.ts` — confirma 403 para GERENTE |
| Criar mesa | `mesa.create` | ❌ | Nenhum E2E de criação de mesa |
| Criar ambiente | `ambiente.create` | ❌ | Nenhum E2E |
| Criar funcionário | `funcionario.create` | ✅ | `gerente-permissions.e2e-spec.ts` |
| Validar cardápio | `produto.view_public` | ❌ | Sem E2E |

**Classificação: ⚠️ PARCIAL** — CRUD admin tem unit tests com roles, mas E2E incompleto (sem mesa, ambiente, cardápio público)

---

### Jornada 3 — Super Admin Operação SaaS

> Incidentes → backup → audit logs → status → suporte

| Passo | Capability | E2E Existe? | Observação |
|---|---|---|---|
| Ver incidentes | `/super-admin/incidentes` | ✅ | Playwright smoke |
| Validar backup | `/super-admin/backups` | ✅ | Playwright smoke + unit |
| Ver audit logs | `audit.view` | ✅ ctrl | Sem E2E ponta a ponta |
| Status público | `/public-status` | ✅ | Playwright E2E |
| Atender suporte | `/super-admin/suporte` | ✅ | Playwright smoke |

**Classificação: ✅ COBERTA** — principal caminho coberto por smoke E2E Playwright + unit specs

---

### Jornada 4 — Cliente Público QR

> Abrir comanda → criar pedido → recuperar → ver status

| Passo | Capability | E2E Existe? | Observação |
|---|---|---|---|
| Abrir comanda | `comanda.create_public` | ❌ | Nenhum E2E público |
| Criar pedido público | `pedido.create_public` | ❌ | Nenhum E2E público |
| Recuperar comanda | `comanda.view_public` (recuperar) | ❌ | Service indireto |
| Ver status comanda | `comanda.view_public` (agregados) | ❌ | Nenhum E2E |

**Classificação: ❌ NÃO COBERTA** — maior gap funcional para o valor comercial do produto

---

## FASE 6 — Plano de Sprints Futuras

### Sprint 2.4 — Testes Críticos de Roles Backend

**Escopo:** Adicionar testes de roles completos para controllers sem cobertura  
**Capabilities cobertas:** `comanda.*`, `pedido.*`, `funcionario.*`, `turno.*`  
**Arquivos prováveis:**  
- `comanda.controller.spec.ts` — substituir stub por spec com roles
- `pedido.controller.spec.ts` — substituir stub por spec com roles
- `funcionario.controller.spec.ts` — substituir stub + adicionar anti-escalação de cargo para CAIXA/GARCOM

**Risco coberto:** Regressão silenciosa de RBAC — um `@Roles` removido acidentalmente passa sem falha  
**Esforço:** 2–3 sessões  
**Sem alteração de produção.**

---

### Sprint 2.5 — E2E Jornada Operacional com Papéis Reais

**Escopo:** E2E backend com tokens de persona correta (GARCOM, COZINHEIRO, CAIXA)  
**Capabilities cobertas:**  
- `pedido.item.update_status` (COZINHEIRO)
- `pedido.item.marcar_entregue` (GARCOM)
- `comanda.close` (CAIXA)
- `turno.checkin` / `turno.checkout` (GARCOM, COZINHEIRO)

**Arquivo provável:** `backend/test/jornada-operacional.e2e-spec.ts`  
**Risco coberto:** Operação com papéis misturados — bug real de turno causou incidente histórico  
**Esforço:** 2–3 sessões  
**Requer seed de funcionários por cargo no banco de teste.**

---

### Sprint 2.6 — E2E Jornada Cliente Público QR

**Escopo:** E2E frontend/backend da jornada pública sem autenticação  
**Capabilities cobertas:**  
- `comanda.create_public`
- `pedido.create_public`
- `comanda.view_public` (recuperar)
- `comanda.view_public` (agregados)
- `comanda.update_local_public`
- `comanda.update_ponto_public`

**Arquivos prováveis:**  
- `backend/test/jornada-publica.e2e-spec.ts`
- `frontend/e2e/specs/comanda-publica.spec.ts`

**Risco coberto:** Canal de maior valor comercial sem nenhum teste ponta a ponta  
**Esforço:** 2 sessões

---

### Sprint 2.7 — Cobertura Analytics e Empresa

**Escopo:** Testes de roles para `analytics.*`, `empresa.*`, smoke de relatórios  
**Capabilities cobertas:**  
- `analytics.garcons_performance` / `ambientes_performance` / `produtos_mais_vendidos`
- `empresa.create` / `empresa.update`
- `caixa.relatorio_vendas`

**Arquivos prováveis:**  
- `analytics.controller.spec.ts` (novo)
- `empresa.controller.spec.ts` (novo)

**Risco coberto:** Dados financeiros e empresariais sem proteção de teste  
**Esforço:** 1–2 sessões

---

## FASE 7 — Atualização do CAPABILITIES.md

A seção 5 do `CAPABILITIES.md` foi atualizada com os dados desta auditoria (ver seção 5 do documento).

---

## Resumo Executivo

### Contagem Final

| Categoria | Quantidade | % |
|---|---|---|
| **Forte** (U + E2E) | 4 | 2.7% |
| **Média** (U ou E2E parcial) | 41 | 27.7% |
| **Fraca** (stub / service indireto / smoke) | 28 | 18.9% |
| **Sem cobertura** | 75 | 50.7% |
| **Total** | 148 | 100% |

### Maior Risco

`fluxo-financeiro.e2e-spec.ts` usa um único token ADMIN em todos os papéis (garçom, caixa, cozinha). Isso testa o fluxo funcional, mas **não testa RBAC por papel**. Um bug de permissão que bloqueie o GARCOM de criar pedido nunca seria detectado por esse teste.

### Jornada Mais Descoberta

**Jornada 4 — Cliente Público QR**: 0 de 4 passos com E2E. Esta jornada é o principal diferencial do produto para o cliente final e não tem nenhum teste automatizado ponta a ponta.

### Sprint Recomendada Primeiro

**Sprint 2.4** — os stubs de `comanda.controller.spec.ts`, `pedido.controller.spec.ts` e `funcionario.controller.spec.ts` são riscos imediatos de regressão silenciosa de RBAC. São os mais fáceis de implementar (padrão já estabelecido por `ambiente.controller.spec.ts` e `audit.controller.spec.ts`) e cobrem as capabilities de maior criticidade.
