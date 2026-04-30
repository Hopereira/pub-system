# Relatório de Sessão — 2026-04-30

**Branch:** `fix/mapa-configurar-pontos-entrega-403`  
**Tipo:** Bugfix — Feature Gating / Plano  
**Status:** ✅ Concluído

---

## Contexto

O objetivo desta sessão foi revisar e garantir que todas as funcionalidades do sistema respeitem corretamente as limitações do plano do tenant, evitando erros 403 que chegassem ao usuário sem tratamento adequado.

## Análise Realizada

### Camadas de Feature Gating (estado atual verificado)

O sistema possui **3 camadas** de proteção por plano:

1. **Backend — `@RequireFeature(Feature.X)` + `FeatureGuard`**
   - Bloqueia rotas inteiras para planos sem a feature
   - Retorna HTTP 403 com mensagem descritiva
   - Implementado em: `PontoEntregaController`, `ClienteController`, `EventoController`, `AvaliacaoController`, `AnalyticsController`, `MedalhaController`

2. **Backend — `requireLimitForTenant()`**
   - Verifica limites numéricos (maxMesas, maxFuncionários, etc.)
   - Retorna 403 com `error: 'PLAN_LIMIT_REACHED'` e dados do limite
   - Implementado em: `MesaService`, `FuncionarioService`, `ProdutoService`, `AmbienteService`

3. **Frontend — `<FeatureGate feature={Feature.X}>`**
   - Bloqueia renderização de páginas com prompt de upgrade
   - Implementado em: `/relatorios`, `/pontos-entrega`, `/agenda-eventos`, `/paginas-evento`

4. **Frontend — `usePlanFeatures()` + chamadas condicionais**
   - Dashboard chama API de analytics condicionalmente se `hasFeature(Feature.ANALYTICS)`
   - `ConfiguradorMapa` ignora falha de `getPontosByAmbiente` graciosamente

### Bug Identificado e Corrigido

**Arquivo:** `frontend/src/components/mapa/ConfiguradorMapa.tsx`

**Problema:** O componente chamava `getPontosByAmbiente(ambienteId)` diretamente, sem tratamento de erro. Tenants com plano **FREE** não têm a feature `PONTOS_ENTREGA` → o backend retornava **403** → o `catch` externo do `carregarMapa()` exibia `toast.error('Erro ao carregar mapa: Request failed with status code 403')`, impedindo o uso do mapa de mesas.

**Solução:** Envolver a chamada de pontos de entrega em try/catch interno — se falhar (403, rede, etc.), o mapa carrega normalmente sem pontos de entrega.

```typescript
// Antes (quebrava para plano FREE)
const pontos = await getPontosByAmbiente(ambienteId);

// Depois (defensivo — plano FREE funciona sem pontos)
let pontos: Awaited<ReturnType<typeof getPontosByAmbiente>> = [];
try {
  pontos = await getPontosByAmbiente(ambienteId);
} catch {
  // Plano não inclui PONTOS_ENTREGA ou outro erro — mapa funciona sem pontos
}
```

**Raiz do problema:** `PontoEntregaController` tem `@RequireFeature(Feature.PONTOS_ENTREGA)` no nível do controller, bloqueando **todas** as rotas incluindo `GET /pontos-entrega/ambiente/:id`. O mapa visual de mesas usa essa rota para exibir pontos de entrega no layout — o que é uma feature BASIC+. A solução correta é tratar a ausência da feature no frontend (degradação graciosa), sem remover a proteção do backend.

---

## Arquivos Modificados

| Arquivo | Tipo | Descrição |
|---------|------|-----------|
| `frontend/src/components/mapa/ConfiguradorMapa.tsx` | Frontend | Try/catch defensivo em getPontosByAmbiente — evita 403 para FREE |

---

## Planos e Features (referência)

| Plano | Features incluídas |
|-------|-------------------|
| FREE  | pedidos, comandas, mesas, produtos, funcionarios, cardapio_digital, turnos, avaliacoes |
| BASIC | FREE + clientes, eventos, pontos_entrega, analytics |
| PRO   | BASIC + relatorios_avancados, medalhas, caixa_avancado |
| ENTERPRISE | PRO + api_externa, webhooks, white_label, multi_unidade, suporte_prioritario |

---

## Páginas Protegidas por FeatureGate (frontend)

| Rota | Feature requerida | Plano mínimo |
|------|------------------|--------------|
| `/dashboard/relatorios` | `analytics` | BASIC |
| `/dashboard/admin/pontos-entrega` | `pontos_entrega` | BASIC |
| `/dashboard/admin/agenda-eventos` | `eventos` | BASIC |
| `/dashboard/admin/paginas-evento` | `cardapio_digital` | FREE |

---

## Sidebar — Links bloqueados por plano

Links de navegação para features não disponíveis no plano atual são renderizados como `LockedNavLink` — opaco com ícone de cadeado e tooltip explicando o plano mínimo + link para `/dashboard/configuracoes/plano`.

---

## Observações

- O super admin pode alterar o plano de qualquer tenant pelo painel `/super-admin/tenants`
- Mudanças de plano invalidam o cache do `FeatureGuard` (5 min TTL in-memory)
- O frontend tem cache próprio de 60s para o endpoint `/plan/features`
- Não há regressão de testes — a mudança apenas adiciona resiliência sem alterar comportamento para planos BASIC+
