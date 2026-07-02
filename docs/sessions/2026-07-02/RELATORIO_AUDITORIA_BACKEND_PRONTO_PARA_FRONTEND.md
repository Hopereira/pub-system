# Relatório  Backend Pronto para Implementação no Frontend

## 1. Resumo executivo

- Total de endpoints auditados: 96 rotas relevantes, com foco em analytics, medalhas, caixa, planos, pagamentos, suporte, Super Admin e módulos operacionais.
- Prontos para frontend: 6 grupos/endpoints principais.
- Prontos com ajuste pequeno: 6 grupos/endpoints.
- Parciais: 7 grupos/endpoints.
- Quebrados prováveis: 2 pontos.
- Já implementados no frontend: 50+ rotas ou fluxos, principalmente operação, Super Admin, suporte, planos, pagamentos e caixa financeiro PR 2/PR 3.
- Riscos P0: 0 encontrados nesta auditoria.
- Riscos P1: 5.
- Próximo PR recomendado: PR 4 Ranking/medalhas com gates separados, precedido por correção pequena do parametro de estatisticas do garcom.

O backend tem material suficiente para novas telas de frontend, mas nem tudo deve ser exposto agora. Os melhores candidatos sao:

1. Ranking/medalhas, desde que o bug de parametro em `GET /analytics/garcons/:id/estatisticas` seja corrigido e o frontend separe `analytics` de `medalhas`.
2. Historico real de caixa, porque `GET /caixa/historico` ja esta protegido por `caixa_avancado` e retorna dados reais, enquanto o frontend ainda exibe estado em desenvolvimento/mock.
3. Cards/relatorios de analytics nao usados, especialmente produtos mais vendidos e performance de garcons.

## 2. Metodologia

Documentos lidos:

- `docs/sessions/2026-07-01/RELATORIO_AUDITORIA_DASHBOARDS_RELATORIOS_PLANOS_TENANTS.md`
- `docs/sessions/2026-07-01/RELATORIO_AUDITORIA_DINAMICA_PLANOS_TENANTS_DASHBOARDS.md`
- `docs/current/API.md`
- `docs/current/REGRAS_NEGOCIO.md`
- `docs/current/ARQUITETURA.md`
- `docs/current/MAPA_DOMINIO_PUBSYSTEM.md`
- `docs/architecture/multi-tenant.md`

Diretorios auditados:

- `backend/src/modulos/`
- `backend/src/common/`
- `backend/src/infra/`
- `frontend/src/services/`
- `frontend/src/app/`
- `frontend/src/components/`
- `frontend/src/hooks/`

Buscas realizadas:

- Controllers e rotas: `@Controller`, `@Get`, `@Post`, `@Patch`, `@Delete`
- Protecoes: `@RequireFeature`, `FeatureGuard`, `@Roles`, `@Public`, `@SkipTenantGuard`
- Multi-tenant: `TenantContextService`, `BaseTenantRepository`, `createQueryBuilder`, `tenantId`
- Temas funcionais: `analytics`, `relatorio`, `ranking`, `estatisticas`, `dashboard`, `historico`, `performance`, `mais-vendidos`, `tempos`, `medalhas`, `caixa`, `pagamentos`, `support`, `backup`, `audit`, `incidents`

Limitacoes:

- Nao foram executadas chamadas HTTP reais.
- Nao foram executados testes automatizados nesta rodada.
- A classificacao foi feita por leitura de codigo e cruzamento com services/telas frontend.
- Documentos de 2026-07-01 foram tratados como historicos; PR 1, PR 2, PR 3 e hotfix AuthGuard alteraram parte do estado descrito ali.

O que nao foi executado:

- Nenhum deploy.
- Nenhuma migration.
- Nenhuma alteracao em banco.
- Nenhuma alteracao em backend/frontend de aplicacao.
- Nenhum commit.

## 3. Inventario backend

| Endpoint | Modulo | Feature | Tenant seguro | Usado no frontend | Status | Prioridade |
|---|---|---|---|---|---|---|
| `GET /analytics/garcons/ranking` | analytics | `analytics` | Sim, via repositorios tenant-aware | Sim, ranking de garcom | B | Alta |
| `GET /analytics/garcons/:id/estatisticas` | analytics | `analytics` | Sim no service, mas parametro quebra entrada | Sim | D | Alta |
| `GET /analytics/garcons/performance` | analytics | `analytics` | Sim | Nao | A/B | Media |
| `GET /analytics/ambientes/performance` | analytics | `analytics` | Sim | Nao | C | Media |
| `GET /analytics/produtos/mais-vendidos` | analytics | `analytics` | Sim | Nao | A/B | Alta |
| `GET /analytics/pedidos/relatorio-geral` | pedido analytics | `analytics` | Sim | Sim | C/F | Media |
| `GET /analytics/pedidos/tempos` | pedido analytics | `analytics` | Sim | Sim | C/F | Baixa |
| `GET /medalhas/garcom/:id` | medalha | `medalhas` | Sim | Sim | C | Alta |
| `GET /medalhas/garcom/:id/progresso` | medalha | `medalhas` | Sim | Sim | C | Alta |
| `GET /medalhas/garcom/:id/verificar` | medalha | `medalhas` | Sim | Sim | C/G | Media |
| `GET /caixa/historico` | caixa | `caixa_avancado` | Sim | Service sim, tela ainda mockada | A | Alta |
| `GET /caixa/relatorio/vendas-por-caixa` | caixa | `caixa_avancado` | Sim | Sim | F | Baixa |
| `GET /caixa/analytics/resumo` | caixa | `caixa_avancado` | Sim | Sim | F | Baixa |
| `GET /caixa/auditoria/vendas-dashboard` | caixa | `caixa_avancado` | Sim | Sim | F | Baixa |
| `GET /caixa/aberto/todos` | caixa | `caixa_avancado` | Sim | Sim | F | Baixa |
| `GET /caixa/:id/resumo` | caixa | base operacional | Sim | Sim | F | Baixa |
| `GET /caixa/:id/movimentacoes` | caixa | base operacional | Sim | Sim | F | Baixa |
| `GET /caixa/:id/sangrias` | caixa | base operacional | Sim | Sim | F | Baixa |
| `GET /clientes` | cliente | `clientes` | Sim quando protegido | Parcial | D | Media |
| `GET /clientes/buscar` | cliente | `clientes` | Sim | Sim/parcial | B | Media |
| `GET /clientes/by-cpf` | cliente | publico | Requer cuidado por rota publica | Sim/parcial | G | Baixa |
| `GET /support/tickets/my` | support | comum | Sim | Sim | F | Baixa |
| `GET /support/notifications` | support | comum | Sim | Sim | F | Baixa |
| `GET /client-errors` e Super Admin errors | client-errors | Super Admin | Global por desenho | Sim/parcial | F | Baixa |
| `GET /super-admin/metrics` | Super Admin | Super Admin | Global por desenho | Sim | F | Baixa |
| `GET /super-admin/tenants` | Super Admin | Super Admin | Global por desenho | Sim | F | Baixa |
| `GET /super-admin/backups/status` | backup-monitor | Super Admin | Global por desenho | Sim | F | Baixa |
| `GET /super-admin/incidents` | incidents | Super Admin | Global por desenho | Sim | F | Baixa |
| `GET /super-admin/leads` | commercial-lead | Super Admin | Global por desenho | Sim/parcial | F | Baixa |
| `GET /payments/admin/summary` | payment | Super Admin | Global por desenho | Sim | C/F | Media |
| `GET /plans/features` | plan | plano dinamico | Sim | Sim | F | Baixa |
| `GET /plans` / `POST /plans` / `PATCH /plans/:id` / `DELETE /plans/:id` | plan | Super Admin | Global por desenho | Sim | F | Baixa |

Legenda:

- A: Pronto para frontend.
- B: Pronto com ajuste pequeno.
- C: Backend existe, mas contrato incompleto.
- D: Endpoint existe, mas provavel bug.
- F: Ja implementado no frontend.
- G: Nao implementar agora por risco.

## 4. Candidatos prontos para frontend

### `GET /caixa/historico`

- Dados retornados: historico real de fechamentos de caixa, funcionario, abertura, datas, valores e status.
- Tela sugerida: substituir o mock/estado em desenvolvimento de `/caixa/historico`.
- Feature necessaria: `caixa_avancado`.
- Teste existente: cobertura em caixa service/controller e testes do PR 2/PR 3 para gates principais.
- Risco: baixo/medio; financeiro, mas ja gateado por PR 2.
- Estimativa de complexidade: baixa.
- Observacao: o frontend ja tem `caixaService.getHistorico`, mas a pagina ainda usa `setHistorico([])` e texto de funcionalidade em desenvolvimento.

### `GET /analytics/produtos/mais-vendidos`

- Dados retornados: produtos mais vendidos por periodo, com quantidade e valor.
- Tela sugerida: card/tabela em dashboard gerencial ou `/dashboard/relatorios`.
- Feature necessaria: `analytics`.
- Teste existente: nao foi encontrado spec dedicado de `backend/src/modulos/analytics`.
- Risco: medio por falta de teste especifico, baixo em tenant.
- Estimativa de complexidade: baixa/media.

### `GET /analytics/garcons/performance`

- Dados retornados: metricas de performance por garcom.
- Tela sugerida: painel de equipe/garcons ou complemento de ranking.
- Feature necessaria: `analytics`.
- Teste existente: nao foi encontrado spec dedicado de analytics.
- Risco: medio; dados reais, mas sem cobertura especifica.
- Estimativa de complexidade: media.

### Fluxos de suporte do tenant

- Endpoints: `GET /support/tickets/my`, `GET /support/notifications` e acoes relacionadas.
- Dados retornados: tickets, comentarios, anexos e notificacoes.
- Tela sugerida: ja existe em `/dashboard/suporte`.
- Feature necessaria: comum, sem plano premium.
- Teste existente: `support.spec.ts`, `support-sla.spec.ts`, `support-attachment.spec.ts`, `tenant-notification.spec.ts`, `super-admin-alert.spec.ts`.
- Risco: baixo.
- Estimativa de complexidade: ja implementado; somente evolucoes pontuais.

### Operacional base de caixa

- Endpoints: `GET /caixa/aberto`, `GET /caixa/:id/resumo`, `GET /caixa/:id/movimentacoes`, `GET /caixa/:id/sangrias`.
- Dados retornados: caixa proprio, resumo, movimentacoes e sangrias.
- Tela sugerida: ja existe em `/caixa`.
- Feature necessaria: fluxo operacional base, sem `caixa_avancado`.
- Teste existente: specs de caixa.
- Risco: baixo se nao misturar com relatórios financeiros.
- Estimativa de complexidade: ja implementado.

### Super Admin operacional

- Endpoints: tenants, metricas, backups, incidentes, erros de frontend, leads, planos e auditoria.
- Dados retornados: plataforma, tenants, eventos, incidentes, backups, erros e leads.
- Tela sugerida: grande parte ja existe no frontend.
- Feature necessaria: Super Admin/global.
- Teste existente: cobertura ampla nos modulos de support, backup, audit, incidents, client-errors, commercial-lead e plan.
- Risco: baixo para evolucoes pequenas; medio para telas financeiras.
- Estimativa de complexidade: depende da tela.

## 5. Candidatos com ajuste pequeno

### Ranking e estatisticas do garcom

- Problema: `GET /analytics/garcons/:id/estatisticas` declara `:id`, mas o controller usa `@Query('id')`. O bug de `@Query('id')` vs `@Param('id')` ainda existe.
- Ajuste necessario: trocar para `@Param('id')` no controller e testar.
- Arquivos provaveis: `backend/src/modulos/analytics/analytics.controller.ts` e spec novo ou existente.
- Testes: controller/service de analytics e teste frontend do ranking.
- Risco: baixo no patch, alto se expor frontend sem corrigir.

### Ranking com features separadas

- Problema: a tela atual chama analytics e medalhas juntas. Se `analytics` existir sem `medalhas`, `Promise.all` pode falhar e bloquear a experiencia toda.
- Ajuste necessario: separar FeatureGate/hasFeature de ranking (`analytics`) e medalhas (`medalhas`).
- Arquivos provaveis: `frontend/src/app/(protected)/garcom/ranking/page.tsx`, `frontend/src/services/rankingService.ts`, testes da pagina.
- Testes: tenant com analytics sem medalhas, com ambos, e sem analytics.
- Risco: medio, porque toca uma tela de usuario operacional/garcom.

### `GET /analytics/ambientes/performance`

- Problema: service retorna dados reais, mas a auditoria de codigo indica que filtros de periodo nao sao aplicados de forma equivalente aos demais relatorios.
- Ajuste necessario: aplicar filtro de data na query ou deixar contrato explicito como acumulado.
- Arquivos provaveis: `backend/src/modulos/analytics/analytics.service.ts`.
- Testes: novo spec de analytics.
- Risco: medio por relatorio gerencial.

### `GET /analytics/pedidos/relatorio-geral`

- Problema: `getResumoGeral()` usa `take: 10`, o que pode reduzir totais e medias a uma amostra recente em vez do periodo completo.
- Ajuste necessario: remover amostragem do resumo ou renomear/explicitar contrato.
- Arquivos provaveis: `backend/src/modulos/pedido/pedido-analytics.service.ts`.
- Testes: `pedido-analytics.service.spec.ts`.
- Risco: medio, porque pode mudar numeros exibidos.

### `GET /medalhas/garcom/:id/verificar`

- Problema: endpoint `GET` tem efeito colateral, pois verifica e pode conceder novas medalhas.
- Ajuste necessario: avaliar migrar para `POST` ou manter fora de chamadas automaticas de tela.
- Arquivos provaveis: `backend/src/modulos/medalha/medalha.controller.ts`, `frontend/src/services/rankingService.ts`.
- Testes: medalha service/controller.
- Risco: medio.

### Clientes

- Problema: `ClienteController` possui duplicidade de `@Get()` antes de `findAll`, comentarios antigos e rota publica `GET /clientes/by-cpf` que exige cuidado por CPF.
- Ajuste necessario: limpar duplicidade/decorators e revisar contrato publico antes de novas telas ou relatorios de clientes.
- Arquivos provaveis: `backend/src/modulos/cliente/cliente.controller.ts`.
- Testes: controller/service de clientes e fluxo de busca.
- Risco: medio por dados pessoais.

## 6. Endpoints parciais ou quebrados

### `GET /analytics/garcons/:id/estatisticas`

- Causa: rota usa parametro de path, mas controller le `@Query('id')`.
- Por que nao implementar ainda: frontend ja chama `/analytics/garcons/${id}/estatisticas`; sem patch, o service pode receber `undefined`.

### `GET /analytics/pedidos/tempos`

- Causa: service indica TODO por falta de timestamps individuais. Retorna estrutura minima com status, criado em e ambiente, mas nao calcula todos os tempos operacionais esperados.
- Por que nao implementar ainda: uma tela de tempo de pedido poderia sugerir precisao que o backend ainda nao tem.

### `GET /analytics/pedidos/relatorio-geral`

- Causa: parte do resumo usa amostragem de 10 pedidos.
- Por que nao implementar novas visualizacoes sem ajuste: risco de numeros parciais parecerem totais gerenciais.

### `GET /analytics/ambientes/performance`

- Causa: filtros de periodo nao estao claramente aplicados no mesmo nivel das demais consultas.
- Por que nao implementar ainda: risco de dashboard com periodo selecionado exibindo acumulado.

### Medalhas

- Causa: backend existe e e tenant-safe, mas ha TODOs para tipos de medalha (`PONTUAL`, `MVP`, `CONSISTENTE`) e ausencia de specs dedicados encontrada nesta auditoria.
- Por que nao implementar sem cuidado: experiencia pode parecer incompleta e chamadas automaticas a `verificar` podem causar efeitos colaterais.

### Pagamentos Super Admin

- Causa: `payment-reconciliation.service.ts` declara confiabilidade parcial em faturamento por usar `updatedAt` como proxy de aprovacao, ja que nao existe `paidAt`.
- Por que nao implementar novas analises financeiras sem ajuste: numeros podem ser validos como estimativa, mas nao como contabilidade precisa.

### Clientes por CPF

- Causa: rota publica por CPF e duplicidade de decorator em `GET /clientes`.
- Por que nao implementar agora: risco de contrato confuso e exposicao de dado pessoal se a tela ampliar uso indevido.

## 7. Backend ja implementado no frontend

Ja existe consumidor frontend para:

- Caixa operacional: abertura, resumo, movimentacoes, sangrias e fechamento.
- Caixa financeiro avancado do PR 2: relatorios, gestao, analytics e auditoria.
- Planos: gestao Super Admin, features do tenant e planos publicos.
- Super Admin tenants: listagem, detalhes, troca de plano, trial/demo, exclusao e timeline.
- Pagamentos: checkout, assinatura, transacoes e configuracoes admin.
- Suporte: tickets, notificacoes, comentarios, anexos e Super Admin support.
- Backups: status, registros, scan, validacao, limpeza e restore test.
- Incidentes: plataforma, incidentes, public status e fluxo de resolucao.
- Client errors: captura e gestao Super Admin.
- Leads comerciais: listagem e metricas.
- Operacao: mesas, ambientes, produtos, comandas, pedidos, funcionarios, turnos, avaliacoes, eventos e pontos de entrega.
- AuthGuard/Sidebar: CAIXA pode acessar `/caixa`, `/dashboard/suporte` e `/dashboard/perfil` apos hotfix.

Evitar retrabalho nessas areas, salvo ajustes pequenos ou cobertura de testes.

## 8. Riscos de plano/tenant

### Riscos P0

Nenhum risco P0 novo foi encontrado nesta auditoria por leitura de codigo. Os endpoints financeiros de caixa sensiveis estao protegidos por `caixa_avancado` apos PR 2.

### Riscos P1

1. Ranking/medalhas ainda misturam features no frontend. `analytics` e `medalhas` devem ser tratados como contratos separados.
2. `GET /analytics/garcons/:id/estatisticas` tem bug de parametro e deve ser corrigido antes de uma evolucao visual relevante.
3. Relatorios de pedido/ambiente podem exibir numeros parciais ou acumulados como se fossem periodo fechado.
4. Pagamentos Super Admin usam `updatedAt` como proxy de data de aprovacao em metricas de faturamento.
5. Rotas publicas de clientes por CPF exigem revisao antes de telas novas com dados pessoais.

### Observacoes tenant

- Caixa usa `FeatureGuard`, roles e checagens de escopo para CAIXA quando necessario.
- Analytics usa repositorios tenant-aware e `Feature.ANALYTICS`.
- Medalhas usa repositorios tenant-aware e `Feature.MEDALHAS`.
- Pedido analytics usa `BaseTenantRepository` e preserva filtros tenant com query builder.
- Super Admin e backups sao globais por desenho, nao por tenant de usuario comum.
- Rotas publicas devem ser tratadas caso a caso, especialmente clientes, eventos e pontos de entrega.

## 9. Priorizacao sugerida

### PR pequeno 1  Ranking e medalhas com gates separados

Escopo:

- Corrigir `@Query('id')` para `@Param('id')` em `GET /analytics/garcons/:id/estatisticas`.
- Separar frontend de ranking (`analytics`) e medalhas (`medalhas`).
- Garantir que ranking funcione sem medalhas.
- Evitar chamada automatica a `verificar` quando `medalhas` nao existir.

Arquivos provaveis:

- `backend/src/modulos/analytics/analytics.controller.ts`
- spec de analytics a criar/ajustar
- `frontend/src/app/(protected)/garcom/ranking/page.tsx`
- `frontend/src/services/rankingService.ts`
- teste frontend do ranking

Testes:

- tenant com `analytics` sem `medalhas`
- tenant com `analytics` e `medalhas`
- tenant sem `analytics`
- `GET /analytics/garcons/:id/estatisticas` recebe `id` por param

Risco: medio.

### PR pequeno 2  Historico real de caixa

Escopo:

- Substituir mock de `/caixa/historico` por `caixaService.getHistorico`.
- Manter `FeatureGate(Feature.CAIXA_AVANCADO)`.
- Nao alterar backend se o contrato atual for suficiente.

Arquivos provaveis:

- `frontend/src/app/(protected)/caixa/historico/page.tsx`
- testes da pagina de historico

Testes:

- tenant com `caixa_avancado` ve historico real.
- tenant sem `caixa_avancado` ve bloqueio claro.
- nao exibir zeros/mock como dado real.

Risco: baixo/medio por ser financeiro, mas backend ja esta protegido.

### PR pequeno 3  Analytics gerencial nao usado

Escopo:

- Criar services/telas/cards para produtos mais vendidos e performance de garcons.
- Antes de ambientes/performance, decidir se periodo deve filtrar ou se sera acumulado.
- Nao misturar com medalhas.

Arquivos provaveis:

- `frontend/src/services/analyticsService.ts`
- dashboard/relatorios ou nova aba gerencial
- testes frontend
- possivel spec backend se ajustar filtros

Testes:

- tenant com `analytics` ve cards.
- tenant sem `analytics` nao chama endpoints.
- dados vazios nao viram zeros falsos.

Risco: medio.

## 10. Conclusao

O que ja da para implementar no frontend agora:

- Historico real de caixa em `/caixa/historico`, usando o endpoint ja protegido por `caixa_avancado`.
- Produtos mais vendidos e performance de garcons, desde que aceito o risco de baixa cobertura especifica do modulo analytics.
- Melhorias pequenas em suporte/Super Admin ja implementados, sem abrir novo contrato sensivel.

O que precisa de ajuste backend primeiro:

- `GET /analytics/garcons/:id/estatisticas` precisa usar `@Param('id')`.
- Relatorio geral de pedidos precisa revisar o `take: 10` no resumo antes de novas visualizacoes gerenciais.
- Ambientes/performance precisa aplicar ou explicitar filtros de periodo.
- Clientes precisa limpar contrato antes de novas telas sensiveis.

O que nao deve ser mexido agora:

- Pagamentos/precos, salvo auditoria financeira especifica.
- Novas metricas contabeis baseadas em `updatedAt` sem contrato de confiabilidade.
- Medalhas com side effects automaticos em `GET /verificar`.
- Rotas publicas de CPF sem revisao.

Proximo PR mais seguro:

- Se seguir a trilha do produto: PR 4 Ranking/medalhas com gates separados, incluindo a correcao pequena do parametro de estatisticas.
- Se quiser menor risco operacional: PR Historico real de caixa, apenas frontend, usando endpoint ja pronto e gateado.
