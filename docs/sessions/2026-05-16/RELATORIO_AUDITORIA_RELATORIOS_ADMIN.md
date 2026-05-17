# Relatório de Auditoria — Relatórios ADMIN do Tenant

**Data:** 2026-05-16  
**Auditor:** Cascade (leitura-only — nenhum arquivo alterado)  
**Status:** ✅ AUDITORIA CONCLUÍDA

---

## Objetivo

Auditar dados e endpoints de relatórios já existentes no backend e não implementados ou não aproveitados no frontend da tela `/dashboard/relatorios`.

---

## Evidência visual

| Item | Valor |
|------|-------|
| Tela auditada | `/dashboard/relatorios` |
| Tenant de referência | `pub-demo` (ENTERPRISE) |
| Perfil | ADMIN |
| Plano mínimo para acesso | PRO (Feature.ANALYTICS) |
| O que aparece hoje | Métricas principais, Produtos mais vendidos, Performance de Garçons (vazia), Performance de Ambientes, Produtos menos vendidos |
| O que **não** aparece | Pedidos por hora, Pedidos por dia da semana, Tempos detalhados, Ranking de garçons, Exportar (sem implementação) |

---

## Documentação consultada

| Documento | Status |
|-----------|--------|
| `.windsurf/workflows/protocolo.md` | ✅ Lido |
| `.windsurf/workflows/regra-de-ouro.md` | ✅ Lido |
| `docs/README.md` | ✅ Lido |
| `docs/plans/tenant-plan-feature-access.md` | ✅ Lido via memória de sessão |
| `docs/sessions/2026-05-16/` | ✅ Sessão atual |

---

## Arquivos analisados

| Arquivo | Motivo |
|---------|--------|
| `frontend/src/app/(protected)/dashboard/relatorios/page.tsx` | Tela principal de relatórios |
| `frontend/src/services/analyticsService.ts` | Serviços de API de analytics |
| `frontend/src/types/analytics.ts` | Tipos/interfaces do frontend |
| `backend/src/modulos/pedido/pedido-analytics.controller.ts` | Controller canônico |
| `backend/src/modulos/pedido/pedido-analytics.service.ts` | Service canônico |
| `backend/src/modulos/pedido/dto/analytics.dto.ts` | DTOs de analytics |
| `backend/src/modulos/analytics/analytics.controller.ts` | Controller legado (deprecated parcialmente) |
| `backend/src/modulos/analytics/analytics.service.ts` | Service legado (mais completo para garçons) |

---

## Endpoints backend encontrados

| Endpoint | Controller | Service | Role | Feature | Status | Usado no frontend? |
|----------|-----------|---------|------|---------|--------|-------------------|
| `GET /analytics/pedidos/relatorio-geral` | `PedidoAnalyticsController` (**canônico**) | `PedidoAnalyticsService` | ADMIN | ANALYTICS | ✅ Ativo | ✅ Sim — `getRelatorioGeral()` |
| `GET /analytics/pedidos/relatorio-geral` | `AnalyticsController` (**@deprecated**) | `AnalyticsService` | ADMIN, GERENTE | ANALYTICS | ⚠️ Duplicado | ✅ Sim — rota idêntica, NestJS resolve um dos dois |
| `GET /analytics/pedidos/tempos` | `PedidoAnalyticsController` (**canônico**) | `PedidoAnalyticsService` | ADMIN, GARCOM | ANALYTICS | ✅ Ativo | ❌ **Não** — `getTemposPedidos()` existe no service mas nunca é chamado na page |
| `GET /analytics/pedidos/tempos` | `AnalyticsController` (**@deprecated**) | `AnalyticsService` | ADMIN, GERENTE | ANALYTICS | ⚠️ Duplicado | ❌ Não |
| `GET /analytics/garcons/performance` | `AnalyticsController` | `AnalyticsService` | ADMIN, GERENTE | ANALYTICS | ✅ Ativo | ❌ **Não** — não tem equivalente no frontend |
| `GET /analytics/ambientes/performance` | `AnalyticsController` | `AnalyticsService` | ADMIN, GERENTE | ANALYTICS | ✅ Ativo | ❌ **Não** — dados de ambiente vêm pelo relatorio-geral, não por este endpoint |
| `GET /analytics/produtos/mais-vendidos` | `AnalyticsController` | `AnalyticsService` | ADMIN, GERENTE | ANALYTICS | ✅ Ativo | ❌ **Não** — dados vêm pelo relatorio-geral |
| `GET /analytics/garcons/ranking` | `AnalyticsController` | `AnalyticsService` | ADMIN, GERENTE, GARCOM | ANALYTICS | ✅ Ativo | ❌ **Não** — nenhuma seção usa esse endpoint |
| `GET /analytics/garcons/:id/estatisticas` | `AnalyticsController` | `AnalyticsService` | ADMIN, GERENTE, GARCOM | ANALYTICS | ✅ Ativo | ❌ **Não** — nunca chamado |

**Total: 9 endpoints — 1 usado efetivamente, 8 ignorados ou duplicados.**

---

## Duplicidade de controllers — risco confirmado

| Aspecto | Detalhe |
|---------|---------|
| Rota duplicada | `GET /analytics/pedidos/relatorio-geral` existe em dois controllers |
| Rota duplicada | `GET /analytics/pedidos/tempos` existe em dois controllers |
| Controller canônico | `PedidoAnalyticsController` (`@Controller('analytics/pedidos')`) |
| Controller legado | `AnalyticsController` (`@Controller('analytics')`) com métodos marcados `@deprecated` |
| Diferença de roles | Canônico: só `ADMIN` · Legado: `ADMIN` + `GERENTE` |
| Diferença de services | Canônico usa `PedidoAnalyticsService` · Legado usa `AnalyticsService` |
| Qual está sendo servido? | **Indeterminado sem log em produção** — NestJS pode servir qualquer um dependendo da ordem de registro dos módulos |
| Risco | Se o legado estiver sendo servido, `garcons[]` sempre vem populado (AnalyticsService tem lógica real); se o canônico, `garcons[]` sempre vem `[]` (TODO no código) |

---

## Dados retornados x dados renderizados

### Endpoint `GET /analytics/pedidos/relatorio-geral` (PedidoAnalyticsService)

| Campo | Retornado pelo backend? | Tipo | Renderizado no frontend? | Observação |
|-------|------------------------|------|--------------------------|------------|
| `periodo.inicio` | ✅ Sim | `Date` | ✅ Sim | Exibido no card de período |
| `periodo.fim` | ✅ Sim | `Date` | ✅ Sim | Exibido no card de período |
| `resumo.totalPedidos` | ✅ Sim | `number` | ✅ Sim | MetricCard "Total de Pedidos" |
| `resumo.totalItens` | ✅ Sim | `number` | ✅ Sim | Subtítulo do MetricCard de pedidos |
| `resumo.valorTotal` | ✅ Sim | `number` | ✅ Sim | MetricCard "Vendas do Período" |
| `resumo.tempoMedioPreparo` | ✅ Sim | `number` (min) | ✅ Sim | MetricCard "Tempo Médio de Preparo" |
| `resumo.tempoMedioEntrega` | ✅ Sim | `number` (min) | ✅ Sim | MetricCard "Tempo Médio de Entrega" |
| `garcons[]` | ✅ Sim (array) | `GarcomPerformanceDto[]` | ✅ Sim (estrutura) | ⚠️ **LACUNA P0**: `PedidoAnalyticsService.getGarcomPerformance()` retorna `[]` por TODO — seção sempre vazia |
| `ambientes[]` | ✅ Sim | `AmbientePerformanceDto[]` | ✅ Sim | Renderizado corretamente |
| `produtosMaisVendidos[]` | ✅ Sim | `ProdutoVendasDto[]` | ✅ Sim | Renderizado com barra de progresso |
| `produtosMenosVendidos[]` | ✅ Sim | `ProdutoVendasDto[]` | ✅ Sim | Renderizado em grid |
| `pedidosPorHora[]` | ✅ Sim | `{hora, quantidade}[]` | ❌ **Não** | **LACUNA P1**: campo existe no tipo `RelatorioGeral` mas não é renderizado |
| `pedidosPorDiaSemana[]` | ✅ Sim | `{dia, quantidade}[]` | ❌ **Não** | **LACUNA P1**: campo existe no tipo `RelatorioGeral` mas não é renderizado |

### Endpoint `GET /analytics/pedidos/tempos` (PedidoAnalyticsService)

| Campo | Retornado pelo backend? | Renderizado no frontend? | Observação |
|-------|------------------------|--------------------------|------------|
| `pedidoId` | ✅ Sim | ❌ Não | `getTemposPedidos()` existe no `analyticsService.ts` mas nunca é chamado na `page.tsx` |
| `criadoEm` | ✅ Sim | ❌ Não | idem |
| `ambiente` | ✅ Sim | ❌ Não | idem |
| `status` | ✅ Sim | ❌ Não | idem |
| `tempoPreparoMinutos` | ⚠️ Presente no DTO, mas não calculado | ❌ Não | TODO no service: "Adicionar campos de timestamp em ItemPedido se necessário" |

### Endpoint `GET /analytics/garcons/ranking` (AnalyticsService)

| Campo | Retornado pelo backend? | Renderizado no frontend? | Observação |
|-------|------------------------|--------------------------|------------|
| `ranking[].funcionarioId` | ✅ Sim | ❌ Não | Endpoint nunca chamado |
| `ranking[].funcionarioNome` | ✅ Sim | ❌ Não | Endpoint nunca chamado |
| `ranking[].totalEntregas` | ✅ Sim | ❌ Não | Endpoint nunca chamado |
| `ranking[].tempoMedioReacaoMinutos` | ✅ Sim | ❌ Não | Endpoint nunca chamado |
| `ranking[].percentualSLA` | ✅ Sim | ❌ Não | Endpoint nunca chamado |
| `ranking[].pontos` | ✅ Sim | ❌ Não | Endpoint nunca chamado |
| `ranking[].posicao` | ✅ Sim | ❌ Não | Endpoint nunca chamado |
| `ranking[].entregasRapidas` | ✅ Sim | ❌ Não | Endpoint nunca chamado |
| `ranking[].tendencia` | ✅ Sim (sempre `'estavel'`) | ❌ Não | TODO: comparar com ranking anterior |
| `ranking[].medalhas` | ✅ Sim (sempre `[]`) | ❌ Não | TODO: buscar medalhas |

---

## Análise da seção "Performance de Garçons"

### Diagnóstico

A seção está renderizada no frontend (`page.tsx:226-249`) iterando sobre `relatorio.garcons.slice(0, 5)`.
O array `garcons` **sempre chega vazio** porque:

```typescript
// pedido-analytics.service.ts linha 137-144
private async getGarcomPerformance(...): Promise<GarcomPerformanceDto[]> {
  // TODO: ItemPedido não tem relação com funcionário
  // Retorna array vazio por enquanto
  return [];
}
```

**O frontend está correto. O backend canônico está incompleto.**

### Qual service tem lógica real para garçons?

`AnalyticsService` (`analytics.service.ts`) possui lógica completa em `getRelatorioGeral()` (linhas 119-155):
- Itera sobre `pedidos` com relação `entreguePor`
- Calcula `totalPedidosEntregues` e `tempoMedioEntregaMinutos` via `pedido.tempoTotalMinutos`
- **Funciona** — desde que `pedido.entreguePor` esteja populado e `pedido.tempoTotalMinutos` esteja preenchido

Se o controller legado (`AnalyticsController`) estiver sendo servido em produção, garçons aparecem.
Se o controller canônico (`PedidoAnalyticsController`) estiver sendo servido, garçons são `[]`.

**Esta é a lacuna P0 mais crítica da tela.**

---

## Botão Exportar

```typescript
// page.tsx linha 116-119
<Button variant="outline" size="sm">
  <Download className="h-4 w-4 mr-2" />
  Exportar
</Button>
```

**Sem `onClick`.** Botão decorativo — sem nenhuma implementação. Clicá-lo não faz nada.

---

## Filtros de data

O frontend passa `dataInicio` e `dataFim` fixos (últimos 30 dias, hardcoded no `useEffect`):

```typescript
// page.tsx linha 38-45
const dataInicio = new Date();
dataInicio.setDate(dataInicio.getDate() - 30);
const data = await getRelatorioGeral({ dataInicio, dataFim: new Date(), limite: 10 });
```

**Não há seletor de período na tela.** O usuário não pode filtrar por dia, semana, mês ou intervalo customizado.  
O backend suporta `dataInicio`, `dataFim`, `ambienteId`, `funcionarioId` — **nenhum está exposto na UI**.

---

## Lacunas confirmadas

### P0 — Quebrado ou enganoso

| Lacuna | Arquivo | Evidência |
|--------|---------|-----------|
| **Seção "Performance de Garçons" sempre vazia** | `pedido-analytics.service.ts:137-144` | `return []` com TODO — `ItemPedido` não tem relação com `Funcionário` neste service |
| **Duplicidade de controllers com comportamento diferente** | `analytics.controller.ts:29-44` / `pedido-analytics.controller.ts:33-45` | Mesma rota, services diferentes, resultado diferente para `garcons[]`; qual está ativo em prod é indeterminado |

### P1 — Dados existentes no backend, ausentes no frontend

| Lacuna | Campo backend | Tipo | Renderização sugerida |
|--------|--------------|------|-----------------------|
| `pedidosPorHora` não renderizado | `RelatorioGeralDto.pedidosPorHora` | `{hora, quantidade}[]` | Gráfico de barras "Pedidos por hora do dia" (BarChart com horas 0-23) |
| `pedidosPorDiaSemana` não renderizado | `RelatorioGeralDto.pedidosPorDiaSemana` | `{dia, quantidade}[]` | Gráfico de barras "Pedidos por dia da semana" (Dom→Sáb) |
| `getTemposPedidos()` nunca chamado | `/analytics/pedidos/tempos` | `PedidoTempoDto[]` | Tabela "Tempos detalhados" com pedidoId, ambiente, status, tempos |
| Ranking de garçons não usado | `GET /analytics/garcons/ranking` | objeto com `ranking[]`, `pontos`, `percentualSLA`, `tempoMedioReacaoMinutos` | Tabela/ranking gamificado com posição, pontos, SLA% |
| Estatísticas individuais de garçom | `GET /analytics/garcons/:id/estatisticas` | `evolucaoDiaria[]`, `percentualSLA`, `tempoMedioReacaoMinutos` | Modal de detalhes por garçom |
| Sem filtro de período na UI | `FiltroRelatorioDto`: `dataInicio`, `dataFim`, `ambienteId`, `funcionarioId` | — | Seletor de período (hoje/semana/mês/custom) |

### P2 — Melhorias de UX/visualização

| Lacuna | Observação |
|--------|-----------|
| Botão "Exportar" sem implementação | `onClick` ausente — parece funcional mas não faz nada |
| `getTemposPedidos()` já existe em `analyticsService.ts` mas nunca chamado | Função pronta, basta usar |
| Seção de garçons renderiza lista mas poderia ser ranking com pontuação | `AnalyticsService.getRankingGarcons()` tem sistema de pontos completo |
| Sem estado vazio explícito na seção de garçons | Quando `garcons.length === 0`, tela mostra card vazio sem mensagem explicativa |
| Período fixo de 30 dias sem controle do usuário | Backend suporta filtros — apenas não expostos |
| `tempoMedioEntrega` subtítulo incorreto: "Últimos 10 pedidos" aparece no card errado | `page.tsx:159` mostra "Últimos 10 pedidos" em "Tempo Médio de Preparo" — deveria ser no card de pedidos |

---

## Riscos

| Risco | Severidade | Detalhe |
|-------|-----------|---------|
| **Duplicidade de controllers** | 🔴 Alto | `GET /analytics/pedidos/relatorio-geral` servido por dois controllers com comportamento diferente para `garcons[]`. Não remover o legado sem confirmar qual está ativo em produção (log diagnóstico) |
| **AnalyticsService sem filtro de tenant nos itens** | 🟠 Médio | `analytics.service.ts:170-173` faz `this.itemPedidoRepository.find({ relations: [...] })` sem filtro de data — carrega TODOS os itens do tenant |
| **getGarcomPerformance() com TODO** | 🟠 Médio | Retorna `[]` silenciosamente — sem log, sem erro, sem indicação na UI de que os dados são incompletos |
| **Botão Exportar decorativo** | 🟡 Baixo | Usuário clica e nada acontece — sem feedback de "em breve" ou desabilitado |
| **Filtro hardcoded de 30 dias** | 🟡 Baixo | Admin não consegue ver relatório de ontem ou do mês passado customizado |

---

## Recomendação de correção (menor escopo seguro)

**Ordem de prioridade:**

1. **[P0] Confirmar qual controller está servindo em produção** (sem código — via log ou teste HTTP direto em `api.pubsystem.com.br`). Se o canônico (`PedidoAnalyticsService`) estiver ativo, a seção de garçons requer correção no backend (implementar `getGarcomPerformance()` usando `pedido.entreguePor`).

2. **[P1 — frontend only] Renderizar `pedidosPorHora` e `pedidosPorDiaSemana`** — os campos já chegam no `RelatorioGeral`, o tipo TypeScript já os define, basta adicionar dois cards com gráfico simples (barras) na `page.tsx`. **Zero risco de regressão.**

3. **[P1 — frontend only] Adicionar mensagem de estado vazio** na seção "Performance de Garçons" quando `relatorio.garcons.length === 0`. Hoje o card aparece vazio sem explicação.

4. **[P2 — frontend only] Desabilitar ou adicionar `onClick` ao botão Exportar** — mínimo: `disabled` ou toast "Em breve".

5. **[P2 — frontend only] Adicionar seletor de período** — dropdown `hoje / 7 dias / 30 dias / mês atual` passando `dataInicio` e `dataFim` para `getRelatorioGeral()`.

---

## Arquivos prováveis para próxima etapa

| Arquivo | Motivo | Escopo |
|---------|--------|--------|
| `frontend/src/app/(protected)/dashboard/relatorios/page.tsx` | Renderizar `pedidosPorHora`, `pedidosPorDiaSemana`, estado vazio de garçons, botão Exportar, seletor de período | Frontend only |
| `frontend/src/services/analyticsService.ts` | `getTemposPedidos()` já existe mas nunca é chamado | Frontend only |
| `backend/src/modulos/pedido/pedido-analytics.service.ts` | Implementar `getGarcomPerformance()` (linha 137) usando `pedido.entreguePor` | Backend — apenas se canônico estiver ativo |
| `backend/src/modulos/analytics/analytics.controller.ts` | Remover ou desativar métodos `@deprecated` após confirmar que canônico está ativo | Backend — fase futura |

---

## Critérios da futura correção

- Não quebrar relatório atual (métricas que já funcionam)
- Aproveitar campos `pedidosPorHora` e `pedidosPorDiaSemana` já retornados — zero custo de backend
- Não remover endpoint deprecated sem confirmar qual está ativo em produção
- Não alterar queries SQL existentes
- Build frontend passar
- Backend só alterar se auditoria de qual controller está ativo confirmar necessidade

---

## Resumo executivo

A tela `/dashboard/relatorios` está **funcionando**, mas **subaproveitando** o backend:

- **2 campos** (`pedidosPorHora`, `pedidosPorDiaSemana`) já são retornados pela API, já têm tipos definidos no TypeScript, e simplesmente **não são renderizados** — correção é zero risco.
- **1 seção** (Performance de Garçons) está visualmente presente mas sempre mostra dados vazios por um `return []` com TODO no service canônico.
- **4 endpoints** no `AnalyticsController` (ranking, estatísticas individuais, performance garçons standalone, produtos standalone) têm lógica real implementada e nunca são chamados.
- **1 botão** (Exportar) é visual sem implementação.
- **Duplicidade de controllers** é o risco técnico mais relevante — dois controllers respondem pela mesma rota com comportamento diferente.
