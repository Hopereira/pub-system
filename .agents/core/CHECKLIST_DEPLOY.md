# CHECKLIST DEPLOY DO PUBSYSTEM

Manual oficial de deploy do PubSystem para qualquer IA ou desenvolvedor antes de alteracoes que possam impactar producao.

Este runbook complementa e referencia:

- `.agents/core/Agents.md`
- `.agents/core/AGENTE_IDE_ROADMAP.md`
- `.agents/core/CHECKLIST_PR.md`
- `docs/current/STATUS_PROJETO.md`
- `docs/deploy/production-deploy.md`
- `docs/deploy/BLUE_GREEN_DEPLOY.md`
- `docs/deploy/INCIDENT_RUNBOOK.md`
- `docs/deploy/MIGRATIONS_EXPAND_CONTRACT.md`
- `docs/deploy/DEPLOYMENT_GUIDE.md`
- `docs/current/TROUBLESHOOTING.md`

O deploy oficial do backend e feito via GitHub Actions com blue-green/candidato somente quando acionado por `workflow_dispatch` explicito. O frontend e publicado via Vercel e pode ter automacao propria. Este documento nao substitui os runbooks tecnicos; ele e o gate operacional resumido.

# MISSÃO DO DEPLOY

Producao e prioridade absoluta.

Regras permanentes:

- Nunca fazer deploy sem validacoes.
- CI verde nao e deploy.
- Merge/push em `main` nao e autorizacao de deploy backend/Oracle.
- Rollback deve existir antes do deploy.
- Toda alteracao deve considerar impacto operacional.
- Nenhum deploy pode quebrar tenant isolation, autenticacao, permissoes, FeatureGate, planos, auditoria, banco ou disponibilidade.
- Se houver duvida sobre rollback, parar antes do deploy.

# REGRAS ABSOLUTAS

Nunca executar na VM de producao:

- `docker build`
- `npm install`
- `docker system prune --volumes`

Nunca remover:

- `infra_postgres_data`

Nunca alterar sem aprovacao explicita:

- `docker-compose.micro.yml`
- `gcs-credentials.json`
- Nginx.
- CI/CD.
- Secrets.
- Variaveis de ambiente.
- Volumes Docker.

Nunca alterar variaveis de ambiente sem analise de impacto, plano de rollback e registro no relatorio.

O build ocorre no CI/CD. A VM Oracle possui limite operacional severo de memoria e nao deve compilar aplicacao.

Regra P0 permanente:

- Docker Snap auto-refresh ja causou parada de containers criticos em 2026-07-24.
- Antes de certificar producao, confirmar `pub-postgres` ativo e healthy, `pub-redis` ativo, backend ativo e healthy, health externo 200, readiness externo 200, ausencia de restart loop e logs recentes verificados.
- Nenhum modulo recebe selo verde sem smoke de producao e confirmacao de containers criticos ativos.

# CHECKLIST PRÉ-DEPLOY

## CI

`push`/merge em `main` deve executar:

- lint;
- typecheck;
- build;
- testes;
- security;
- tenant isolation.

Os jobs de deploy backend devem ficar `SKIPPED` em `push` main.

## AUTORIZAÇÃO DE DEPLOY

Mecanismo atual oficial para backend/Oracle production:

```text
GitHub Actions
→ CI/CD Pipeline
→ Run workflow
→ ref main
→ deploy_strategy=blue-green
→ confirm_legacy vazio
```

`workflow_dispatch` sem input ou com default `ci-only` executa somente CI/checks. Legacy candidate exige `deploy_strategy=legacy-candidate` e `confirm_legacy=LEGACY`.

Não assumir que `push main` significa deploy. Não executar `gh workflow run ci.yml --ref main` sem inputs quando a intenção for deploy.

Antes do deploy, verificar:

- [ ] PR aprovado.
- [ ] CI verde.
- [ ] Deploy backend explicitamente autorizado.
- [ ] Build aprovado.
- [ ] Testes aprovados.
- [ ] `STATUS_PROJETO` atualizado.
- [ ] Roadmap atualizado.
- [ ] Microsprint registrada.
- [ ] Documentacao atualizada.
- [ ] Rollback definido.
- [ ] Riscos avaliados.
- [ ] `pub-postgres` ativo e healthy.
- [ ] `pub-redis` ativo.
- [ ] Backend ativo e healthy.
- [ ] Health externo 200.
- [ ] Readiness externo 200.
- [ ] Sem restart loop.
- [ ] Logs recentes verificados.

Se qualquer item aplicavel estiver pendente, nao iniciar deploy.

# BANCO DE DADOS

Confirmar antes do deploy:

- [ ] Migration necessaria.
- [ ] Migration revisada.
- [ ] Rollback possivel.
- [ ] Compatibilidade.
- [ ] Indices.
- [ ] Locks.
- [ ] Impacto em producao.
- [ ] Backup disponivel.

Nunca editar migration ja executada.

Regras do PubSystem:

- Preferir expand-and-contract para mudancas destrutivas.
- Adicionar estrutura nova e mais seguro que remover ou renomear.
- Nao aplicar `DROP`, `RENAME` ou `NOT NULL` amplo sem auditoria e aprovacao.
- Rollback de codigo nao desfaz banco; considerar compatibilidade entre versao antiga e schema novo.
- Restore de banco e operacao destrutiva e exige autorizacao explicita.

Fonte detalhada: `docs/deploy/MIGRATIONS_EXPAND_CONTRACT.md`.

# BLUE-GREEN

O deploy aprovado deve seguir `workflow_dispatch` blue-green/candidato conforme documentacao atual.

Antes do switch validar:

- [ ] Health.
- [ ] Readiness.
- [ ] Banco.
- [ ] Redis.
- [ ] BullMQ.
- [ ] SMTP.
- [ ] Frontend.
- [ ] Backend.

Somente realizar troca apos validacao.

Regras:

- Build da imagem ocorre no runner CI, nunca na VM.
- Container candidato deve subir isolado antes de receber trafego.
- Migrations devem executar no fluxo do candidato quando aplicavel.
- Health do candidato deve passar antes da promocao.
- Se health falhar, manter versao anterior ativa e acionar rollback.

Fonte detalhada: `docs/deploy/production-deploy.md` e `docs/deploy/BLUE_GREEN_DEPLOY.md`.

# HEALTH CHECK

Confirmar:

- [ ] Backend saudavel.
- [ ] Frontend saudavel.
- [ ] API responde.
- [ ] Banco responde.
- [ ] Redis responde.
- [ ] BullMQ responde.
- [ ] SMTP responde.
- [ ] WebSocket responde.

Endpoints esperados:

- `/health`
- `/health/live`
- `/health/ready` ou endpoint de readiness vigente.

Se health ou readiness falhar, o deploy nao esta concluido.

# SMOKE TEST

Backend:

- [ ] Login.
- [ ] Refresh.
- [ ] Auth.
- [ ] Tenant.
- [ ] FeatureGate.
- [ ] Planos.
- [ ] Permissoes.

Frontend:

- [ ] Login.
- [ ] Dashboard.
- [ ] Cardapio.
- [ ] Pedidos.
- [ ] Garcom.
- [ ] Caixa.
- [ ] Super Admin.
- [ ] Logout.

Smoke test deve validar fluxo real, nao apenas pagina carregando.

# MULTI-TENANT

Apos deploy validar:

- [ ] Tenant correto.
- [ ] Dados isolados.
- [ ] Sessoes.
- [ ] FeatureGate.
- [ ] Capabilities.
- [ ] Planos.
- [ ] Permissoes.
- [ ] APIs publicas.

Nunca considerar deploy concluido sem validar isolamento.

Pontos criticos:

- Usuario de um tenant nao pode ver dados de outro.
- Rotas publicas devem resolver tenant de forma documentada.
- WebSocket deve emitir apenas para rooms corretas.
- Cache deve ser tenant-scoped.
- Scheduler ou job nao pode processar tenants sem escopo seguro.

# OBSERVABILIDADE

Confirmar:

- [ ] Logs.
- [ ] Erros.
- [ ] Metricas.
- [ ] Filas.
- [ ] Redis.
- [ ] BullMQ.
- [ ] WebSocket.
- [ ] Alertas.
- [ ] Health.
- [ ] Readiness.

Durante e apos deploy, monitorar:

- Logs do backend.
- Erros 5xx.
- Falhas de auth/login.
- Erros de migration.
- Erros de conexao com banco.
- Filas travadas.
- Quedas de WebSocket.
- Incidentes no Super Admin quando aplicavel.

# SEGURANÇA

Validar:

- [ ] Autenticacao.
- [ ] Sessao.
- [ ] Refresh.
- [ ] JWT.
- [ ] Roles.
- [ ] FeatureGate.
- [ ] Auditoria.
- [ ] Tenant.
- [ ] Dados sensiveis.

Regras:

- Nunca validar apenas frontend.
- Backend e fonte da verdade.
- Segredos nao podem aparecer em logs, commits, docs ou mensagens de erro.
- Mudancas de auth, roles, planos, FeatureGate, LGPD, billing ou tenant exigem smoke especifico.

# ROLLBACK

Antes do deploy registrar:

| Campo | Valor |
|---|---|
| Rollback disponivel? | SIM / NAO |
| Procedimento | A preencher |
| Tempo estimado | A preencher |
| Riscos | A preencher |
| Validacoes apos rollback | A preencher |

Procedimentos aprovados:

- Rollback backend: `scripts/rollback-global.sh`, quando a cor anterior estiver disponivel.
- Rollback via CI: reverter commit e fazer push para `main`, quando necessario reconstruir.
- Rollback frontend: promover deploy anterior no Vercel.
- Rollback banco: somente restore autorizado, sabendo que apaga dados posteriores ao backup.

Proibido:

- `scripts/rollback.sh` legado.
- `git checkout` + build na VM.
- `docker compose up --build` na VM.
- Restore de banco sem autorizacao explicita.

# INCIDENTES

Procedimento padrao por incidente.

## Deploy com falha

- Sintomas: CI falha, candidato nao sobe, switch nao ocorre, health do candidato falha.
- Diagnostico inicial: verificar logs do GitHub Actions, health do candidato, logs do backend e status de migrations.
- Acoes imediatas: manter versao anterior ativa; nao fazer build manual na VM; reexecutar workflow apenas se a causa for transiente.
- Escalonamento: responsavel tecnico/SRE.
- Rollback: usar `rollback-global.sh` se houve troca; se nao houve switch, manter versao atual.

## Migration com falha

- Sintomas: boot aborta, erro `migration run`, schema divergente ou readiness falhando.
- Diagnostico inicial: verificar logs do candidato, migrations pendentes e compatibilidade expand-and-contract.
- Acoes imediatas: nao editar migration executada; nao reverter migration em producao sem aprovacao; manter versao anterior se possivel.
- Escalonamento: backend + DBA/SRE.
- Rollback: code-only se schema novo for compativel; restore de banco somente com autorizacao.

## Banco indisponível

- Sintomas: health/readiness falham, erros de conexao PostgreSQL, API 500 geral.
- Diagnostico inicial: verificar container postgres, volume `infra_postgres_data`, logs e conectividade.
- Acoes imediatas: nao remover volumes; nao executar prune com volumes; preservar PostgreSQL.
- Escalonamento: SRE/DBA imediato.
- Rollback: code-only se problema veio do deploy; restore apenas como ultimo recurso autorizado.

## Redis indisponível

- Sintomas: readiness parcial, cache falha, WebSocket adapter ou filas degradadas.
- Diagnostico inicial: verificar container Redis, logs, conectividade e variaveis relacionadas.
- Acoes imediatas: avaliar degradacao; reiniciar Redis somente com cautela operacional.
- Escalonamento: SRE/backend.
- Rollback: se nova versao depende indevidamente de Redis, rollback code-only.

## BullMQ parado

- Sintomas: filas nao processam, readiness indica BullMQ indisponivel, jobs atrasados.
- Diagnostico inicial: verificar Redis, workers, logs de filas e readiness.
- Acoes imediatas: pausar deploy como concluido; nao reprocessar jobs sem idempotencia.
- Escalonamento: backend/SRE.
- Rollback: se regressao de codigo, rollback code-only.

## SMTP indisponível

- Sintomas: emails nao enviados, readiness SMTP falha, onboarding/lifecycle degradado.
- Diagnostico inicial: verificar env SMTP, logs de envio e provedor.
- Acoes imediatas: confirmar se fluxo critico depende de email; avisar suporte.
- Escalonamento: SRE/comercial quando afetar cliente.
- Rollback: somente se indisponibilidade foi causada por deploy.

## Frontend indisponível

- Sintomas: app nao carrega, Vercel falha, rotas protegidas quebradas.
- Diagnostico inicial: verificar deploy Vercel, build, variaveis e console.
- Acoes imediatas: promover deploy anterior no Vercel se regressao confirmada.
- Escalonamento: frontend/SRE.
- Rollback: Vercel promote to production da versao anterior.

## Backend indisponível

- Sintomas: API fora, health falha, 5xx amplo.
- Diagnostico inicial: logs, containers blue/green, Nginx upstream, banco e readiness.
- Acoes imediatas: executar rollback para cor anterior se novo deploy causou falha.
- Escalonamento: backend/SRE P0.
- Rollback: `rollback-global.sh`.

## Containers criticos parados apos Docker Snap auto-refresh

- Sintomas: Cloudflare 502, Nginx ativo com `connect() failed (111: Connection refused)`, porta blue/green sem processo, `pub-postgres` ou backend `Exited (128)`.
- Diagnostico inicial: `snap changes`, `snap change <id>`, `journalctl -u docker`, `journalctl -u containerd`, `journalctl -k`, `docker inspect` dos containers e `docker events` no intervalo.
- Evidencia conhecida: em 2026-07-24, auto-refresh do snap `docker` parou servicos Docker, deixou shims remanescentes e `pub-postgres`/`pub-backend-blue` parados com `container with given ID already exists`.
- Acoes imediatas: nao executar prune, nao remover containers ativos, nao remover volume, nao recriar rede sem evidencia. Se causa estiver comprovada e containers existirem preservados, subir apenas `pub-postgres` e a cor ativa do backend.
- Escalonamento: SRE/infra P0.
- Rollback: nao resolve se Postgres/backend estiverem parados por runtime; primeiro restaurar containers criticos preservados ou executar plano de recuperacao aprovado.
- Prevencao pendente: controlar janela/hold de auto-refresh do Snap Docker ou migrar Docker Snap para instalacao apt oficial em janela controlada.

## Health falhando

- Sintomas: `/health` retorna erro ou timeout.
- Diagnostico inicial: logs do backend, container ativo, Nginx, porta e processo.
- Acoes imediatas: bloquear conclusao do deploy; manter ou retornar versao anterior.
- Escalonamento: SRE/backend.
- Rollback: conforme causa.

## Readiness falhando

- Sintomas: `/health/ready` ou readiness vigente falha para DB, Redis, BullMQ, RLS ou SMTP.
- Diagnostico inicial: identificar dependencia falha no payload/log.
- Acoes imediatas: nao considerar deploy concluido; avaliar rollback se dependencia critica falhou apos deploy.
- Escalonamento: responsavel do subsistema.
- Rollback: code-only se regressao; acao operacional se dependencia externa.

## WebSocket indisponível

- Sintomas: pedidos/turnos/notificacoes em tempo real param, `connect_error`, `transport close`.
- Diagnostico inicial: verificar Nginx upgrade headers, CORS, logs de socket e Redis adapter quando ativo.
- Acoes imediatas: validar que REST continua seguro; comunicar degradacao operacional.
- Escalonamento: backend/SRE.
- Rollback: se regressao de gateway/adapters, rollback code-only.

# PÓS-DEPLOY

Obrigatório após deploy backend autorizado:

- PostgreSQL healthy.
- Redis ativo.
- Backend healthy.
- Health externo.
- Readiness externo.
- Restart count.
- Logs recentes.
- Smoke funcional da jornada afetada.

# DEFINIÇÃO DE DEPLOY CONCLUÍDO

Um deploy somente podera ser considerado concluido quando:

- [ ] CI aprovado.
- [ ] Blue-Green concluido.
- [ ] `pub-postgres` ativo e healthy.
- [ ] `pub-redis` ativo.
- [ ] Backend ativo e healthy.
- [ ] Health OK.
- [ ] Readiness OK.
- [ ] Smoke Test aprovado.
- [ ] Smoke pelo dominio publico aprovado.
- [ ] Ausencia de restart loop confirmada.
- [ ] Logs recentes verificados.
- [ ] Observabilidade normal.
- [ ] Sem erros criticos.
- [ ] Rollback validado.
- [ ] Documentacao atualizada.
- [ ] `STATUS_PROJETO` atualizado.
- [ ] Microsprint registrada.

Se qualquer item aplicavel falhar, o deploy permanece aberto.

# CHECKLIST RÁPIDO

- [ ] CI verde.
- [ ] Build.
- [ ] Testes.
- [ ] Banco.
- [ ] Redis.
- [ ] Backend healthy.
- [ ] BullMQ.
- [ ] SMTP.
- [ ] Health.
- [ ] Readiness.
- [ ] Smoke Test.
- [ ] Smoke dominio real.
- [ ] Sem restart loop.
- [ ] Logs recentes.
- [ ] Tenant.
- [ ] FeatureGate.
- [ ] Planos.
- [ ] Auditoria.
- [ ] Rollback.
- [ ] `STATUS_PROJETO` atualizado.
- [ ] Roadmap atualizado.
- [ ] Microsprint registrada.

# LIÇÕES APRENDIDAS DO PUBSYSTEM

Regras especificas consolidadas:

- VM Oracle com apenas 1 GB RAM.
- Build ocorre apenas no CI/CD.
- Deploy Blue-Green/candidato e o fluxo oficial.
- `docker-compose.micro.yml` e fonte sensivel de producao.
- Preservar sempre o volume `infra_postgres_data`.
- Preservar `gcs-credentials.json` físico montado no container; não imprimir, mover ou regenerar durante auditorias.
- Para sessoes SSH longas explicitamente autorizadas, usar keepalive como `ServerAliveInterval=30`.
- Alias `postgres` e obrigatorio para conectividade do backend.
- Ordem correta de autenticacao deve ser preservada, com Bearer antes de cookie.
- `TenantContextService` e prioridade em fluxos tenant-scoped.
- Cache deve ser tenant-scoped.
- Schedulers exigem tenant, idempotencia, logs e locks quando aplicavel.
- Gateways exigem rooms e eventos tenant-safe.
- Observabilidade apos deploy e obrigatoria.
- Nunca validar apenas frontend.
- Rollback code-only nao corrige migration destrutiva.
- Backup/restore ainda exige validacao operacional continua antes de mudancas destrutivas.
- Docker instalado via Snap pode sofrer auto-refresh em producao; nao assumir que `restart: unless-stopped` recupera todos os containers apos falha de runtime/containerd.
- Certificacao de producao exige validar containers criticos ativos, health/readiness externos e logs recentes, mesmo quando a pipeline estiver verde.

# TEMPLATE DE RELATÓRIO DE DEPLOY

Usar ao finalizar qualquer deploy ou tentativa de deploy:

- Objetivo.
- Versao.
- Data.
- Ambiente.
- Responsavel.
- Alteracoes.
- Testes executados.
- Smoke Test.
- Problemas encontrados.
- Rollback necessario?
- Proximos passos.

Adicionar tambem:

- Health.
- Readiness.
- Observabilidade.
- Riscos.
- Impacto em tenants.
- Atualizacao do `STATUS_PROJETO`.
