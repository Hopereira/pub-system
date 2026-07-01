# Relatorio de Auditoria  Dashboards, Relatorios, Planos e Tenants

Data: 2026-07-01

Escopo: auditoria estatica por leitura de documentacao e codigo. Nenhum endpoint foi chamado em producao, nenhum banco foi acessado e nenhuma validacao runtime foi executada.

## 1. Resumo executivo

- Total de telas de dashboard/relatorio encontradas: 24
- Total de endpoints backend encontrados: 52 endpoints/rotas relevantes para dashboards, relatorios, metricas, planos, pagamentos, backups, suporte e Super Admin
- Total de telas funcionais: 13
- Total de telas parcialmente funcionais: 7
- Total de telas quebradas: 2
- Total de telas mockadas/hardcoded: 2
- Total de endpoints sem frontend: 8
- Total de telas sem endpoint real: 1
- Total de riscos de plano: 7
- Total de riscos multi-tenant/autorizacao: 4
- Recomendacao geral: avancar com uma sprint propria de Relatorios + Planos + Tenants antes de ampliar dashboards financeiros. A base existe, mas ha divergencias de FeatureGate, @RequireFeature, papeis e algumas telas incompletas.

Status geral: Parcial. Os dashboards principais funcionam com dados reais em varios pontos, mas ha lacunas relevantes em caixa, ranking/medalhas, relatorios operacionais e governanca de plano.

## 2. Metodologia

Documentos lidos:

- `docs/current/CAPABILITIES.md`
- `docs/current/ARQUITETURA.md`
- `docs/current/API.md`
- `docs/architecture/multi-tenant.md`
- `docs/sessions/2026-05-16/RELATORIO_AUDITORIA_RELATORIOS_ADMIN.md`
- `docs/sessions/2026-05-16/RELATORIO_SESSAO_RELATORIOS_ADMIN_PENDENCIAS.md`
- Relatorios recentes em `docs/sessions/` relacionados a pedidos, caixa, analytics, SaaS, planos e tenant.

Diretorios auditados:

- `frontend/src/app/(protected)/dashboard/`
- `frontend/src/app/(protected)/caixa/`
- `frontend/src/app/(protected)/garcom/`
- `frontend/src/app/(protected)/super-admin/`
- `frontend/src/components/dashboard/`
- `frontend/src/services/`
- `frontend/src/hooks/usePlanFeatures.tsx`
- `backend/src/modulos/analytics/`
- `backend/src/modulos/pedido/`
- `backend/src/modulos/caixa/`
- `backend/src/modulos/medalha/`
- `backend/src/modulos/plan/`
- `backend/src/modulos/payment/`
- `backend/src/modulos/audit/`
- `backend/src/modulos/backup-monitor/`
- `backend/src/modulos/support/`
- `backend/src/modulos/incidents/`
- `backend/src/modulos/client-errors/`
- `backend/src/common/tenant/`

Buscas realizadas:

- `FeatureGate`, `hasFeature`, `Feature`, `plan`, `plano`, `tenant`, `dashboard`, `relatorio`, `analytics`, `metricas`, `ranking`, `caixa`, `backup`, `mock`, `hardcoded`
- `@Controller`, `@Get`, `@Post`, `@RequireFeature`, `FeatureGuard`, `tenantId`, `tenant_id`, `createQueryBuilder`, `raw`

Limitacoes:

- A tabela `plans` nao foi consultada. Plano confirmado apenas pelo codigo e pela documentacao.
- Nao houve teste de runtime, login, API local, API de producao, banco, VM ou deploy.
- Telas Super Admin foram auditadas como dashboards globais de plataforma; por definicao elas cruzam tenants, mas exigem `SUPER_ADMIN`.

O que nao foi executado:

- Nenhum `npm run`.
- Nenhuma chamada HTTP.
- Nenhum script contra banco.
- Nenhuma migration.
- Nenhum deploy.
- Nenhum commit.

## 3. Mapa de planos/features

Fonte de verdade esperada: tabela `plans`.

Codigo atual:

- Backend usa `PlanFeaturesService.getFeaturesFromDb()` e fallback hardcoded em `backend/src/common/tenant/services/plan-features.service.ts`.
- `FeatureGuard` consulta tenant, plano e features, com cache de 5 minutos.
- Frontend usa `GET /plan/features` em `frontend/src/hooks/usePlanFeatures.tsx`.
- Fallback frontend `PLAN_FALLBACK` diverge do backend: backend FREE inclui `turnos` e `avaliacoes`; fallback frontend FREE nao inclui esses dois.

| Feature | Frontend | Backend | Plano esperado pelo codigo | Protecao frontend | Protecao backend | Status | Risco |
|---|---|---|---|---|---|---|---|
| `analytics` | `/dashboard`, `/dashboard/relatorios`, sidebar | `AnalyticsController`, `PedidoAnalyticsController` | BASIC no fallback/canonical atual | Parcial | Sim | Parcial | Docs/comentarios ainda dizem PRO em alguns pontos; relatorio financeiro de caixa nao usa essa feature |
| `relatorios_avancados` | Sem tela especifica encontrada | Sem endpoint especifico encontrado | PRO | Nao aplicavel | Nao aplicavel | Nao usado | Feature existe sem contrato claro |
| `medalhas` | `/garcom/ranking` usa endpoints | `MedalhaController` | PRO | Nao | Sim | Parcial | Tela chama medalhas sem FeatureGate e pode quebrar para plano sem PRO |
| `caixa_avancado` | Caixa/relatorios parecem candidatos | Nenhum `@RequireFeature` no `CaixaController` | PRO | Nao | Nao | Risco plano | Relatorios financeiros podem ser acessados por role sem plano correto |
| `avaliacoes` | Card no `/dashboard` por `hasFeature` | `AvaliacaoController` | FREE/BASIC no backend atual | Parcial | Sim | OK/parcial | Fallback frontend pode esconder FREE indevidamente |
| `turnos` | Contexto de turno/check-in | `TurnoController` | FREE no backend atual | Sem gate especifico nesta auditoria | Sim | Parcial | Sidebar hardcoded diz Pro, backend/canonical diz Free |
| `pontos_entrega` | `/dashboard/admin/pontos-entrega` | `PontoEntregaController` | BASIC | Sim | Sim | OK | Baixo |
| `eventos` | `/dashboard/admin/agenda-eventos` | `EventoController` | BASIC | Sim | Sim | OK | Baixo |
| `backup_export` | `/dashboard/admin/configuracoes/backup` | `TenantSettingsController` | PRO | Sim | Sim | OK | Baixo |
| `media_manager` | `/dashboard/admin/configuracoes/midias` | `TenantSettingsController` | PRO | Sim | Sim | OK | Baixo |
| `slug_url` | `/dashboard/admin/configuracoes/slug` | `EmpresaController` | PRO | Sim | Sim | OK | Baixo |
| `clientes` | Servicos/telas de cliente | `ClienteController` | BASIC | Parcial | Sim | Parcial | Fora do foco principal de relatorios |

Plano confirmado na tabela `plans`: Nao verificado.

## 4. Inventario frontend

| Tela | Rota | Arquivo | Tipo | Endpoints chamados | FeatureGate | Plano | Mock/hardcoded | Status |
|---|---|---|---|---|---|---|---|---|
| Dashboard geral | `/dashboard` | `frontend/src/app/(protected)/dashboard/page.tsx` | dashboard/cards | `/caixa/analytics/resumo`, `/analytics/pedidos/relatorio-geral`, `/comandas/search`, `/mesas`, `/pedidos`, `/avaliacoes/estatisticas/hoje` | Parcial por `hasFeature` | BASIC para analytics | Fallbacks zerados em erro | Parcial |
| Relatorios administrativos | `/dashboard/relatorios` | `frontend/src/app/(protected)/dashboard/relatorios/page.tsx` | relatorio financeiro/operacional/auditoria | `/caixa/analytics/resumo`, `/analytics/pedidos/relatorio-geral`, `/caixa/auditoria/vendas-dashboard` | Sim, `analytics` | BASIC no codigo | Nao | Funcional para ADMIN; parcial para roles fora da sidebar |
| Ranking de garcons | `/garcom/ranking` | `frontend/src/app/(protected)/garcom/ranking/page.tsx` | ranking/gamificacao | `/analytics/garcons/ranking`, `/analytics/garcons/:id/estatisticas`, `/medalhas/garcom/:id`, `/medalhas/garcom/:id/progresso`, `/medalhas/garcom/:id/verificar` | Nao | BASIC para ranking, PRO para medalhas | Nao | Quebrado/parcial |
| Area do caixa | `/caixa` | `frontend/src/app/(protected)/caixa/page.tsx` | dashboard operacional | `/caixa/aberto`, `/pedidos`, `/comandas/search`, WebSocket | Nao | Incerto | Card "Historico" marcado "Em breve" mas linka | Parcial |
| Relatorios de caixa | `/caixa/relatorios` | `frontend/src/app/(protected)/caixa/relatorios/page.tsx` | relatorio financeiro | `/caixa/relatorio/vendas-por-caixa` | Nao | Incerto/possivel `caixa_avancado` | Nao | Funcional com risco plano/role |
| Gestao de caixas | `/caixa/gestao` | `frontend/src/app/(protected)/caixa/gestao/page.tsx` | dashboard/listagem gerencial | `/caixa/aberto/todos`, `/caixa/:id/resumo` | Nao | Incerto/possivel `caixa_avancado` | Nao | Funcional/parcial |
| Historico de caixa | `/caixa/historico` | `frontend/src/app/(protected)/caixa/historico/page.tsx` | relatorio/listagem | Nenhum endpoint chamado | Nao | Incerto | Sim, estado sempre `[]` e aviso "em desenvolvimento" | Quebrado/mockado |
| Gestao de pedidos | `/dashboard/gestaopedidos` | `frontend/src/app/(protected)/dashboard/gestaopedidos/*` | dashboard operacional/listagem | `/pedidos`, `/ambientes`, status de itens | Nao | Base | Nao | Funcional |
| Operacional por ambiente | `/dashboard/operacional/:ambienteId` | `frontend/src/app/(protected)/dashboard/operacional/[ambienteId]/OperacionalClientPage.tsx` | kanban operacional | `/pedidos`, `/ambientes`, status de itens | Nao | Base | Nao | Funcional |
| Pedidos prontos/pendentes/todos | `/dashboard/operacional/*` | `frontend/src/app/(protected)/dashboard/operacional/*` | listagens operacionais | `/pedidos`, `/pedidos/prontos`, endpoints de status | Nao | Base | Nao | Funcional |
| Mapa de mesas | `/dashboard/operacional/mesas` | `frontend/src/app/(protected)/dashboard/operacional/mesas/page.tsx` | mapa/listagem | `/mesas`, `/comandas`, `/pedidos` | Nao | Base | Nao | Funcional |
| Mapa visual garcom | `/garcom/mapa-visual` | `frontend/src/app/(protected)/garcom/mapa-visual/page.tsx` | mapa visual | `/mesas/mapa/visualizar`, comandas/pedidos | Nao | Base/BASIC se pontos | Nao | Funcional |
| Visualizar mapa | `/dashboard/mapa/visualizar` | `frontend/src/app/(protected)/dashboard/mapa/visualizar/page.tsx` | mapa visual | `/mesas/mapa/visualizar` | Nao | Base | Nao | Funcional |
| Meu plano | `/dashboard/configuracoes/plano` | `frontend/src/app/(protected)/dashboard/configuracoes/plano/page.tsx` | plano/upgrade | `/plan/compare` | Nao | Base | Nao | Funcional |
| Super Admin dashboard | `/super-admin` | `frontend/src/app/(protected)/super-admin/page.tsx` | dashboard SaaS | `/super-admin/metrics`, `/super-admin/tenants`, `/super-admin/backups/status` | Cargo SUPER_ADMIN | Nao depende de tenant | Planos hardcoded em selects | Funcional |
| Super Admin tenants | `/super-admin/tenants` | `frontend/src/app/(protected)/super-admin/tenants/page.tsx` | listagem gerencial | `/super-admin/tenants`, detalhes e acoes | Cargo SUPER_ADMIN | Nao depende de tenant | Planos hardcoded em filtros | Funcional |
| Super Admin planos | `/super-admin/planos` | `frontend/src/app/(protected)/super-admin/planos/page.tsx` | planos/faturamento | `/plans`, `/plans/public`, pagamentos | Cargo SUPER_ADMIN | Tabela `plans` | Nao relevante | Funcional/parcial |
| Gestao de planos | `/super-admin/planos/gestao` | `frontend/src/app/(protected)/super-admin/planos/gestao/page.tsx` | CRUD planos | `/plans` | Cargo SUPER_ADMIN | Tabela `plans` | Placeholders | Funcional |
| Pagamentos SaaS | `/super-admin/pagamentos` | `frontend/src/app/(protected)/super-admin/pagamentos/page.tsx` | financeiro SaaS | `/payments/admin/summary`, `/payments/admin/tenants`, `/payments/admin/configs`, `/super-admin/trial-metrics` | Cargo SUPER_ADMIN | Nao depende de tenant | Gateway metadata hardcoded | Funcional/parcial |
| Backups Super Admin | `/super-admin/backups` | `frontend/src/app/(protected)/super-admin/backups/page.tsx` | monitor/relatorio backup | `/super-admin/backups/*` | Cargo SUPER_ADMIN | Nao depende de tenant | Nao | Funcional |
| Auditoria Super Admin | `/super-admin/auditoria` | `frontend/src/app/(protected)/super-admin/auditoria/page.tsx` | logs auditoria | `/super-admin/audit-logs`, `/super-admin/tenants/:id/audit-logs` | Cargo SUPER_ADMIN | Nao depende de tenant | Nao | Funcional |
| Erros frontend | `/super-admin/erros` | `frontend/src/app/(protected)/super-admin/erros/page.tsx` | relatorio erros | `/super-admin/client-errors` | Cargo SUPER_ADMIN | Nao depende de tenant | Nao | Funcional |
| Incidentes | `/super-admin/incidentes` | `frontend/src/app/(protected)/super-admin/incidentes/page.tsx` | incidentes/status | `/super-admin/platform-health`, `/super-admin/incidents/*` | Cargo SUPER_ADMIN | Nao depende de tenant | Nao | Funcional |
| Leads comerciais | `/super-admin/leads` | `frontend/src/app/(protected)/super-admin/leads/page.tsx` | funil/listagem | `/super-admin/leads`, `/super-admin/leads/metrics` | Cargo SUPER_ADMIN | Nao depende de tenant | Nao | Funcional |

## 5. Inventario backend

| Endpoint | Controller | Service | Feature | Tenant filter | Consumido por frontend | Status | Risco |
|---|---|---|---|---|---|---|---|
| `GET /analytics/pedidos/relatorio-geral` | `PedidoAnalyticsController` | `PedidoAnalyticsService` | `analytics` | BaseTenantRepository/query builder tenant-scoped | Sim | Parcial | `getResumoGeral` usa `take: 10`, podendo subcontar totais |
| `GET /analytics/pedidos/tempos` | `PedidoAnalyticsController` | `PedidoAnalyticsService` | `analytics` | Tenant-scoped | Service existe, pouco/nao usado | Parcial | TODO: sem timestamps de item para tempos reais |
| `GET /analytics/garcons/performance` | `AnalyticsController` | `AnalyticsService` | `analytics` | Tenant-scoped | Nao encontrado | Nao usado | Baixo |
| `GET /analytics/ambientes/performance` | `AnalyticsController` | `AnalyticsService` | `analytics` | Tenant-scoped | Nao encontrado | Nao usado/parcial | Periodo nao parece filtrar itens |
| `GET /analytics/produtos/mais-vendidos` | `AnalyticsController` | `AnalyticsService` | `analytics` | Tenant-scoped | Nao encontrado | Nao usado | Baixo |
| `GET /analytics/garcons/ranking` | `AnalyticsController` | `AnalyticsService` | `analytics` | Tenant-scoped | Sim | Funcional | Baixo |
| `GET /analytics/garcons/:id/estatisticas` | `AnalyticsController` | `AnalyticsService` | `analytics` | Tenant-scoped | Sim | Quebrado provavel | Controller usa `@Query('id')`, nao `@Param('id')` |
| `GET /medalhas/garcom/:id` | `MedalhaController` | `MedalhaService` | `medalhas` | Service precisa manter tenant | Sim | Funcional/parcial | Front nao tem FeatureGate |
| `GET /medalhas/garcom/:id/progresso` | `MedalhaController` | `MedalhaService` | `medalhas` | Service precisa manter tenant | Sim | Funcional/parcial | Front nao tem FeatureGate |
| `GET /medalhas/garcom/:id/verificar` | `MedalhaController` | `MedalhaService` | `medalhas` | Service precisa manter tenant | Sim | Funcional/parcial | Chamada GET concede/verifica estado; exige PRO |
| `GET /caixa/analytics/resumo` | `CaixaController` | `CaixaService` | Nenhuma | TenantId explicito do user | Sim | Funcional | Sem `@RequireFeature` |
| `GET /caixa/auditoria/vendas-dashboard` | `CaixaController` | `CaixaService` | Nenhuma | TenantId explicito | Sim | Funcional | Sem `@RequireFeature` |
| `GET /caixa/relatorio/vendas-por-caixa` | `CaixaController` | `CaixaService` | Nenhuma | QueryBuilder via repo tenant-scoped | Sim | Funcional/parcial | Role `CAIXA` pode consultar consolidado se omitir filtro |
| `GET /caixa/historico` | `CaixaController` | `CaixaService` | Nenhuma | Tenant-scoped | Service existe, tela nao usa | Endpoint nao usado | Tela mockada |
| `GET /caixa/aberto/todos` | `CaixaController` | `CaixaService` | Nenhuma | Tenant-scoped | Sim | Funcional/parcial | Comentario diz admin/gestor, mas role herdada inclui `CAIXA` |
| `GET /plan/features` | `PlanFeaturesController` | `PlanFeaturesService` | N/A | TenantContext/JWT fallback | Sim | Funcional | Se sem tenant e nao super-admin retorna FREE |
| `GET /plan/compare` | `PlanFeaturesController` | `PlanFeaturesService` | N/A | TenantContext | Sim | Funcional | Sem validacao runtime |
| `GET /plans/public` | `PlanController` | `PlanService` | Public | N/A | Sim | Funcional | Public OK |
| `GET /plans/features` | `PlanController` | `PlanService` | Public | N/A | Sim | Funcional | Public OK |
| `GET /plans` | `PlanController` | `PlanService` | SUPER_ADMIN | N/A | Sim | Funcional | Baixo |
| `GET /super-admin/metrics` | `SuperAdminController` | `SuperAdminService` | SUPER_ADMIN | Global intencional | Sim | Funcional | Global por desenho |
| `GET /super-admin/tenants` | `SuperAdminController` | `SuperAdminService` | SUPER_ADMIN | Global intencional | Sim | Funcional | Global por desenho |
| `GET /super-admin/dashboard/summary` | `SuperAdminController` | `SuperAdminService` | SUPER_ADMIN | Global intencional | Sim/parcial | Funcional | Nao usado no dashboard principal atual, que chama metricas/lista/status |
| `GET /super-admin/backups/status` | `SuperAdminController` e `BackupMonitorController` | `SuperAdminService`/backup | SUPER_ADMIN | Global intencional | Sim | Funcional | Rota duplicada conceitualmente |
| `GET /payments/admin/summary` | `PaymentController` | `PaymentReconciliationService` | SUPER_ADMIN | Global intencional | Sim | Parcial | Faturamento usa `updatedAt` como proxy |
| `GET /payments/admin/tenants` | `PaymentController` | `PaymentReconciliationService` | SUPER_ADMIN | Global intencional | Sim | Funcional | Baixo |
| `GET /super-admin/backups/*` | `BackupMonitorController` | `BackupMonitorService` | SUPER_ADMIN | Global intencional | Sim | Funcional | Acoes sensiveis exigem motivo/confirmacao |
| `GET /super-admin/audit-logs` | `SuperAdminAuditController` | `AuditService` | SUPER_ADMIN | Global intencional | Sim | Funcional | Baixo |
| `GET /super-admin/client-errors` | `ClientErrorsController` | `ClientErrorsService` | SUPER_ADMIN | Global intencional | Sim | Funcional | Baixo |
| `GET /super-admin/leads/metrics` | `CommercialLeadController` | `CommercialLeadService` | SUPER_ADMIN | Global intencional | Sim | Funcional | Baixo |
| `GET /super-admin/platform-health` | `IncidentsController` | `IncidentsService` | SUPER_ADMIN | Global intencional | Sim | Funcional | Baixo |

## 6. Cruzamento frontend x backend

| Tela/Relatorio | Frontend | Endpoint chamado | Backend | Plano | Tenant | Funcionalidade | Diagnostico |
|---|---|---|---|---|---|---|---|
| Dashboard geral | Sim | Analytics, caixa, pedidos, comandas, mesas | Sim | Parcial | OK | Parcial | Fallbacks zerados podem mascarar erro; caixa analytics sem RequireFeature |
| Relatorios admin | Sim | `/caixa/analytics/resumo`, `/analytics/pedidos/relatorio-geral`, `/caixa/auditoria/vendas-dashboard` | Sim | Front gate analytics; backend parcial | OK | Parcial | Relatorio caixa sem RequireFeature; pedido relatorio ADMIN-only |
| Produtos mais vendidos | Sim no dashboard/relatorio | Via pedido analytics e caixa analytics; endpoint standalone nao usado | Sim | Parcial | OK | Parcial | Endpoint `/analytics/produtos/mais-vendidos` existe mas nao foi encontrado em uso |
| Ranking garcons | Sim | `/analytics/garcons/ranking` | Sim | Backend analytics | OK | OK | Funcional isoladamente |
| Estatisticas garcom | Sim | `/analytics/garcons/:id/estatisticas` | Sim | Backend analytics | OK | Quebrado | Controller le query `id`, nao param |
| Medalhas garcom | Sim | `/medalhas/garcom/:id*` | Sim | Backend PRO | Precisa confirmar service | Parcial | Falta FeatureGate; pode quebrar pagina em planos sem medalhas |
| Relatorio vendas por caixa | Sim | `/caixa/relatorio/vendas-por-caixa` | Sim | Sem gate | OK | Parcial | Role/filtro fragil para CAIXA |
| Historico de caixa | Sim | Nenhum | Existe `/caixa/historico` | Sem gate | N/A | Quebrado | Tela nao chama service; mock/incompleta |
| Gestao de caixas | Sim | `/caixa/aberto/todos`, `/caixa/:id/resumo` | Sim | Sem gate | OK | Parcial | Role herdada pode incluir CAIXA em endpoint de todos |
| Super Admin SaaS | Sim | `/super-admin/*`, `/payments/admin/*` | Sim | SUPER_ADMIN | Global intencional | OK | Risco baixo se `checkSuperAdmin` mantido |

## 7. Telas funcionais

Consideradas funcionais por terem service real, endpoint correspondente e tratamento basico de loading/erro:

- `/dashboard/gestaopedidos`
- `/dashboard/operacional/:ambienteId`
- `/dashboard/operacional/pedidos-prontos`
- `/dashboard/operacional/pedidos-pendentes`
- `/dashboard/operacional/todos-pedidos`
- `/dashboard/operacional/mesas`
- `/garcom/mapa-visual`
- `/dashboard/mapa/visualizar`
- `/dashboard/configuracoes/plano`
- `/super-admin`
- `/super-admin/tenants`
- `/super-admin/backups`
- `/super-admin/auditoria`
- `/super-admin/erros`
- `/super-admin/incidentes`
- `/super-admin/leads`

## 8. Telas parcialmente funcionais

### `/dashboard`

- O que funciona: carrega metricas reais de pedidos, comandas, mesas, caixa e avaliacoes quando as features existem.
- O que nao funciona plenamente: erros de API viram dados zerados/fallbacks; card de produtos usa label visual de plano `PRO` enquanto `analytics` esta como BASIC no codigo.
- Endpoint envolvido: `/caixa/analytics/resumo`, `/analytics/pedidos/relatorio-geral`.
- Risco: UX e plano.
- Prioridade: P2.

### `/dashboard/relatorios`

- O que funciona: chama endpoints reais e possui FeatureGate `analytics`.
- O que nao funciona plenamente: usa relatorios de caixa que nao possuem `@RequireFeature`; o relatorio geral de pedidos e ADMIN-only no backend.
- Endpoint envolvido: `/analytics/pedidos/relatorio-geral`, `/caixa/analytics/resumo`, `/caixa/auditoria/vendas-dashboard`.
- Risco: plano/role.
- Prioridade: P1.

### `/garcom/ranking`

- O que funciona: endpoint de ranking existe e e protegido por `analytics`.
- O que nao funciona: endpoint de estatisticas usa parametro incorreto no controller; medalhas exigem PRO no backend mas nao ha FeatureGate no frontend.
- Endpoint envolvido: `/analytics/garcons/:id/estatisticas`, `/medalhas/garcom/:id*`.
- Risco: quebra de tela por 403/parametro ausente.
- Prioridade: P1.

### `/caixa/relatorios`

- O que funciona: endpoint real de vendas por caixa existe.
- O que nao funciona plenamente: sem FeatureGate e sem `@RequireFeature`; filtro por funcionario para CAIXA depende do frontend.
- Endpoint envolvido: `/caixa/relatorio/vendas-por-caixa`.
- Risco: plano e autorizacao dentro do tenant.
- Prioridade: P1.

### `/caixa/gestao`

- O que funciona: lista caixas abertos e busca resumo por caixa.
- O que nao funciona plenamente: endpoint `/caixa/aberto/todos` aparenta herdar permissao de CAIXA, apesar do comentario indicar admin/gestor.
- Endpoint envolvido: `/caixa/aberto/todos`.
- Risco: role.
- Prioridade: P2.

### `/super-admin/pagamentos`

- O que funciona: usa endpoints reais de pagamento e trial.
- O que nao funciona plenamente: algumas metricas de faturamento sao marcadas como `partial`, usando `updatedAt` como proxy de pagamento.
- Endpoint envolvido: `/payments/admin/summary`.
- Risco: metrica financeira parcial.
- Prioridade: P2.

## 9. Telas quebradas ou sem endpoint

### Problema encontrado: Historico de caixa nao usa endpoint existente

- Tela: `/caixa/historico`
- Endpoint esperado: `GET /caixa/historico`
- Erro provavel: implementacao incompleta no frontend.
- Evidencia no codigo: `carregarHistorico()` apenas executa `setHistorico([])` e a tela exibe aviso de funcionalidade em desenvolvimento.
- Falta controller? Nao.
- Falta service? Nao; `caixaService.getHistorico()` existe.
- Falta rota? Nao.
- Falta FeatureGate? Sim, se for considerado relatorio avancado de caixa.
- Falta @RequireFeature? Sim, se for considerado `caixa_avancado`.
- Impacto: usuario ve historico sempre vazio.
- Prioridade sugerida: P1.

### Problema encontrado: Estatisticas individuais do garcom provavelmente quebradas

- Tela: `/garcom/ranking`
- Endpoint: `GET /analytics/garcons/:id/estatisticas`
- Erro provavel: controller recebe `@Query('id')` em vez de `@Param('id')`.
- Evidencia no codigo: rota tem `:id`; metodo usa `@Query('id') garcomId`.
- Impacto: estatisticas podem retornar erro ou dados incorretos.
- Prioridade sugerida: P1.

## 10. Endpoints existentes sem uso no frontend

- `GET /analytics/garcons/performance`
- `GET /analytics/ambientes/performance`
- `GET /analytics/produtos/mais-vendidos`
- `GET /analytics/pedidos/tempos`
- `GET /super-admin/dashboard/summary` existe, mas o dashboard principal chama `metrics`, `tenants` e `backups/status` diretamente.
- `GET /plans/features` usado por servico de planos/publico, mas nao e o endpoint principal de gating; o gating usa `/plan/features`.
- Endpoints Super Admin operacionais de runbooks/operations aparecem nos services, mas nao fizeram parte do inventario principal de relatorios.

## 11. Telas com mock/hardcoded

- `/caixa/historico`: mock/incompleto perigoso. Sempre mostra lista vazia e aviso de desenvolvimento.
- `/caixa`: card de "Historico" diz "Em breve", mas aponta para `/caixa/historico`.
- `frontend/src/hooks/usePlanFeatures.tsx`: fallback FREE diverge do backend, omitindo `turnos` e `avaliacoes`.
- `frontend/src/components/layout/Sidebar.tsx`: mapa `FEATURE_PLAN_INFO` hardcoded para texto/UX. Deve ser tratado como fallback visual sujeito a stale.
- `/super-admin` e `/super-admin/tenants`: selects hardcoded com `FREE`, `BASIC`, `PRO`, `ENTERPRISE`. Aceitavel como UI operacional, mas a fonte da verdade continua sendo `plans`.
- `/super-admin/pagamentos`: `GATEWAY_INFO` hardcoded e aceitavel como metadata visual; metricas financeiras vem de endpoint real.
- `PaymentService` possui precos/plano hardcoded em fluxo de pagamento. Como a fonte de verdade e `plans`, isso deve ser revisado em sprint propria.

## 12. Riscos de plano/feature

- Relatorios de caixa (`/caixa/analytics/resumo`, `/caixa/auditoria/vendas-dashboard`, `/caixa/relatorio/vendas-por-caixa`) nao possuem `@RequireFeature`.
- `/caixa/relatorios` nao possui `FeatureGate`.
- `/caixa/gestao` nao possui `FeatureGate`.
- `/garcom/ranking` nao possui `FeatureGate` para `analytics` nem para `medalhas`, embora chame endpoints protegidos.
- `Feature.ANALYTICS` esta como BASIC no fallback/canonical atual, mas comentarios/documentos antigos ainda dizem PRO.
- `Feature.TURNOS` aparece como FREE no backend/canonical, mas o `FEATURE_PLAN_INFO` do Sidebar diz Pro.
- `PLAN_FALLBACK` do frontend pode esconder features gratuitas se `/plan/features` falhar.

## 13. Riscos multi-tenant

- Super Admin usa `@SkipTenantGuard()` e acessa dados globais. Isso e intencional, mas todo endpoint depende criticamente de `checkSuperAdmin(user)`. Nao remover essa checagem.
- `GET /caixa/relatorio/vendas-por-caixa` aparenta estar tenant-scoped pelo BaseTenantRepository, mas a restricao "CAIXA ve apenas o proprio caixa" depende do parametro enviado pelo frontend. A API permite role `CAIXA` e nao recebe usuario atual no service para impor o filtro.
- `GET /caixa/aberto/todos` herda roles do controller (`ADMIN`, `GERENTE`, `CAIXA`) apesar do comentario indicar admin/gestor.
- Queries globais de Super Admin usam raw/query builder sem filtro tenant por desenho. Qualquer reutilizacao fora de Super Admin seria risco P0.
- `FeatureGuard` permite usuario autenticado sem tenant quando nao e SUPER_ADMIN depois da checagem de tenant ausente. Auditar antes de reutilizar em rotas sensiveis.

## 14. Priorizacao futura

### P0

- Nao identificado vazamento cross-tenant confirmado por leitura estatica.
- Guardrail: nao mover services globais de Super Admin para rotas tenant sem filtro explicito por `tenant_id`.

### P1

- Corrigir `GET /analytics/garcons/:id/estatisticas` para usar parametro de rota.
- Decidir plano/feature dos relatorios de caixa e aplicar `FeatureGate` + `@RequireFeature` de forma consistente.
- Fazer `/caixa/historico` chamar endpoint real ou remover/ocultar a tela ate ficar pronta.
- Impor no backend que `CAIXA` so consulte o proprio relatorio quando aplicavel.

### P2

- Revisar fallback zerado no `/dashboard` para nao mascarar erro de API como metrica real.
- Alinhar comentarios/docs: `analytics` BASIC vs PRO.
- Alinhar `FEATURE_PLAN_INFO`, `PLAN_FALLBACK` e tabela `plans`.
- Revisar endpoint `/analytics/pedidos/relatorio-geral`: `take: 10` em resumo pode subcontar totais do periodo.
- Revisar `/analytics/pedidos/tempos`, pois ainda nao calcula tempos reais por item.

### P3

- Centralizar labels de plano no frontend usando resposta de `/plan/features` ou `/plan/compare`.
- Documentar quais relatorios sao "base", "analytics" e "caixa_avancado".
- Marcar endpoints nao usados como legado ou criar telas consumidoras.

## 15. Conclusao

Dashboards/relatorios prontos:

- Operacional de pedidos/cozinha/garcom.
- Mapas visual e mesas.
- Super Admin principal, tenants, backups, auditoria, erros, incidentes e leads.
- Dashboard geral como visao parcial, com ressalva de fallback/feature.

Dashboards/relatorios nao prontos:

- `/caixa/historico`.
- Estatisticas individuais do garcom em `/garcom/ranking`.
- Relatorios de caixa como contrato SaaS/plano, por falta de FeatureGate/@RequireFeature.

Riscos de plano:

- Caixa/financeiro nao esta amarrado a `caixa_avancado` ou `analytics`.
- Ranking/medalhas mistura `analytics` e `medalhas` sem gates no frontend.
- Fallbacks de plano divergem do backend e da tabela `plans`.

Riscos multi-tenant/autorizacao:

- Nenhum vazamento cross-tenant confirmado por leitura estatica em rotas tenant-scoped.
- Ha risco de autorizacao intra-tenant em relatorio de caixa para role `CAIXA`.
- Super Admin e global por desenho; nao reutilizar suas queries fora desse contexto.

Deve ser corrigido primeiro:

1. Parametro quebrado de estatisticas do garcom.
2. Governanca de plano/feature para relatorios de caixa.
3. Tela `/caixa/historico` mockada.
4. Filtros de autorizacao para `CAIXA` em relatorios consolidados.

E seguro avancar para desenvolvimento dos relatorios?

Parcial. E seguro planejar a sprint, mas nao e recomendavel ampliar relatorios financeiros/analytics antes de fechar os contratos de plano, FeatureGate, @RequireFeature e autorizacao por role.

