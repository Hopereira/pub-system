# CERT-INFRA-ARM64-001

Data: 2026-07-24

Objetivo: determinar se o PubSystem pode ser construido, testado e executado integralmente em `linux/arm64` sem alterar producao.

## Resultado

Status: **parcialmente certificado, pendente de nova execucao ARM64 real**.

O codigo e a infraestrutura foram preparados para validacao isolada em `linux/arm64`, mas esta maquina local nao conseguiu construir ou executar containers porque o Docker daemon nao esta ativo. A certificacao final deve ser fechada por uma execucao do workflow manual `ARM64 Certification` ou por um host ARM64/staging isolado.

## ARM64 Certification Run #5

Run: `30169613019` (2026-07-25), no commit `e6648eabfe1f08aaa727bacdb66abaccde4bad51`.

- Testes backend em `linux/arm64`: passaram.
- Testes frontend em `linux/arm64`: passaram.
- Imagens backend e frontend `linux/arm64`: construidas; a inspecao `arm64/linux` passou.
- `better-sqlite3`, `bcrypt` e `sharp`/libvips na imagem final do frontend: passaram.
- `docker compose config`: passou.
- PostgreSQL iniciou, mas o conjunto de dependencias nao ficou saudavel porque Redis encerrou durante o startup; migrations, backend, frontend, health, readiness e smoke nao foram alcancados.

### Evidencia e classificacao

Primeira mensagem real do Redis:

```text
WARNING Your kernel has a bug that could lead to data corruption during background save. Please upgrade to the latest stable kernel.
```

Log integral relevante do container:

```text
1:C 25 Jul 2026 19:43:12.152 # WARNING Memory overcommit must be enabled! Without it, a background save or replication may fail under low memory condition. Being disabled, it can also cause failures without low memory condition, see https://github.com/jemalloc/jemalloc/issues/1328. To fix this issue add 'vm.overcommit_memory = 1' to /etc/sysctl.conf and then reboot or run the command 'sysctl vm.overcommit_memory=1' for this to take effect.
1:C 25 Jul 2026 19:43:12.155 # WARNING You have Transparent Huge Pages (THP) support enabled in your kernel. This will create latency and memory usage issues with Redis. To fix this issue run the command 'echo madvise > /sys/kernel/mm/transparent_hugepage/enabled' as root, and add it to your /etc/rc.local in order to retain the setting after THP is disabled (set to 'madvise' or 'never').
1:C 25 Jul 2026 19:43:12.181 # WARNING Your kernel has a bug that could lead to data corruption during background save. Please upgrade to the latest stable kernel.
1:C 25 Jul 2026 19:43:12.182 # Redis will now exit to prevent data corruption. Note that it is possible to suppress this warning by setting the following config: ignore-warnings ARM64-COW-BUG
```

Redis terminou com `ExitCode=1`. O workflow removeu os containers no cleanup antes de registrar `docker inspect`; por isso `.State.OOMKilled`, o estado integral e o digest da imagem anterior nao estao disponiveis no Run #5. Isso e uma deficiencia de observabilidade do workflow anterior, nao evidencia de OOM. A causa raiz comprovada e o bloqueio de integridade `ARM64-COW-BUG` do Redis sob `linux/arm64` emulado por QEMU no runner x64; nao foi erro de command, healthcheck, Alpine, Bookworm, jemalloc ou falta de memoria.

Teste controlado local sob QEMU (Docker 29.5.3, host `linux/amd64`): `redis:7.4.9-alpine3.21` e `redis:7.4.9-bookworm` terminaram ambos com `ExitCode=1`, `OOMKilled=false` e a mesma mensagem `ARM64-COW-BUG`; nenhum retornou `PONG`. Logo, trocar Alpine por Bookworm nao corrige a causa.

### Correcao segura

O staging ARM64 passa a fixar `redis:7.4.9-alpine3.21`, cujo manifesto multi-arquitetura e `sha256:6ab0b6e7381779332f97b8ca76193e45b0756f38d4c0dcda72dbb3c32061ab99`; o manifesto `linux/arm64/v8` e `sha256:084f4bcb3fedf990ba43d26774f58ed4697a2c044156544ac4717934ad1d57c8`. A tag anterior era flutuante, `redis:7-alpine`; o Run #5 nao imprimiu seu digest efetivo.

O workflow usa agora `ubuntu-24.04-arm`, um runner ARM64 nativo, e executa preflight do Redis antes dos testes demorados. A mudanca remove a emulacao QEMU do runtime, preserva `platform: linux/arm64`, exige `PONG`, imprime arquitetura/digest e, em falha, imprime estado e logs antes de remover somente o container descartavel. Nao foi usado `ignore-warnings ARM64-COW-BUG`, `privileged`, `seccomp=unconfined` ou Redis como root.

A proxima execucao deve ser registrada como **Run #6** apos o merge: ela precisa comprovar `PONG`, `arm64/linux`, digest efetivamente puxado e o estado final de PostgreSQL.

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

## ARM64 Certification Run #4

O Run #4 avancou alem das falhas anteriores e parou apenas na validacao nativa de `sharp` dentro da imagem final do frontend `linux/arm64`.

- Os testes backend em `linux/arm64` passaram.
- Os testes frontend em `linux/arm64` passaram.
- As imagens backend e frontend `linux/arm64` foram construidas.
- A inspecao de arquitetura `arm64/linux` das imagens passou.
- `better-sqlite3` carregou corretamente na imagem backend.
- `bcrypt` carregou corretamente na imagem backend.
- `sharp` encontrou o addon `linuxmusl-arm64`, mas falhou ao carregar `libvips-cpp.so.8.18.3`.
- O lockfile contem `@img/sharp-libvips-linuxmusl-arm64`, portanto o runtime esperado ja faz parte da arvore de dependencias.
- A causa foi classificada como omissao de runtime assets do `sharp` no `standalone` gerado pelo output file tracing do Next.
- PostgreSQL, Redis, migracoes, runtime, health/readiness e smoke nao foram executados porque o job parou nessa validacao nativa.
- Nenhuma incompatibilidade da CPU ARM64 foi comprovada neste run.

A proxima execucao devera ser registrada como **Run #5**, apos o merge da correcao de empacotamento do `sharp/libvips` no frontend standalone.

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
| buildx configurado | OK no CI manual | Run #5 configurou QEMU/buildx; Run #6 usa buildx em runner ARM64 nativo para eliminar a emulacao do runtime Redis. |
| Imagem backend linux/arm64 construida no CI ou local isolado | OK | Run #5 construiu a imagem e a inspecao `arm64/linux` passou. |
| Imagem frontend linux/arm64 construida | OK | Run #5 construiu a imagem, a inspecao `arm64/linux` passou e `sharp`/libvips passou na imagem final. |
| Testes executados em ARM64 | OK | Run #5: testes backend e frontend passaram em `linux/arm64`; `better-sqlite3`, `bcrypt` e `sharp` tambem passaram. |
| Validacao nativa backend (`better-sqlite3`, `bcrypt`) | OK | Run #5 confirmou os dois addons na imagem backend `linux/arm64`. |
| Validacao nativa frontend (`sharp`) | OK | Run #5 confirmou `sharp`/libvips na imagem final frontend `linux/arm64`. |
| Redis ARM64 | Falhou no Run #5 / pendente de Run #6 | Redis encerrou com `ExitCode=1` pelo bloqueio `ARM64-COW-BUG` sob QEMU. A correcao segura e runtime em runner ARM64 nativo, com preflight e imagem `redis:7.4.9-alpine3.21` fixada. |
| PostgreSQL ARM64 | Iniciou no Run #5 | O container iniciou, mas o conjunto de dependencias nao ficou saudavel porque Redis encerrou; o estado final deve ser registrado no Run #6. |
| Migrations, runtime e smoke | Pendentes | Nao foram alcancados no Run #5; executar e registrar no Run #6. |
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

1. Executar novamente o workflow manual `ARM64 Certification` no branch padrao apos merge da correcao de output tracing do `sharp/libvips` no frontend standalone. Essa execucao deve ser registrada como Run #5.
2. Confirmar no Run #5 que os steps passam:
   - `Backend tests in linux/arm64`
   - `Frontend tests in linux/arm64`
   - `Build backend image linux/arm64`
   - `Build frontend image linux/arm64`
   - `Validate better-sqlite3 in backend image`
   - `Validate bcrypt in backend image`
   - `Validate sharp in frontend image`
   - `Validate staging compose`
3. Em host isolado com Docker ativo, executar:

```bash
docker compose -f docker-compose.staging.arm64.yml config
docker compose -f docker-compose.staging.arm64.yml up -d --build
curl -fsS http://localhost:3100/health
curl -fsS http://localhost:3101
```

4. Registrar neste documento o run ID do GitHub Actions, os resultados do Run #5 e, se alcancados, os digests das imagens geradas.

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
