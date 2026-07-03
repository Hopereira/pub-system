# Relatorio  Auditoria Dinamica de Planos, Tenants, Dashboards e Relatorios

Data: 2026-07-01

Escopo: auditoria estatica, somente leitura. Nenhum plano foi alterado, nenhum banco foi consultado, nenhuma rota foi chamada em runtime e nenhum tenant foi modificado.

## 1. Resumo executivo

- Fonte real dos planos: tabela `plans`, quando disponivel. O backend consulta `plans` antes de fallback em `/plan/features`, `/plan/compare` e `FeatureGuard`.
- Gestao de planos e dinamica? Sim, parcialmente. `/super-admin/planos/gestao` edita `features`, `limits`, precos e flags na tabela `plans`.
- O tenant reflete alteracao de plano? Parcial. Tenant salva apenas `tenants.plano` como enum/codigo; features sao lidas do plano pelo codigo, mas caches podem atrasar e alguns fluxos ainda usam hardcoded.
- Frontend respeita plano dinamico? Parcial. `usePlanFeatures()` usa `/plan/features`, mas ha `PLAN_FALLBACK`, labels hardcoded e telas sem `FeatureGate`.
- Backend respeita plano dinamico? Parcial. Rotas com `@RequireFeature` respeitam `plans`, mas caixa/financeiro nao tem `@RequireFeature` e o cache do `FeatureGuard` nao e invalidado ao editar plano.
- Riscos P0: relatorios financeiros de caixa acessiveis sem feature dinamica (`caixa_avancado` ou outra definida).
- Riscos P1: cache do `FeatureGuard` stale ate 5 minutos; `syncDefaultPlans()` pode re-adicionar features removidas dos planos canonicos no restart; `/garcom/ranking` mistura `analytics` e `medalhas` sem gates separados; `/caixa/historico` mockado; pagamento usa precos hardcoded.
- Recomendacao: antes de evoluir relatorios, criar PRs pequenos para tornar `plans` a unica fonte efetiva, invalidar caches em alteracao de plano/plano do tenant, proteger caixa/financeiro por feature dinamica e remover hardcoded que contradiz a Gestao de Planos.

Conclusao curta: o contrato dinamico existe, mas nao esta fechado ponta a ponta.

## 2. Fluxo ponta a ponta

Fluxo esperado:

```text
Super Admin /super-admin/planos/gestao
  -> planService
  -> /plans
  -> tabela plans
  -> tenant.plano em tenants
  -> /plan/features
  -> usePlanFeatures
  -> Sidebar / FeatureGate
  -> pagina/dashboard/relatorio
  -> service frontend
  -> endpoint backend
  -> @RequireFeature / FeatureGuard
  -> service backend
  -> query tenant-safe
```

Fluxo real encontrado:

- Gestao de Planos existe em `frontend/src/app/(protected)/super-admin/planos/gestao/page.tsx`.
- Service usado: `frontend/src/services/planService.ts`.
- Lista planos via `GET /plans`.
- Lista features disponiveis via `GET /plans/features`.
- Cria plano via `POST /plans`.
- Edita plano via `PATCH /plans/:id`.
- Desativa plano via `DELETE /plans/:id`.
- A tela usa dados reais de `/plans`, mas tambem tem `DEFAULT_LIMITS` hardcoded para novo plano.
- Features exibidas vem de `GET /plans/features`, que por sua vez vem de `ALL_FEATURES` no codigo, nao da tabela `plans`.
- Limites de planos existentes vem da tabela `plans`; limites default de criacao vem do frontend.
- Ao editar um plano, podem mudar: `name`, `description`, `priceMonthly`, `priceYearly`, `features`, `limits`, `isActive`, `isPopular`, `sortOrder`, `metadata`.
- Tenants que usam aquele `tenant.plano` deveriam herdar a mudanca quando `/plan/features` ou `FeatureGuard` consultarem novamente a tabela `plans`.
- Cache backend: `FeatureGuard` guarda features por `tenantId` por 5 minutos.
- Cache frontend: `usePlanFeatures` guarda `/plan/features` por 60 segundos.
- Invalida cache apos editar plano? Nao encontrado.
- Invalida cache apos trocar plano do tenant? Nao encontrado no `SuperAdminService.changeTenantPlan()` nem em `PaymentService.activatePlan()`, apesar de existir `FeatureGuard.invalidateCache()`.

## 3. Matriz real dos planos

Nao foi possivel consultar runtime/banco. A matriz abaixo e inferida por codigo de seed/sync (`PlanService.syncDefaultPlans`) e fallback backend. A tela de Gestao pode estar diferente hoje em producao.

| Feature | Free | Basic | Pro | Enterprise | Fonte | Observacao |
|---|---:|---:|---:|---:|---|---|
| `pedidos` | Sim | Sim | Sim | Sim | Codigo/sync | Canonico |
| `comandas` | Sim | Sim | Sim | Sim | Codigo/sync | Canonico |
| `mesas` | Sim | Sim | Sim | Sim | Codigo/sync | Canonico |
| `produtos` | Sim | Sim | Sim | Sim | Codigo/sync | Canonico |
| `funcionarios` | Sim | Sim | Sim | Sim | Codigo/sync | Canonico |
| `cardapio_digital` | Sim | Sim | Sim | Sim | Codigo/sync | Canonico |
| `clientes` | Nao | Sim | Sim | Sim | Codigo/sync | Configuravel em `plans` |
| `avaliacoes` | Sim | Sim | Sim | Sim | Codigo/sync | Docs antigos dizem Basic; codigo atual Free |
| `eventos` | Nao | Sim | Sim | Sim | Codigo/sync | Configuravel em `plans` |
| `pontos_entrega` | Nao | Sim | Sim | Sim | Codigo/sync | Configuravel em `plans` |
| `turnos` | Sim | Sim | Sim | Sim | Codigo/sync | Sidebar diz Pro; codigo atual Free |
| `analytics` | Nao | Sim | Sim | Sim | Codigo/sync | Comentarios antigos dizem Pro |
| `relatorios_avancados` | Nao | Nao | Sim | Sim | Codigo/sync | Sem endpoint claro encontrado |
| `medalhas` | Nao | Nao | Sim | Sim | Codigo/sync | Backend protegido |
| `caixa_avancado` | Nao | Nao | Sim | Sim | Codigo/sync | Feature existe, mas caixa nao usa gate |
| `slug_url` | Nao | Nao | Sim | Sim | Codigo/sync | Protegida |
| `backup_export` | Nao | Nao | Sim | Sim | Codigo/sync | Protegida |
| `media_manager` | Nao | Nao | Sim | Sim | Codigo/sync | Protegida |
| `api_externa` | Nao | Nao | Nao | Sim | Codigo/sync | Sem tela auditada |
| `webhooks` | Nao | Nao | Nao | Sim | Codigo/sync | Sem tela auditada |
| `white_label` | Nao | Nao | Nao | Sim | Codigo/sync | Sem tela auditada |
| `multi_unidade` | Nao | Nao | Nao | Sim | Codigo/sync | Sem tela auditada |
| `suporte_prioritario` | Nao | Nao | Nao | Sim | Codigo/sync | Usado mais como SLA/suporte |

Risco critico: `syncDefaultPlans()` adiciona features canonicas faltantes aos planos `FREE`, `BASIC`, `PRO` e `ENTERPRISE`. Se o Super Admin remover `analytics` do `PRO`, o restart do backend pode re-adicionar `analytics` porque ela e canonica no `PRO`.

## 4. Matriz real dos limites

Nao verificado em runtime. Inferido por `PlanService.syncDefaultPlans` e fallback backend.

| Limite | Free | Basic | Pro | Enterprise | Fonte | Observacao |
|---|---:|---:|---:|---:|---|---|
| `maxMesas` | 5 | 20 | -1 | -1 | Codigo/sync | -1 = ilimitado |
| `maxProdutos` | 30 | 100 | -1 | -1 | Codigo/sync | Aplicado em `ProdutoService` |
| `maxFuncionarios` | 2 | 10 | -1 | -1 | Codigo/sync | Aplicado em `FuncionarioService` |
| `maxAmbientes` | 1 | 3 | -1 | -1 | Codigo/sync | Aplicado em `AmbienteService` |
| `maxEventos` | 0 | 5 | 20 | -1 | Codigo/sync | Aplicado em `EventoService` |
| `storageGB` | 1 | 5 | 20 | 100 | Codigo/sync | Nao confirmado em enforcement |

## 5. Divergencias de fallback

### Backend

| Plano/Feature | Tabela plans | Fallback backend | Risco |
|---|---|---|---|
| Qualquer plano editado pelo Super Admin | Nao verificado | `PLAN_FEATURES` hardcoded | Se `plans` falhar, sistema ignora configuracao dinamica |
| `PRO` sem `analytics` | Pode ser removido na tela | Fallback/canonico inclui `analytics` | Pode liberar analytics indevidamente |
| `BASIC` com `caixa_avancado` | Pode ser adicionado na tela | Fallback nao inclui | Se `plans` falhar, bloqueia indevidamente |
| `FREE` sem `turnos` | Pode ser removido na tela | Fallback inclui `turnos` | Pode liberar turnos indevidamente |
| `FREE` sem `avaliacoes` | Pode ser removido na tela | Fallback inclui `avaliacoes` | Pode liberar avaliacoes indevidamente |
| `ENTERPRISE` customizado sem `medalhas` | Pode ser removido na tela | Fallback inclui tudo | Pode liberar indevidamente se DB falhar |
| Limites customizados | Vem de `plans.limits` | `PLAN_LIMITS` hardcoded | Falha do DB pode aplicar limite errado |

Observacao: o `FeatureGuard` usa tabela `plans` antes do fallback. O fallback e util como contingencia, mas perigoso quando a regra de negocio e dinamica.

### Frontend

| Plano/Feature | Tabela plans | Fallback frontend/sidebar | Risco |
|---|---|---|---|
| FREE `turnos` | Nao verificado | `PLAN_FALLBACK` nao inclui; Sidebar diz Pro | Pode esconder feature liberada |
| FREE `avaliacoes` | Nao verificado | `PLAN_FALLBACK` nao inclui; Sidebar diz Basic | Pode esconder feature liberada |
| `analytics` | Dinamico | Sidebar diz Basic | Label pode mentir se Super Admin mover/remover |
| `medalhas` | Dinamico | Sidebar diz Pro | Label pode mentir |
| `caixa_avancado` | Dinamico | Sidebar diz Pro, mas tela caixa nao usa gate | Pode aparecer mesmo sem feature |
| Planos publicos landing | `/plans/public` se carregar | `frontend/src/app/page.tsx` tem fallback hardcoded | Pode mostrar preco/features stale |
| Pagamento/checkout | Deveria usar `plans` | `PLAN_PRICES` hardcoded | Pode cobrar preco divergente da Gestao |

## 6. Dashboards/relatorios x planos dinamicos

| Tela | Feature | FeatureGate | @RequireFeature | Reflete alteracao do plano? | Status |
|---|---|---|---|---|---|
| `/dashboard` | `analytics`, `avaliacoes` em partes | Parcial por `hasFeature` | Analytics sim; caixa nao | Parcial, apos cache | Parcial |
| `/dashboard/relatorios` | `analytics` | Sim | Pedido analytics sim; caixa nao | Parcial | Sem RequireFeature nos endpoints de caixa |
| `/caixa` | Nao definido/possivel base + `caixa_avancado` | Nao | Nao | Nao para features de caixa | Sem FeatureGate |
| `/caixa/relatorios` | Provavel `caixa_avancado` | Nao | Nao | Nao | P0/P1 financeiro |
| `/caixa/gestao` | Provavel `caixa_avancado` | Nao | Nao | Nao | P1 |
| `/caixa/historico` | Provavel `caixa_avancado` | Nao | Nao | Nao; tela nem chama endpoint | Quebrado |
| `/garcom/ranking` | `analytics` + `medalhas` | Nao | Sim, separado no backend | Backend sim; frontend nao | Parcial/quebra por 403 |
| `/dashboard/gestaopedidos` | Base operacional | Nao | Nao | Nao depende de plano | OK/base |
| `/dashboard/operacional/:ambienteId` | Base operacional | Nao | Nao | Nao depende de plano | OK/base |
| `/garcom/mapa-visual` | Base/pontos conforme dados | Nao | Nao no endpoint de mapa | Parcial | OK/base, mas pontos dependem de outros gates |
| `/super-admin/planos` | SUPER_ADMIN global | Cargo | SUPER_ADMIN | Nao depende de tenant | Super Admin global |
| `/super-admin/pagamentos` | SUPER_ADMIN global | Cargo | SUPER_ADMIN | Nao depende de tenant | Super Admin global; precos hardcoded em pagamento |

## 7. Caixa/financeiro

Endpoints auditados:

- `GET /caixa/analytics/resumo`
- `GET /caixa/auditoria/vendas-dashboard`
- `GET /caixa/relatorio/vendas-por-caixa`
- `GET /caixa/historico`
- `GET /caixa/aberto/todos`
- `GET /caixa/:id/resumo`

Diagnostico:

- Feature dinamica provavel: `caixa_avancado`, ou uma decisao explicita de produto separando caixa operacional de relatorios financeiros.
- A feature `caixa_avancado` existe em `ALL_FEATURES`, `PLAN_FEATURES` e na Gestao de Planos.
- As telas `/caixa`, `/caixa/relatorios`, `/caixa/gestao` e `/caixa/historico` nao usam `FeatureGate`.
- `CaixaController` nao usa `FeatureGuard` nem `@RequireFeature`.
- `GET /caixa/analytics/resumo` e `GET /caixa/auditoria/vendas-dashboard` exigem roles `ADMIN`/`GERENTE`, mas nao feature.
- `GET /caixa/relatorio/vendas-por-caixa` permite `ADMIN`, `GERENTE`, `CAIXA`.
- O backend nao impoe no service que `CAIXA` veja somente o proprio consolidado; a tela envia `funcionarioId`, mas a API aceita chamada sem filtro.
- Se o Super Admin remover `caixa_avancado` do plano, o tenant nao perde acesso aos endpoints de caixa por feature.
- Se o Super Admin adicionar `caixa_avancado` ao Basic, nada especial acontece porque a feature ainda nao controla essas telas/endpoints.
- Comportamento atual: hardcoded por role, nao dinamico por plano.

Classificacao: P0/P1, porque envolve financeiro e endpoint sem contrato de feature.

## 8. Ranking/medalhas

Endpoints auditados:

- `GET /analytics/garcons/ranking`
- `GET /analytics/garcons/:id/estatisticas`
- `GET /medalhas/garcom/:id`
- `GET /medalhas/garcom/:id/progresso`
- `GET /medalhas/garcom/:id/verificar`

Diagnostico:

- Ranking depende de `analytics` no backend.
- Medalhas dependem de `medalhas` no backend.
- Ambas as features aparecem em `ALL_FEATURES` e na Gestao de Planos.
- Um plano pode ter `analytics` sem `medalhas` se o Super Admin configurar assim.
- O frontend nao separa gates: `/garcom/ranking` chama ranking, estatisticas e medalhas no mesmo fluxo, sem `FeatureGate`.
- O backend separa gates: `AnalyticsController` usa `Feature.ANALYTICS`; `MedalhaController` usa `Feature.MEDALHAS`.
- Se tirar `medalhas` do plano, a pagina tende a tentar chamar endpoints de medalhas e pode exibir erro/fluxo parcial, em vez de esconder apenas medalhas.
- Se tirar `analytics` do plano, a pagina ainda aparece no menu/rota e o backend bloqueia os endpoints analytics.
- Risco adicional mantido da auditoria anterior: `GET /analytics/garcons/:id/estatisticas` define rota com `:id`, mas o controller le `@Query('id')`.

Classificacao: P1.

## 9. Tenant demo Enterprise

- O tenant demo estar em Enterprise nao foi confirmado por banco/runtime nesta rodada.
- Evidencia documental historica: relatorios de 2026-05-16 registraram `pub-demo` como `ENTERPRISE` confirmado via banco; relatorios de tenant lifecycle registram `pub-demo` como `DEMO_INTERNAL`.
- A tela de tenants desabilita alteracao de plano quando `lifecycleType === DEMO_INTERNAL`.
- Se demo estiver Enterprise, tende a enxergar tudo que a matriz Enterprise atual liberar, mascarando bugs de Free/Basic/Pro.
- Se fosse Pro, deveria perder features removidas do Pro em `plans`, apos cache expirar.
- Se fosse Basic, deveria ganhar ou perder features conforme `plans`, mas caixa nao obedeceria por falta de gates.
- Se fosse Free, deveria perder analytics/medalhas/caixa avancado, mas caixa continuaria acessivel por role e algumas telas podem aparecer por falta de gate.
- Lugares que podem mascarar bug: `/dashboard`, `/dashboard/relatorios`, `/garcom/ranking`, `/caixa/*`, Sidebar/MobileMenu com labels hardcoded.

Pendencia: confirmar em ambiente seguro com `GET /plan/features` autenticado como tenant demo e leitura controlada da tabela `plans`, sem alterar dados.

## 10. Cenarios dinamicos

### Cenario A: Super Admin remove `analytics` do Pro

Esperado:

- Tenants Pro perdem dashboard/relatorios analytics no frontend.
- Endpoints analytics bloqueiam por `FeatureGuard`.
- Sidebar deixa de mostrar itens dependentes.

Resultado por codigo:

- Frontend: apos cache de 60s ou reload, `usePlanFeatures` deve esconder `/dashboard/relatorios` e cards condicionais.
- Backend: apos cache de 5min do `FeatureGuard`, endpoints analytics devem bloquear.
- Problema: editar plano nao invalida cache; restart do backend pode re-adicionar `analytics` ao Pro por `syncDefaultPlans()`.
- Status: Parcial.

### Cenario B: Super Admin adiciona `caixa_avancado` ao Basic

Esperado:

- Tenants Basic passam a ver relatorios de caixa.
- Endpoints de caixa avancado liberam somente se feature existir.

Resultado por codigo:

- Frontend: telas de caixa nao usam `FeatureGate`, entao ja aparecem por role.
- Backend: endpoints de caixa nao usam `@RequireFeature`, entao ja liberam por role.
- Adicionar/remover `caixa_avancado` nao muda o comportamento real de caixa.
- Status: Quebrado para contrato dinamico.

### Cenario C: Super Admin remove `medalhas` do Enterprise

Esperado:

- Tenant Enterprise perde medalhas, mas mantem ranking se `analytics` continuar.
- Frontend nao quebra.
- Backend bloqueia so endpoints de medalhas.

Resultado por codigo:

- Backend: sim, depois do cache, `MedalhaController` bloqueia `medalhas` e `AnalyticsController` pode continuar.
- Frontend: nao separa gate; `/garcom/ranking` chama medalhas junto e pode mostrar erro.
- Problema adicional: fallback Enterprise inclui tudo se `plans` falhar.
- Status: Parcial.

### Cenario D: `/plans` ou `/plan/features` falha

Esperado:

- Fallback nao pode liberar recurso premium indevido.
- Fallback nao deve simular dados falsos.
- Frontend deveria preferir estado bloqueado/erro seguro.

Resultado por codigo:

- Backend: se tabela `plans` falhar, cai em `PLAN_FEATURES`; isso pode liberar ou bloquear indevidamente em relacao ao que Super Admin configurou.
- Frontend: se `/plan/features` falhar, usa `PLAN_FALLBACK` Free restritivo, mas divergente do Free atual e com `allFeatures` incompleto.
- Landing page tem fallback de planos hardcoded.
- Pagamento usa `PLAN_PRICES` hardcoded.
- Status: Parcial, fallback nao e fonte segura para contrato dinamico.

## 11. Riscos priorizados

### P0

- Relatorios financeiros de caixa acessiveis sem feature dinamica (`@RequireFeature` ausente).
- Se services Super Admin globais forem reutilizados fora de Super Admin, ha risco de dados cross-tenant; manter isolado.

### P1

- `syncDefaultPlans()` re-adiciona features canonicas removidas pelo Super Admin em restart, quebrando a promessa de planos dinamicos.
- `FeatureGuard` cache por tenant nao e invalidado em `PATCH /plans/:id`, `PATCH /super-admin/tenants/:id/plan` ou ativacao de plano por pagamento.
- `/garcom/ranking` nao separa gate de `analytics` e `medalhas`.
- `CAIXA` pode acessar relatorio consolidado se chamar endpoint sem filtro de funcionario.
- `/caixa/historico` nao chama endpoint real.
- Precos de pagamento (`PLAN_PRICES`) podem divergir da tabela `plans`.

### P2

- `PLAN_FALLBACK` frontend diverge do backend e da matriz canonica.
- `FEATURE_PLAN_INFO` no Sidebar/MobileMenu e hardcoded e pode mentir quando Super Admin muda planos.
- Comentarios/docs ainda dizem `analytics`/`turnos` como PRO em pontos onde codigo atual trata diferente.
- Dashboard pode mostrar zeros/fallback em vez de erro real.
- `GET /analytics/garcons/:id/estatisticas` usa parametro incorreto.

### P3

- Labels de features/plano duplicados em `FEATURE_LABELS`, `FEATURE_PLAN_INFO`, landing page e docs.
- A tela de Gestao de Planos permite features string sem validar contra `ALL_FEATURES`.
- `GET /plan/compare` compara apenas `FREE`, `BASIC`, `PRO`, `ENTERPRISE`, ignorando planos customizados criados na Gestao.

## 12. Correcoes futuras sugeridas

Sem implementar nesta rodada.

PR 1: Fonte unica e cache

- Remover comportamento de `syncDefaultPlans()` que re-adiciona features removidas manualmente, ou marcar seed como bootstrap-only.
- Invalidar `FeatureGuard` cache em `PATCH /plans/:id`, `POST /plans`, `DELETE /plans/:id`, `PATCH /super-admin/tenants/:id/plan` e ativacao por pagamento.
- Expor endpoint administrativo seguro para invalidacao de cache, se necessario.

PR 2: Caixa/financeiro dinamico

- Definir contrato: caixa operacional base vs relatorios de caixa `caixa_avancado`.
- Aplicar `FeatureGate` nas telas financeiras.
- Aplicar `@RequireFeature(Feature.CAIXA_AVANCADO)` nos endpoints financeiros definidos.
- Impor filtro backend para role `CAIXA`.

PR 3: Ranking/medalhas

- Adicionar gates separados: ranking por `analytics`, medalhas por `medalhas`.
- Degradar medalhas para bloco oculto/bloqueado sem quebrar ranking.
- Corrigir parametro de `GET /analytics/garcons/:id/estatisticas`.

PR 4: Fallbacks e precos

- Fazer pagamento buscar preco da tabela `plans`.
- Trocar labels "plano minimo" por dados vindos de `/plan/compare` ou remover promessas fixas.
- Ajustar `PLAN_FALLBACK` para fail-closed e sem simular matriz de plano.

PR 5: Cobertura

- Testes de mudanca dinamica: remover feature de plano, validar `/plan/features`, Sidebar, FeatureGate e endpoint direto.
- Testes para cache stale e invalidacao.
- Testes por Free/Basic/Pro/Enterprise, sem depender do demo Enterprise.

## 13. Conclusao

O sistema hoje obedece a Gestao de Planos dinamica?

Parcial. A camada central existe e consulta `plans`, mas caches, fallbacks, seed canonico e telas/endpoints sem gates impedem afirmar que o contrato dinamico esta garantido ponta a ponta.

O que quebra se o Super Admin alterar planos?

- Alteracoes podem demorar ate 60s no frontend e ate 5min no backend por cache.
- Remocoes de features canonicas podem ser revertidas em restart pelo `syncDefaultPlans()`.
- Caixa/financeiro nao reage a `caixa_avancado`.
- Ranking/medalhas pode quebrar quando uma feature existe sem a outra.
- Pagamento pode cobrar valor divergente da Gestao de Planos.

Quais telas podem aparecer errado?

- `/caixa`, `/caixa/relatorios`, `/caixa/gestao`, `/caixa/historico`
- `/garcom/ranking`
- `/dashboard` parcialmente
- `/dashboard/relatorios` parcialmente, por endpoints de caixa sem feature
- Sidebar/MobileMenu, por labels hardcoded e cache

Quais endpoints podem liberar errado?

- `GET /caixa/analytics/resumo`
- `GET /caixa/auditoria/vendas-dashboard`
- `GET /caixa/relatorio/vendas-por-caixa`
- `GET /caixa/historico`
- `GET /caixa/aberto/todos`
- `GET /caixa/:id/resumo`

O que corrigir primeiro?

1. Fechar contrato de cache e `syncDefaultPlans`.
2. Proteger caixa/financeiro por feature dinamica.
3. Separar gates de ranking e medalhas.
4. Remover precos/fallbacks hardcoded que conflitam com `plans`.

