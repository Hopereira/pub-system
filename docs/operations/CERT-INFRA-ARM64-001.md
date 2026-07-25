# CERT-INFRA-ARM64-001

Data: 2026-07-24

Objetivo: determinar se o PubSystem pode ser construido, testado e executado integralmente em `linux/arm64` sem alterar producao.

## Resultado

Status: **parcialmente certificado, pendente de nova execucao ARM64 real**.

O codigo e a infraestrutura foram preparados para validacao isolada em `linux/arm64`, mas esta maquina local nao conseguiu construir ou executar containers porque o Docker daemon nao esta ativo. A certificacao final deve ser fechada por uma execucao do workflow manual `ARM64 Certification` ou por um host ARM64/staging isolado.

## ARM64 Certification Run #2

O Run #2 falhou exclusivamente durante a suite frontend, antes dos passos de build, inspecao de arquitetura, dependencias nativas, runtime, migracoes e smoke ARM64.

- Os testes backend em `linux/arm64` passaram.
- O isolamento entre Jest e Playwright foi validado: o Jest nao coletou `frontend/e2e/`.
- O matcher `toHaveNoViolations` do `jest-axe` foi validado.
- Os segredos efemeros do Compose nao falharam.
- Tres testes frontend bloquearam o job: duas factories de `jest.mock()` referenciavam variaveis externas sem o prefixo aceito pelo hoisting, e uma assertiva textual do modal de tenant ainda esperava uma mensagem removida da UI.
- Nenhuma incompatibilidade ARM64 foi comprovada neste run.

A proxima execucao devera ser registrada como **Run #3**, apos o merge da correcao da suite frontend.

O workflow executa `npm test -- --runInBand --passWithNoTests`, sem escopo explicito em `src`. Portanto, no runner Linux do CI a exclusao de `frontend/e2e/` depende do `testPathIgnorePatterns` atual do Jest; o workflow nao deve ser descrito como se usasse `src` enquanto esse comando nao for alterado em uma mudanca separada.

## ARM64 Certification Run #3

O Run #3 falhou novamente na suite frontend, mas desta vez por timeout de 5 segundos em um unico teste integrado pesado de `TenantDetailsModal`, sem divergencia funcional de assertivas.

- Os testes backend em `linux/arm64` passaram com `114` suites e `2.492` testes aprovados.
- O `typecheck` frontend passou.
- `AuthGuard.test.tsx` passou.
- `SocketContext.test.tsx` passou.
- O isolamento entre Jest e Playwright permaneceu valido: o Jest nao coletou `frontend/e2e/`.
- A suite frontend terminou com `37` suites aprovadas de `38` e `244` testes aprovados de `245`.
- A unica falha foi `frontend/src/components/super-admin/TenantDetailsModal.test.tsx`, no teste que exercia `TenantDetailsModal` como integracao completa da aba `Destinatarios` com `RecipientManagementSection`.
- Nao houve falha funcional nem assertiva divergente; o problema foi classificado como granularidade e custo do teste sob QEMU em `linux/arm64`.
- Nenhuma incompatibilidade ARM64 foi comprovada neste run.
- Build, runtime, migracoes, health/readiness e smoke ARM64 ainda nao foram alcancados.

A proxima execucao devera ser registrada como **Run #4**, apos o merge da separacao entre o teste do modal e o teste funcional do `RecipientManagementSection`.

## Execucoes GitHub Actions

### Run #1

Status: falhou.

Falhas registradas:

- Jest coletou specs do Playwright em `frontend/e2e/`, executando arquivos E2E no ambiente `jsdom` e falhando com `ReferenceError: TransformStream is not defined`.
- O matcher `toHaveNoViolations` do `jest-axe` nao estava registrado em `frontend/jest.setup.js`.
- Os passos finais `Collect logs` e `Cleanup` executavam `docker compose` sem `STAGING_POSTGRES_PASSWORD` e `STAGING_JWT_SECRET`.

Conclusao: as falhas do Run #1 foram de isolamento de testes e variaveis do workflow. Nao houve evidencia conclusiva de incompatibilidade com `linux/arm64`.

Status apos Run #1: certificacao permanece pendente. A proxima execucao esperada e o Run #2 apos merge das correcoes do workflow/Jest.

## Evidencias

- `docker buildx ls` local: buildx instalado, mas builders `default` e `desktop-linux` falham por ausencia do Docker daemon (`npipe://.../docker_engine` e `npipe://.../dockerDesktopLinuxEngine` inexistentes).
- Manifests consultados no registry confirmaram `linux/arm64` para:
  - `node:20-alpine`
  - `postgres:15-alpine`
  - `postgres:17-alpine`
  - `redis:7-alpine`
  - `dpage/pgadmin4`
  - `containrrr/watchtower`
- Compose de staging ARM64 criado em `docker-compose.staging.arm64.yml`.
- Workflow manual de certificacao criado em `.github/workflows/arm64-certification.yml`. Ele faz build carregado das duas imagens, inspecao `arm64/linux`, validacao de `better-sqlite3`, `bcrypt` e `sharp`, sobe PostgreSQL/Redis efemeros, executa migracoes, valida health/readiness, frontend e smoke interno, coleta logs e sempre executa `down -v`.

## Checklist

| Criterio | Status | Evidencia / acao |
| --- | --- | --- |
| Dockerfiles auditados | OK | `backend/Dockerfile`, `backend/Dockerfile.prod`, `backend/Dockerfile.micro`, `frontend/Dockerfile`, `frontend/Dockerfile.prod` auditados. |
| Imagens-base com manifest ARM64 | OK | Manifests publicados para todas as imagens-base usadas nos Dockerfiles e Compose atuais. |
| Dependencias nativas auditadas | OK com ressalvas | Backend: `bcrypt` e `better-sqlite3` exigem fallback de compilacao; Dockerfiles de backend agora instalam `python3 make g++` nos stages de build. Frontend: `sharp`, `@next/swc` e `lightningcss` possuem pacotes `linux/arm64`/`linuxmusl-arm64` no lockfile. |
| buildx configurado | Pendente local / OK no CI manual | Local falhou por Docker daemon indisponivel. Workflow usa `docker/setup-qemu-action` e `docker/setup-buildx-action`. |
| Imagem backend linux/arm64 construida no CI ou local isolado | Pendente | Workflow manual faz build carregado `linux/arm64` de `backend/Dockerfile.micro` e inspeciona `arm64/linux`; ainda precisa ser executado. |
| Imagem frontend linux/arm64 construida | Pendente | Workflow manual faz build carregado `linux/arm64` de `frontend/Dockerfile.prod`, inspeciona `arm64/linux` e inicia o standalone; ainda precisa ser executado. |
| Testes executados em ARM64 | Parcial | Run #2: backend passou em `linux/arm64`; typecheck frontend, isolamento Jest/Playwright, `jest-axe` e segredos efemeros foram validados, mas tres testes frontend interromperam o job. Run #3: backend passou com `114` suites e `2.492` testes; `typecheck`, `AuthGuard` e `SocketContext` passaram, o Jest permaneceu isolado de `frontend/e2e/`, mas um timeout de 5s em `TenantDetailsModal.test.tsx` interrompeu a suite frontend antes das etapas posteriores. |
| Compose de staging definido | OK | `docker-compose.staging.arm64.yml` define Postgres, Redis, backend e frontend em `linux/arm64`, portas 3100/3101 e volumes isolados. |
| schedulers e WebSockets avaliados | OK com ressalvas | Schedulers rodam no processo Nest via `ScheduleModule.forRoot()`. Em mais de uma replica, cron jobs duplicam sem lock distribuido. WebSockets usam Socket.IO e Redis adapter esta presente; staging deve validar sticky/session affinity ou adapter Redis antes de escalar replicas. |
| rollback documentado | OK | Rollback operacional existente: `scripts/rollback-global.sh`, `scripts/rollback.sh`, docs de blue-green/rollback. Para ARM64, rollback deve ser code-only e preservar imagens `pub-backend:previous/current/latest`. |

## Schedulers

Jobs identificados:

- `TrialLifecycleJob.runTrialLifecycleOrchestrator`: horario.
- `SupportSlaCheckJob.checkSla`: a cada 15 minutos.
- `BackupCheckJob.checkBackups`: diario as 8h.
- `BackupCheckJob.runScheduledRestoreTest`: semanal.
- `RefreshTokenCleanupService`: diario as 3h e horario.
- `AlertService.evaluateRules`: a cada 5 minutos.
- `RateLimitMonitorService`: horario e diario.
- `AuditCleanupService`: diario e mensal.
- `QuaseProntoScheduler`: a cada 15 segundos.
- `MedalhaScheduler`: a cada 5 minutos e diario.

Risco ARM64: baixo. Risco operacional: medio se staging/producao subir mais de uma replica backend sem lock distribuido para cron.

## WebSockets

Gateways identificados:

- `FuncionariosGateway`
- `PedidosGateway`
- `TurnoGateway`

Risco ARM64: baixo. Risco operacional: medio em multi-replica se o balanceador nao mantiver afinidade ou se o Redis adapter nao for efetivamente inicializado no bootstrap.

## Como fechar a certificacao

1. Executar novamente o workflow manual `ARM64 Certification` no branch padrao apos merge da separacao entre `TenantDetailsModal.test.tsx` e `RecipientManagementSection.test.tsx`. Essa execucao deve ser registrada como Run #4.
2. Confirmar no Run #4 que os steps passam:
   - `Backend tests in linux/arm64`
   - `Frontend tests in linux/arm64`
   - `Build backend image linux/arm64`
   - `Build frontend image linux/arm64`
   - `Validate staging compose`
3. Em host isolado com Docker ativo, executar:

```bash
docker compose -f docker-compose.staging.arm64.yml config
docker compose -f docker-compose.staging.arm64.yml up -d --build
curl -fsS http://localhost:3100/health
curl -fsS http://localhost:3101
```

4. Registrar neste documento o run ID do GitHub Actions, os resultados do Run #4 e, se alcancados, os digests das imagens geradas.

## Rollback

Este trabalho nao exige deploy em producao.

Se a validacao ARM64 de staging falhar:

1. Parar apenas o staging isolado:

```bash
docker compose -f docker-compose.staging.arm64.yml down
```

2. Nao remover volumes de producao. Para apagar somente dados de staging, usar explicitamente:

```bash
docker compose -f docker-compose.staging.arm64.yml down -v
```

3. Em blue-green de backend, rollback code-only:

```bash
bash scripts/rollback-global.sh --force
```

4. Banco nao deve ser restaurado automaticamente; seguir runbook de banco apenas se houver migracao destrutiva, o que nao faz parte desta certificacao.
