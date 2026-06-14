# Auditoria do Super Admin e Controle Operacional SaaS

**Data:** 2026-06-14  
**Escopo:** painel Super Admin, backend, CI/CD, infraestrutura, documentação e produção em modo somente leitura  
**Regra:** nenhuma escrita, correção, deploy ou alteração manual foi executada em produção

## Objetivo

Verificar, com base no código e no estado observável de produção, o que já existe e o que
ainda falta para o Super Admin funcionar como centro de controle profissional do SaaS:

- manter a plataforma e os tenants disponíveis;
- detectar falhas antes do cliente;
- identificar o impacto por tenant;
- permitir diagnóstico e reparo seguro;
- manter rastreabilidade operacional.

## Fontes Verificadas

- Código em `backend/src`, `frontend/src`, `scripts`, `docker-compose.micro.yml` e
  `.github/workflows/ci.yml`.
- Documentos ativos em `docs/super-admin`, `docs/operations`, `docs/observability`,
  `docs/infra` e `docs/deploy`.
- VM de produção por SSH somente leitura.
- PostgreSQL de produção por consultas agregadas somente leitura.

## Resumo Executivo

O Pub System já possui uma base operacional relevante: gestão do ciclo de vida dos tenants,
auditoria, timeline, suporte com SLA, incidentes, notificações, erros frontend, runbooks,
backup manual, validação de backup, teste de restore, health/readiness, Sentry e deploy
Blue-Green.

Entretanto, o estado atual ainda não garante operação SaaS contínua e reparo rápido:

1. O backup automático diário grava em diretório diferente daquele monitorado pelo painel.
2. O painel pode indicar rollback disponível sem existir container anterior executável.
3. Não existe alta disponibilidade: backend, Redis e PostgreSQL estão em uma única VM.
4. Não existe smoke sintético autenticado e contínuo dos fluxos críticos de um tenant.
5. Parte do status operacional retorna aproximações, não métricas reais de filas e tenants.
6. Há backlog operacional aberto: 12 incidentes high, 9 tickets abertos e 13 notificações
   não lidas.

## Estado Real de Produção

Snapshot somente leitura realizado em 2026-06-14:

| Item | Resultado observado |
|---|---|
| Host | Uptime de 185 dias; disco `/` com 32% de uso |
| Nginx | `active` |
| Docker | `active` |
| Backend ativo | `pub-backend-blue`, healthy, `restart=unless-stopped` |
| Backend anterior | Não existe container green ou outro backend anterior |
| PostgreSQL | `pub-postgres`, healthy, `restart=unless-stopped` |
| Redis | `pub-redis`, ativo, `restart=unless-stopped`, sem healthcheck Docker |
| Readiness público | `status=ok` |
| RLS no readiness | `enabled=false`, `dryRun=false`, 22 tabelas com RLS |
| Sentry backend | `SENTRY_ENABLED=true` e `SENTRY_DSN` configurado |
| Alertas internos SA | `SUPER_ADMIN_ALERTS_ENABLED=true` |
| Restore test | `BACKUP_RESTORE_TEST_ENABLED=true` |
| Cor ativa | `blue` |
| Release ativa | `9ce5c7ec9`, deploy em 2026-06-12T14:19:22Z |
| Release anterior registrada | `33e719f63`, mas sem container anterior disponível |

### Estado agregado no banco

| Controle | Resultado |
|---|---|
| Tenants | 11 `TRIAL`, 2 `INATIVO`; nenhum `ATIVO` |
| Lifecycle | 11 `NORMAL`, 2 `DEMO_INTERNAL` |
| Incidentes | 12 `open/high`; 9 fechados |
| Suporte | 9 tickets abertos, incluindo 2 `critical` |
| Notificações Super Admin | 13 não lidas de 13 |
| Registros de backup | 1 `ok`, 11 `warning`, 3 `critical` |
| Restore test registrado | 1 `passed`, 14 `not_configured` |

## Controles Já Implementados

| Área | Evidência real | Estado |
|---|---|---|
| Gestão de tenants | `SuperAdminController`, `SuperAdminService`, `TenantProvisioningService` | Implementado |
| Ações críticas | motivo obrigatório, auditoria, flags e confirmação para hard delete | Implementado |
| Isolamento tenant | guards, contexto tenant, RLS, checks de CI e testes | Implementado; RLS não está habilitado em produção |
| Timeline por tenant | módulo `tenant-timeline` e aba no modal do tenant | Implementado |
| Auditoria | painel global e por tenant, BullMQ com fallback | Implementado |
| Suporte | tickets, comentários, anexos, SLA e notificações | Implementado |
| Incidentes | criação, acknowledge, impacto, tenants afetados, resolução e status público | Implementado |
| Runbooks | catálogo e recomendação por tipo de incidente | Implementado |
| Erros frontend | captura, painel e conversão em incidente | Implementado |
| Backup manual | `POST /super-admin/backups/create` executa `pg_dump` | Implementado |
| Monitor de backup | status, registros, checksum, scan e eventos | Implementado |
| Teste de restore | execução manual e job semanal quando habilitado | Implementado e habilitado |
| Health | `/health`, `/health/live`, `/health/ready`, `/health/metrics` | Implementado |
| Operações | deploy, infraestrutura e smoke em `/super-admin/operations/*` | Implementado; exibido na página de incidentes |
| Deploy | workflow Blue-Green com health, readiness, smoke e switch | Implementado |
| Sentry | backend habilitado em produção | Implementado e ativo |

## Lacunas Comprovadas

### P1 - Corrigir antes de considerar a operação resiliente

#### 1. Backup automático não alimenta o monitor do Super Admin

**Fatos:**

- O cron da VM executa diariamente:
  `docker exec pub-postgres pg_dump ... > /home/ubuntu/backups/backup_YYYY-MM-DD.sql`.
- O backend recebe `BACKUP_DIR=/backups`.
- O deploy monta `~/pub-system/backups:/backups`.
- O backup mais recente no diretório monitorado é de 2026-06-12.
- O cron possui backup de 2026-06-14 em `/home/ubuntu/backups`.
- O banco registra 11 backups em warning e 3 critical.

**Impacto:** o backup diário existe, mas o painel, o job de verificação, os alertas e o teste
de restore não enxergam esse arquivo.

**Implementação necessária:** unificar a automação no diretório oficial
`~/pub-system/backups`, gerar formato aceito pelo monitor e validar automaticamente o arquivo
criado. A alteração deve ser feita por procedimento de infraestrutura controlado, não por
ação manual improvisada em produção.

#### 2. Rollback disponível pode ser falso positivo

**Fatos:**

- `OperationsService` calcula `rollbackAvailable` pela existência de commit anterior em
  `releases.json`.
- Produção registra release anterior green.
- Produção possui somente `pub-backend-blue`; não existe container green.
- `deploy-blue-green.sh` remove a cor antiga após 10 segundos.
- `rollback-global.sh` exige que o container anterior esteja saudável e aborta se não estiver.

**Impacto:** o painel pode informar rollback disponível, mas o rollback imediato não pode ser
executado após o cleanup.

**Implementação necessária:** definir uma estratégia única:

- manter o container anterior saudável por uma janela de rollback; ou
- recriar a release anterior a partir da imagem preservada antes do switch.

O endpoint de operações deve validar container, porta e health reais antes de retornar
`rollbackAvailable=true`.

#### 3. Não há alta disponibilidade da camada de dados e API

**Fatos:**

- Produção possui uma única VM.
- Existe um backend ativo, um PostgreSQL e um Redis nessa VM.
- Todos usam `restart=unless-stopped`, o que recupera processo/container, mas não falha da VM.

**Impacto:** falha do host, volume ou PostgreSQL deixa todos os tenants indisponíveis.

**Implementação necessária:** plano de continuidade com segundo nó ou serviços gerenciados,
backup externo e procedimento de recuperação medido. O painel não consegue reparar falha
total da própria VM onde está hospedado.

#### 4. Falta monitor sintético autenticado dos fluxos críticos

**Fatos:**

- `OperationsService.getSmokeStatus()` verifica apenas `/health` e `/health/ready`.
- O retorno declara `criticalSmokeAvailable: false` e informa que credenciais sintéticas não
  estão configuradas.
- O health por tenant verifica cadastro, admin, empresa, produtos, mesas e pedidos; não testa
  login, criação de pedido, caixa, WebSocket ou isolamento em execução.

**Impacto:** a API pode estar saudável enquanto um tenant não consegue operar.

**Implementação necessária:** smoke sintético contínuo em tenant de demonstração protegido,
cobrindo login, consulta operacional, pedido/comanda/caixa e WebSocket, sem gerar dados
financeiros reais. Falhas devem criar incidente e alerta.

#### 5. Alertas externos não estão comprovadamente ativos

**Fatos:**

- Sentry e alertas internos do Super Admin estão ativos.
- Nenhuma flag `ALERTING_*` foi encontrada no container ativo.
- Existem 13 notificações Super Admin não lidas e 12 incidentes high abertos.
- Monitor externo de uptime não pode ser confirmado pelo código ou pela VM.

**Impacto:** alertas podem ficar restritos ao painel que precisa ser aberto manualmente.

**Implementação necessária:** configurar e testar pelo menos um canal externo independente da
VM, com confirmação de entrega e escalonamento. Registrar o monitor externo e o responsável
na documentação operacional.

### P2 - Corrigir para tornar o painel confiável e escalável

#### 6. Métricas operacionais aproximadas

**Fatos:**

- `InternalStatusController.getTenantCount()` consulta `tenants."isActive"`, coluna que não
  existe na entidade `Tenant`; em erro retorna `active: -1`.
- `InternalStatusController.getQueueStats()` retorna `pending: 0` e `failed: 0` sem consultar
  BullMQ.
- `OperationsService.checkBullMQ()` testa uma chave de cache Redis e lista filas fixas; não
  consulta jobs waiting, active ou failed.
- O readiness considera BullMQ operacional quando o Redis responde.

**Implementação necessária:** consultar status real por `tenants.status` e métricas reais das
filas BullMQ. Diferenciar Redis acessível de fila operacional.

#### 7. Health score do tenant não representa disponibilidade

**Fatos:**

- O score usa alertas de configuração e cadastro.
- `PAYMENT_UNKNOWN` ainda é adicionado sempre, embora exista
  `PaymentReconciliationService`.
- O score não usa erros recentes, tickets, incidentes, latência, último login ou falha de
  smoke do tenant.

**Implementação necessária:** renomear o score atual para saúde cadastral/onboarding ou
integrar sinais operacionais reais, mantendo a origem e a confiabilidade de cada métrica.

#### 8. Consultas sequenciais no dashboard global

**Fatos:**

- `listTenants()` percorre tenants sequencialmente.
- `getDashboardSummary()` chama `getTenantHealth()` sequencialmente para cada tenant.

**Impacto:** o painel degrada conforme a quantidade de tenants cresce.

**Implementação necessária:** agregações SQL, paginação backend e processamento em lote.

#### 9. Backlog operacional sem triagem concluída

**Fatos:**

- Existem 12 incidentes high abertos.
- Existem 9 tickets abertos, incluindo 2 critical.
- As 13 notificações do Super Admin estão não lidas.

**Implementação necessária:** rotina operacional de acknowledge, responsável, prazo,
resolução e fechamento. Este item exige processo e uso do que já está implementado, não um
novo módulo.

### P3 - Melhorias de controle

#### 10. Redis sem healthcheck Docker

O Redis está operacional e é validado pelo readiness da aplicação, mas o container
`pub-redis` não possui healthcheck Docker. Adicionar healthcheck melhora diagnóstico e
orquestração sem substituir o readiness da aplicação.

#### 11. Centro operacional fragmentado

O dashboard inicial mostra métricas, tenants e backup. Deploy, infraestrutura e smoke são
carregados na página de incidentes. Para controle geral, o dashboard principal ainda não
apresenta estado consolidado de operações, incidentes abertos, tickets críticos, notificações
não lidas e disponibilidade real de rollback.

## Divergências Entre Documentação e Código

| Documento/afirmação | Estado comprovado atual |
|---|---|
| `super-admin-24-7-audit.md`: suporte ausente | Suporte, SLA, anexos e notificações estão implementados |
| `super-admin-24-7-audit.md`: sem criação de backup | Criação manual via painel/backend está implementada |
| `super-admin-24-7-audit.md`: sem restore | Teste de restore manual e semanal está implementado |
| `super-admin-24-7-audit.md`: MRR hardcoded em zero | MRR é calculado por subscriptions ativas |
| `super-admin-24-7-audit.md`: pagamento em dia sempre true | Código consulta status de pagamento do tenant |
| `super-admin-24-7-audit.md`: hard delete sem auditoria | Hard delete possui auditoria obrigatória antes da exclusão |
| Docs oficiais: backup em `~/pub-system/backups` | Cron real grava em `/home/ubuntu/backups` |
| Operações: rollback disponível por release anterior | Container anterior não existe após cleanup |

O documento `docs/super-admin/super-admin-24-7-audit.md` deve ser tratado como histórico de
2026-06-09, não como fonte do estado atual.

## Ordem Segura de Implementação

1. Unificar o backup automático com o diretório monitorado e comprovar restore.
2. Corrigir a semântica e a execução real de rollback Blue-Green.
3. Configurar alerta externo independente e rotina de triagem.
4. Implementar smoke sintético autenticado do tenant demo.
5. Corrigir métricas falsas/aproximadas de tenants, BullMQ e rollback.
6. Consolidar o estado operacional no dashboard principal.
7. Planejar alta disponibilidade e recuperação fora da VM única.
8. Otimizar consultas globais antes do crescimento da base de tenants.

## Critérios de Aceite Operacional

O controle SaaS pode ser considerado profissional quando:

- backup diário aparece no painel, é validado e possui restore test recente;
- rollback informado como disponível pode ser executado e foi testado;
- alerta crítico chega fora da plataforma;
- smoke autenticado detecta falha de fluxo mesmo com `/health` verde;
- cada incidente e ticket crítico possui acknowledge, responsável e prazo;
- métricas do painel indicam fonte e confiabilidade;
- falha da VM possui procedimento de recuperação testado e tempo medido;
- nenhum controle depende de informação apenas documental.

## Ações Não Executadas

- Nenhum arquivo, cron, container, variável, banco ou serviço de produção foi alterado.
- Nenhum backup ou restore foi executado.
- Nenhum incidente, ticket ou notificação foi modificado.
- Nenhum deploy ou rollback foi executado.
