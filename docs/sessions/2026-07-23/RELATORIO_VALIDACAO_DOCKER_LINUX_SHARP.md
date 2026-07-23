# Validacao Docker/Linux  sharp 0.35.0 com Next 16.2.11

## 1. Objetivo

Validar, em ambiente Docker/Linux com Node 22, se o override experimental de `sharp@0.35.0` usado por `next@16.2.11` funciona no ambiente equivalente ao gate Linux/CI.

## 2. Escopo

Fato confirmado:
- Validacao local, em Docker, sem acesso a VM de producao.
- Nenhum deploy, push, PR, merge ou commit foi executado.
- Nenhuma alteracao funcional foi feita em autenticacao, multi-sessao, tenant isolation, Docker Compose ou `.env`.

Fora do escopo:
- Corrigir testes Jest.
- Alterar `next.config.ts`.
- Tornar `sharp` dependencia direta.
- Usar `npm audit fix` ou `npm audit fix --force`.

## 3. Estado inicial

Fato confirmado:
- Branch: `fix/frontend-high-security-advisories`.
- `main...origin/main`: `0 0`.
- Alteracoes aprovadas ja presentes:
  - `next`: `16.2.6 -> 16.2.11`.
  - `eslint-config-next`: `16.2.2 -> 16.2.11`.
  - `overrides.sharp`: `0.35.0`.
- `frontend/yarn.lock` existe e nao aparece modificado no `git status`.

Alteracoes locais preexistentes preservadas:
- `.devin/workflows/protocolo.md`.
- `.gitignore`.
- arquivos e diretorios untracked de agentes, docs, `graphify-out/`, `ops/`, `install.ps1`, `skills-lock.json` e `frontend/e2e/example.spec.ts`.

## 4. Dockerfile utilizado

Fato confirmado:
- Nao havia Dockerfile adequado para esta auditoria: os Dockerfiles do frontend usam Node 20/Alpine.
- Foi criado artefato temporario de auditoria em `ops/audit/frontend-sharp/Dockerfile`.
- Base usada: `node:22-bookworm-slim`.
- O Dockerfile executa `npm ci` a partir de `frontend/package-lock.json`, copia `frontend/` e abre `bash`.
- Tambem foi criado `ops/audit/frontend-sharp/Dockerfile.dockerignore` para excluir `node_modules`, `.next`, `.git`, `.env*`, credenciais e saidas locais.

Risco:
- O artefato e apenas de auditoria. Nao deve ser promovido para producao sem revisao propria.

## 5. Sistema operacional

Fato confirmado dentro do container:
- Distribuicao: Debian GNU/Linux 12 `bookworm`.
- Kernel reportado: `Linux 6.6.87.2-microsoft-standard-WSL2`.

## 6. Node e npm

Fato confirmado dentro do container:
- Node: `v22.23.1`.
- npm: `10.9.8`.

## 7. Arquitetura

Fato confirmado:
- `uname -m`: `x86_64`.
- `process.platform`: `linux`.
- `process.arch`: `x64`.

## 8. Arvore de sharp

Fato confirmado no Docker/Linux:

```text
frontend@0.1.0 /app
`-- next@16.2.11
  `-- sharp@0.35.0 overridden
```

Fato confirmado:
- Nao apareceu `sharp@0.34.5`.
- Nao apareceu segunda versao de `sharp`.
- Nao apareceu `invalid`.
- Nao apareceu `ELSPROBLEMS`.

## 9. Pacotes opcionais Linux

Fato confirmado no Docker/Linux:

```text
@img/sharp-linux-x64@0.35.0
@img/sharp-libvips-linux-x64@1.3.0
```

Inferencia:
- Para a plataforma Linux x64/glibc usada no container, os binarios opcionais corretos foram instalados.

## 10. Carregamento nativo

Fato confirmado:

```json
{
  "platform": "linux",
  "arch": "x64",
  "sharp": "0.35.0",
  "vips": "8.18.3",
  "png": "1.6.58",
  "webp": "1.6.0"
}
```

Conclusao:
- O modulo nativo carregou em Linux x64.
- `libvips` ficou disponivel.

## 11. npm audit

Fato confirmado no Docker/Linux:
- `npm audit`: `found 0 vulnerabilities`.
- `npm audit --audit-level=high`: passou.
- JSON final:
  - `critical`: 0.
  - `high`: 0.
  - `moderate`: 0.
  - `low`: 0.
  - `total`: 0.

## 12. Smoke isolado de sharp

Fato confirmado:

```json
{
  "status": "sharp-linux-smoke-ok",
  "bytes": 130,
  "sharp": "0.35.0",
  "vips": "8.18.3",
  "platform": "linux",
  "arch": "x64"
}
```

Conclusao:
- Transformacao PNG em memoria passou sem arquivo permanente no repositorio.

## 13. Typecheck

Fato confirmado:
- Comando: `docker run --rm pubsystem-frontend-sharp-audit:local npm run typecheck`.
- Resultado: passou.
- Script real: `tsc --noEmit`.

## 14. Lint

Fato confirmado:
- Comando: `docker run --rm pubsystem-frontend-sharp-audit:local npm run lint`.
- Resultado: passou.
- Saida: `150 problems (0 errors, 150 warnings)`.

Inferencia:
- Os warnings seguem o mesmo padrao observado antes da validacao Docker e nao foram tratados como regressao desta alteracao.

## 15. Build

Fato confirmado:
- Comando: `docker run --rm -e NEXT_TELEMETRY_DISABLED=1 pubsystem-frontend-sharp-audit:local npm run build`.
- Resultado: passou.
- Next.js: `16.2.11`.
- Build: Turbopack.
- Paginas geradas: `78/78`.
- Middleware/proxy listado: `ƒ Proxy (Middleware)`.
- Warning observado: Sentry solicita `onRouterTransitionStart` em `instrumentation-client`.

Inferencia:
- O warning de Sentry nao bloqueou build e nao tem relacao direta com `sharp`.

## 16. Jest

Fato confirmado na branch:
- Comando: `docker run --rm pubsystem-frontend-sharp-audit:local npm test -- --runInBand`.
- Resultado: falhou.
- Resumo: `16 failed, 34 passed, 50 total`.
- Testes: `2 failed, 235 passed, 237 total`.

Classificacao das falhas:
- C: arquivos Playwright coletados pelo Jest, com `ReferenceError: TransformStream is not defined`.
- D: matcher customizado ausente em `Button.test.tsx`: `toHaveNoViolations is not a function`.
- E/B: restricao de `jest.mock`/Babel em `AuthGuard.test.tsx` (`pushMock`) e `SocketContext.test.tsx` (`createMockSocket`).
- A/H: `TenantDetailsModal.test.tsx` nao encontra texto esperado.

## 17. Comparacao Jest com main

Fato confirmado:
- Foi criado worktree temporario: `../pubsystem-baseline` em `main`.
- Foi criada imagem Docker de baseline: `pubsystem-frontend-sharp-baseline:main`.
- Baseline `main` executou `npm test -- --runInBand` em Docker/Linux.
- Resultado na `main`: `15 failed, 34 passed, 49 total`.
- Testes na `main`: `2 failed, 235 passed, 237 total`.
- O worktree temporario foi removido com `git worktree remove ../pubsystem-baseline`.

Inferencia:
- As falhas Jest principais sao preexistentes na `main`.
- A diferenca de 1 suite na branch vem do arquivo untracked local `frontend/e2e/example.spec.ts`, que nao pertence ao escopo aprovado e nao deve entrar no commit.

Decisao:
- Jest nao bloqueia o GO desta atualizacao por regressao de dependencias, desde que o commit nao inclua o arquivo untracked e que as falhas sejam registradas como divida/configuracao preexistente.

## 18. next/image local

Fato confirmado:
- Frontend subiu em Docker/Linux com `npm run build && npm run start -- -H 0.0.0.0 -p 3000`.
- Bitmap temporario criado dentro do container em `/app/public/sharp-audit-local.png`.
- Requisicao:

```text
/_next/image?url=%2Fsharp-audit-local.png&w=128&q=75
```

Resultado:
- HTTP `200 OK`.
- `Content-Type: image/png`.
- `Content-Length: 131`.
- `X-Nextjs-Cache: MISS`.
- Sem erro de `sharp` ou `libvips` nos logs filtrados.

## 19. next/image remoto

Tentativas descartadas como prova de `sharp`:
- `http://backend:3000/public/test.png` em rede Docker: HTTP 400/500 por politica do Next, com log `resolved to private ip ["172.22.0.2"]`.
- `http://localhost:3000/public/test.png`: HTTP 400 por politica do Next, com log `resolved to private ip ["::1","127.0.0.1"]`.

Fato confirmado:
- Essas falhas ocorreram antes do processamento nativo da imagem e nao indicam incompatibilidade de `sharp`.

Teste remoto valido:
- Origem publica ja permitida por `remotePatterns`:

```text
https://storage.googleapis.com/pub-system-media-storage/global/geral/1775402564284-images.jpeg
```

- A origem respondeu diretamente:
  - HTTP `200 OK`.
  - `Content-Type: image/jpeg`.

Resultado via `/_next/image`:
- HTTP `200 OK`.
- `Content-Type: image/jpeg`.
- `Content-Length: 2893`.
- `X-Nextjs-Cache: MISS`.
- Sem erro de `sharp`, `libvips`, `not allowed`, `timeout` ou HTTP 500 nos logs filtrados.

## 20. Logs do optimizer

Fato confirmado:
- No smoke local final e no smoke remoto GCS final, nao houve matches de:
  - `sharp`
  - `libvips`
  - `image optimizer`
  - `400`
  - `500`
  - `invalid url`
  - `not allowed`
  - `private ip`
  - `timeout`

Observacao:
- O warning de Sentry apareceu nos logs do processo, mas nao afetou o optimizer.

## 21. Autenticacao e multi-sessao

Fato confirmado por inspecao sem edicao:
- `frontend/src/context/AuthContext.tsx`:
  - `restoreSession` le `sessionStorage.getItem('access_token')`.
  - Sem token da aba, o codigo documenta que nao chama refresh automaticamente.
  - `login` persiste `sessionStorage.setItem('access_token', access_token)`.
- `frontend/src/services/api.ts`:
  - interceptor le `sessionStorage.getItem('access_token')`.
  - quando existe token, envia `Authorization: Bearer`.
  - se a aba tem token isolado expirado, nao usa refresh global automaticamente.
- `frontend/src/app/api/proxy/[...path]/route.ts`:
  - preserva `Authorization` existente.
  - so extrai `access_token` do cookie se nao houver Authorization.
- `backend/src/auth/strategies/jwt.strategy.ts`:
  - `extractJwtFromBearerOrCookie` tenta Bearer primeiro.
  - cookie `access_token` e fallback.

Conclusao:
- A validacao de dependencias nao alterou autenticacao nem multi-sessao.

## 22. Diferencas Windows x Linux

Fato confirmado:
- Windows local carregou `sharp@0.35.0` em `win32/x64` com `libvips 8.18.3`.
- Docker/Linux carregou `sharp@0.35.0` em `linux/x64` com `libvips 8.18.3`.
- Docker/Linux instalou `@img/sharp-linux-x64@0.35.0` e `@img/sharp-libvips-linux-x64@1.3.0`.

Inferencia:
- A compatibilidade Linux x64/glibc foi validada localmente.
- A CI Linux continua sendo gate posterior obrigatorio antes de merge.

## 23. Arquivos alterados

Fato confirmado no `git diff --name-only`:
- `.devin/workflows/protocolo.md` - alteracao local preexistente, fora do escopo.
- `.gitignore` - alteracao local preexistente, fora do escopo.
- `frontend/package.json` - alteracao aprovada de dependencias/override.
- `frontend/package-lock.json` - alteracao aprovada de lockfile.

Arquivos untracked relevantes:
- `docs/sessions/2026-07-23/` - inclui relatorios da etapa.
- `ops/` - inclui Dockerfile temporario de auditoria e outros arquivos locais preexistentes.
- `frontend/e2e/example.spec.ts` - untracked preexistente, fora do escopo.

Artefatos Docker:
- Containers temporarios foram removidos.
- Rede temporaria foi removida.
- Imagens temporarias ainda existem localmente:
  - `pubsystem-frontend-sharp-audit:local` (~2.08 GB no `docker image ls`).
  - `pubsystem-frontend-sharp-baseline:main` (~2.1 GB no `docker image ls`).

## 24. Riscos residuais

Risco:
- `sharp@0.35.0` esta fora do range optional formal declarado por `next@16.2.11` (`^0.34.5`) e entra por `overrides`.
- A validacao foi Docker/Linux local em WSL2, nao a CI oficial nem producao.
- Jest possui falhas preexistentes de configuracao/coleta; elas nao sao regressao desta atualizacao, mas continuam reduzindo a confianca geral da suite.
- O `next/image` remoto com origens privadas e bloqueado por politica de seguranca do Next 16.2.11; isso nao e falha de `sharp`, mas pode afetar testes locais que tentem usar `localhost`/rede Docker como origem remota.

Recomendacao:
- Commitar somente os arquivos aprovados apos autorizacao humana.
- Manter CI Linux como gate obrigatorio.
- Nao declarar deploy/producao validados nesta etapa.

## 25. Rollback

Rollback cirurgico:
- Remover `overrides.sharp` de `frontend/package.json`.
- Reverter `next` para `16.2.6` e `eslint-config-next` para `16.2.2`, se o rollback precisar voltar ao estado anterior completo.
- Restaurar `frontend/package-lock.json` a partir da main anterior ao bump.
- Executar `npm --prefix frontend ci` e os gates locais novamente.

Nao executar:
- `npm audit fix --force`.
- `docker system prune --volumes`.
- `docker compose down -v`.
- alteracoes em `.env` ou producao.

## 26. Decisao GO / NO-GO

Decisao recomendada: GO condicionado para commit.

Justificativa:
- `npm ci` Linux passou no build da imagem.
- `sharp@0.35.0` e unico na arvore.
- Nao houve `invalid` nem `ELSPROBLEMS`.
- Binarios Linux x64 foram instalados.
- Modulo nativo carregou em Node 22/Linux.
- `npm audit` ficou com 0 vulnerabilidades.
- Smoke isolado de `sharp` passou.
- Typecheck passou.
- Lint passou sem erros.
- Build Next/Turbopack passou.
- Jest falha tambem na `main`; nao ha regressao atribuida a esta atualizacao.
- `/_next/image` local respondeu 200.
- `/_next/image` remoto GCS respondeu 200.
- Autenticacao e multi-sessao foram preservadas por inspecao.

Condicoes antes de merge:
- CI Linux completa deve passar.
- Security Audit da CI deve permanecer sem vulnerabilidades.
- Nenhum arquivo fora de `frontend/package.json`, `frontend/package-lock.json` e relatorios aprovados deve entrar no commit.
