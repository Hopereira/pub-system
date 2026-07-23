# Auditoria de Vulnerabilidades High do Frontend

Data: 2026-07-23
Escopo: auditoria read-only das vulnerabilidades `high` restantes no frontend apos PRs #421 e #420.

Legenda: **Fato confirmado** = evidência observada em comando/codigo/doc atual. **Inferencia** = conclusao derivada. **Risco** = impacto possivel. **Recomendacao** = acao proposta, ainda nao executada.

## 1. Contexto

**Fato confirmado:** esta etapa iniciou como auditoria. Nenhum `npm audit fix`, update de dependencia, commit, push, PR ou deploy foi executado.

**Fato confirmado:** PRs recentes no historico:
- `d6213c3b` Merge pull request #420 from `fix/manager-menu-dashboard-permissions`.
- `1f11e2ef` Merge pull request #421 from `fix/security-audit-critical-dependencies`.
- `04a68006` `fix(security): resolve frontend critical audit dependency`.

## 2. Estado da main

**Fato confirmado:**
- Branch atual: `main`.
- `git rev-list --left-right --count main...origin/main`: `0 0`.
- `git status`: `main` esta atualizada com `origin/main`.
- Worktree contem alteracoes locais preservadas e fora do escopo: `.gitignore` modificado e diversos untracked em `.agents/`, `.codex/`, `.impeccable/`, `.serena/`, `AGENTS.md`, `docs/`, `frontend/e2e/example.spec.ts`, `graphify-out/`, `install.ps1`, `ops/`, `skills-lock.json`.
- `git fetch origin` executado; trouxe somente branch remota nova `origin/dependabot/npm_and_yarn/frontend/npm_and_yarn-31f43588d4`.

**Decisao:** nenhuma alteracao local preexistente foi movida, apagada, restaurada ou incluida na auditoria.

## 3. Documentos consultados

| Documento | Data | Conclusao relevante | Ainda representa o codigo atual? |
|---|---:|---|---|
| `docs/operations/ci-cd-hard-gates.md` | 2026-05-24 | Security Audit bloqueia apenas `npm audit --audit-level=critical` para backend/frontend; frontend build e public smoke bloqueiam deploy. | Parcial. Pipeline atual confirma Node 22 e audit critical; documento nao cobre high. |
| `docs/operations/production-hardening-checklist.md` | 2026-05-24 | Build deve ocorrer no CI, nao na VM; `docker system prune` sem volumes; health via `https://api.pubsystem.com.br/health`. | Sim para regras operacionais gerais; nao fala das highs atuais. |
| `docs/architecture/frontend-stack.md` | 2026-05-15 | Registra Next 16.2.6, React 19.1, App Router, Turbopack no build, npm/package-lock. | Parcial. Versoes batem, mas diz que `typecheck` nao existe; `frontend/package.json` atual tem `typecheck`. |
| `docs/current/ARQUITETURA.md`, `docs/current/API.md`, `docs/current/SEGURANCA.md` | 2026-05 a 2026-07 | Confirmam arquitetura SaaS multi-tenant, frontend Next e backend como fonte de autorizacao. | Parcial; codigo/lockfile prevalecem. |
| `docs/operations/oracle-production-access.md` | 2026-07-17, untracked | Documento local de acesso operacional. | Nao usado para SSH; sem mutacao ou acesso a VM. |
| Relatorios `docs/sessions/2026-07-18/*manager*`, `*admin-gerente*`, `*recipient*` | 2026-07-18 | Padrao recente: auditoria antes de implementacao, sem deploy/commit ate GO. | Sim como padrao documental, nao como fonte de dependencias. |

## 4. Codigo e dependencias analisados

**Fato confirmado:**
- `frontend/package.json`: `next` `16.2.6`, `react` `19.1.0`, `react-dom` `19.1.0`, `@sentry/nextjs` `^10.58.0`, `@tailwindcss/postcss` `^4.3.3`, `tailwindcss` `^4`, `eslint-config-next` `16.2.2`.
- Scripts reais: `build = next build --turbopack`, `typecheck = tsc --noEmit`, `lint = eslint`, `test = jest`.
- Lockfiles presentes: `frontend/package-lock.json` e `frontend/yarn.lock`; gerenciador real documentado e usado no CI e comandos: npm/package-lock.
- `frontend/next.config.ts`: App Router, Sentry wrapper, `serverActions.bodySizeLimit = 6mb`, headers de seguranca, `images.remotePatterns` para `localhost`, `backend`, `storage.googleapis.com`.
- `frontend/src/proxy.ts`: proxy/middleware do Next 16 com matcher para `/`, `/t/:path*`, `/login`, `/dashboard/:path*`, `/super-admin`.
- `frontend/src/app/api/proxy/[...path]/route.ts`: BFF/proxy generico, `runtime = nodejs`, `dynamic = force-dynamic`, `fetchCache = force-no-store`, encaminha Bearer/cookie e bodies JSON/multipart.
- `frontend/src/services/api.ts`: browser usa `/api/proxy`; envia `Authorization: Bearer ${sessionStorage.getItem('access_token')}`.
- `frontend/src/context/AuthContext.tsx`: `restoreSession()` usa `sessionStorage['access_token']` e nao chama `/auth/refresh` automaticamente quando nao ha token de aba.
- `backend/src/auth/strategies/jwt.strategy.ts`: prioridade `Bearer > Cookie`.

## 5. Arvore de dependencias

**Fato confirmado por `npm ls` e `npm explain`:**

| Pacote | Versao instalada | Direta/transitiva | Producao/dev | Cadeia principal | Runtime/bundle |
|---|---:|---|---|---|---|
| `next` | 16.2.6 | direta | producao | root project; peer de `@sentry/nextjs` | Sim, framework runtime/build. |
| `sharp` | 0.34.5 optional | transitiva | producao optional | `next -> sharp` | Sim para Image Optimization quando disponivel. |
| `@babel/core` | 7.28.5 e 7.29.0 | transitiva | dev/tooling | Jest, `@babel/preset-typescript`, `eslint-plugin-react-hooks` | Build/test/lint; nao app runtime. |
| `brace-expansion` | 1.1.13, 2.0.3, 5.0.6 | transitiva | misto | ESLint/Jest/TypeScript-ESLint/Sentry bundler | Tooling/build; Sentry bundler entra no build. |
| `fast-uri` | 3.1.2 | transitiva | build/tooling | `@sentry/nextjs -> webpack -> schema-utils -> ajv -> fast-uri` | Build/webpack validation; nao rota app direta. |
| `js-yaml` | 3.14.2, 4.1.1 | transitiva | dev/tooling | Jest/Istanbul e ESLint | Test/lint/config; nao app runtime. |
| `eslint-plugin-react-hooks` | 7.0.1 | transitiva | dev | `eslint-config-next -> eslint-plugin-react-hooks` | Lint only. |
| `@tailwindcss/postcss`, `tailwindcss` | 4.3.3 | direta dev | dev/build CSS | root project | Build CSS; sem advisory high atual. |

## 6. Advisories encontrados

**Fato confirmado por `npm --prefix frontend audit --json`:** 6 vulnerabilidades totais: 1 low, 5 high, 0 critical.

| Advisory | Pacote | Severidade npm | Range vulneravel | Fix reportado |
|---|---|---:|---|---|
| GHSA-6gpp-xcg3-4w24 | `next` | high | `>=16.0.0 <16.2.11` | `next@16.2.11` |
| GHSA-m99w-x7hq-7vfj | `next` | high | `>=16.0.0 <16.2.11` | `next@16.2.11` |
| GHSA-89xv-2m56-2m9x | `next` | high | `>=16.0.0 <16.2.11` | `next@16.2.11` |
| GHSA-p9j2-gv94-2wf4 | `next` | high | `>=16.0.0 <16.2.11` | `next@16.2.11` |
| GHSA-f88m-g3jw-g9cj | `sharp` | high | `<0.35.0` | npm relaciona correcao a `next@16.2.11`; `sharp@0.35.0` e a menor versao propria fora do range. |
| GHSA-3jxr-9vmj-r5cp | `brace-expansion` | high | `<=1.1.15`, `2.0.0-2.1.1`, `3.0.0-5.0.6` | `npm audit fix` sem force, conforme report. |
| GHSA-v2hh-gcrm-f6hx / GHSA-4c8g-83qw-93j6 | `fast-uri` | high | `3.0.0-3.1.3` | `npm audit fix` sem force, conforme report. |
| GHSA-52cp-r559-cp3m / GHSA-h67p-54hq-rp68 | `js-yaml` | high/moderate | `<=3.14.2` ou `4.0.0-4.2.0` | `npm audit fix` sem force, conforme report. |
| GHSA-4x5r-pxfx-6jf8 | `@babel/core` | low | `<=7.29.0` | fora do escopo high; pode ser resolvido junto se lock mudar. |

## 7. Exploracao no contexto do Pub System

| Pacote/advisory | Codigo potencialmente atingido | Exploravel no projeto? | Justificativa | Severidade operacional |
|---|---|---|---|---|
| `next` middleware/proxy bypass | `frontend/src/proxy.ts`; App Router; `next build --turbopack`; single locale aparente. | Sim, parcialmente. | O projeto usa proxy Next para gates de UX em `/dashboard` e `/super-admin` e rewrite de subdominio tenant. A autorizacao real fica no backend, mas bypass pode expor pagina/UX e fluxos publicos de tenant. | P1. |
| `next` Server Actions DoS/SSRF/disclosure | `next.config.ts` tem `serverActions.bodySizeLimit`; busca literal nao encontrou `"use server"`. | Improvavel hoje. | Ha configuracao de Server Actions, mas nao foi encontrado uso real de Server Actions. Route handlers usam `NextRequest/NextResponse`, nao Server Actions. | P2. |
| `next` rewrites SSRF | `frontend/src/proxy.ts` usa `NextResponse.rewrite` para `/t/${subdomain}`; nao ha `rewrites()` em config. | Baixa a media. | Rewrite destino e interno e construido por host/subdominio; nao ha rewrite em config para hostname externo controlado. Ainda assim proxy do Next esta no caminho. | P2. |
| `next` cache confusion | Route handler BFF define `dynamic = force-dynamic` e `fetchCache = force-no-store`; `plans/public` usa `cache-control: no-store`. | Baixa. | BFF evita cache para rotas criticas. | P2. |
| `next` Image Optimization / `sharp` | Uso amplo de `next/image`; `remotePatterns` para GCS e backend; `sharp` optional instalado. | Sim, para imagens. | O projeto renderiza imagens remotas e usa otimizacao do Next; se SVG malicioso ou libvips afetado chegar a optimizer, ha risco de DoS/processamento. | P1/P2: P1 para `next`; P2 para `sharp` se somente via imagens confiaveis/GCS. |
| `brace-expansion` | ESLint/Jest/Sentry bundler/glob/minimatch. | Nao em producao app runtime. | Exige entrada de padroes glob/brace em tooling/build. | P2. |
| `fast-uri` | Ajv/schema-utils via webpack/Sentry. | Nao em producao app runtime. | Valida schemas/configs durante build/tooling, sem URL de usuario final identificada. | P2. |
| `js-yaml` | ESLint config e Istanbul/Jest config. | Nao em producao app runtime. | YAML malicioso precisaria entrar em configs locais/CI. | P2. |

## 8. Classificacao P0/P1/P2/P3

| Pacote | Versao atual | Versao corrigida minima | Direta/transitiva | Producao/dev | Explorabilidade | Impacto | Atualizacao minima | Risco da atualizacao | Classificacao | Decisao |
|---|---:|---:|---|---|---|---|---|---|---|---|
| `next` | 16.2.6 | 16.2.11 | direta | producao | Real para proxy/middleware/App Router/image | Bypass/DoS/SSRF mitigados pela app, mas em superficie publica | `next@16.2.11`; alinhar `eslint-config-next@16.2.11` | Baixo/medio: patch/minor fix dentro major; validar build, proxy, imagens, auth | P1 | Corrigir. |
| `sharp` | 0.34.5 | 0.35.0 | transitiva optional | producao optional | Possivel via image optimization | DoS/libvips em processamento de imagem | Primeiro tentar via `next@16.2.11`; se persistir, avaliar `sharp@0.35.0`/override com justificativa | Medio: optional deps nativas/libvips | P2 | Corrigir se continuar no audit apos Next; nao forcar antes. |
| `brace-expansion` | 1.1.13/2.0.3/5.0.6 | 1.1.16/2.1.2/5.0.7 | transitiva | build/dev | Improvavel em producao | DoS em tooling/CI | `npm audit fix --package-lock-only` sem force ou bump ancestral minimo | Baixo/medio por lockfile amplo | P2 | Corrigir apos diff auditavel. |
| `fast-uri` | 3.1.2 | >3.1.3 | transitiva | build/tooling | Improvavel em producao | Confusao de host em validador URI | `npm audit fix --package-lock-only` sem force ou bump ancestral minimo | Baixo | P2 | Corrigir apos diff auditavel. |
| `js-yaml` | 3.14.2/4.1.1 | 3.15.0/4.3.0 | transitiva | dev/tooling | Improvavel em producao | DoS em YAML de config | `npm audit fix --package-lock-only` sem force ou bump ancestral minimo | Baixo/medio | P2 | Corrigir apos diff auditavel. |
| `@babel/core` | 7.28.5/7.29.0 | >7.29.0 | transitiva | dev/tooling | Fora do escopo high | Low arbitrary file read em sourcemap | Pode ser resolvido junto por audit fix sem force | Baixo | Fora high | Nao dirigir plano por ele. |

P0: nenhum.
P1: `next`.
P2: `sharp`, `brace-expansion`, `fast-uri`, `js-yaml`.
P3: nenhum high identificado.

## 9. Compatibilidade de versoes

**Fato confirmado por documentacao oficial Next via Context7:** Next 16 requer Node.js >=20.9.0, React 18.2 ou 19, TypeScript >=5.1.

**Fato confirmado por `npm view next@16.2.11`:**
- `engines.node`: `>=20.9.0`.
- Peer `react`/`react-dom`: `^18.2.0 || ... || ^19.0.0`.
- Optional `sharp`: `^0.34.5`.

**Fato confirmado por `npm view sharp@0.35.0`:**
- `engines.node`: `>=20.9.0`.
- Optional platform packages `@img/sharp-*` e `@img/sharp-libvips-*` em `0.35.0`/`1.3.0`.

**Fato confirmado por workflow atual:** `.github/workflows/ci.yml` define `NODE_VERSION: 22`.

**Inferencia:** Node 22 e React 19.1.0 sao compativeis com `next@16.2.11` e `sharp@0.35.0`.

## 10. Impacto em Next.js, React e sharp

**Next.js:** atualizacao minima recomendada e `16.2.6 -> 16.2.11`, mesma major, sem alterar App Router por codigo.

**React:** nao ha necessidade factual de alterar React para resolver os highs do npm audit. React 19.1.0 satisfaz peer de Next 16.2.11.

**sharp:** `sharp@0.34.5` esta instalado como optional de Next. O audit report associa a remediacao de `sharp` a `next@16.2.11`, mas `npm view next@16.2.11` ainda declara optional `sharp: ^0.34.5`. **Risco:** o high de `sharp` pode persistir apos o bump de Next. **Recomendacao:** implementar em duas subetapas com auditoria apos cada lockfile, parando se `sharp` exigir decisao extra.

## 11. Impacto em middleware, BFF e Server Actions

**Fato confirmado:**
- `frontend/src/proxy.ts` protege UX de `/dashboard` e `/super-admin`, faz rewrite interno de subdominio para `/t/[slug]`.
- BFF `/api/proxy/[...path]` usa route handlers, `NextRequest`, `NextResponse`, `runtime = nodejs`, `force-dynamic`, `force-no-store`.
- `restoreSession()` nao chama refresh automatico sem token de aba.
- `api.ts` envia Bearer do `sessionStorage`.
- Backend prioriza Bearer antes de cookie.

**Risco:** regressao em Next pode afetar matcher/proxy/rewrite, route handlers, upload multipart e image optimization. Deve ser validado por build, unit tests existentes e Playwright nos fluxos autenticados/publicos.

## 12. Impacto em build, Docker, Vercel e blue-green

**Fato confirmado:**
- Frontend CI roda `npm ci` e `npm run build`; nao roda lint/typecheck no job frontend atual.
- Security Audit CI atual bloqueia apenas critical, nao high.
- Deploy blue-green backend roda automaticamente em push `main`; frontend esta em Vercel conforme docs.
- Workflow usa Node 22.

**Producao read-only:**
- `https://pubsystem.com.br` respondeu `307` para `https://www.pubsystem.com.br/` via Vercel.
- `https://api.pubsystem.com.br/health` respondeu `{"status":"ok","info":{"database":{"status":"up"}}...}`.
- `https://api.pubsystem.com.br/ready` respondeu `404 Cannot GET /ready`.

**Limitacao:** cor blue-green atual e commit produtivo nao foram confirmados por falta de acesso read-only a VM/GitHub Actions nesta sessao. Nenhuma afirmacao de cor/commit produtivo foi feita.

## 13. Riscos de regressao

- Proxy/middleware: matcher, redirects e rewrites em `/dashboard`, `/super-admin`, `/t/[slug]`.
- BFF: encaminhamento de `Authorization`, cookie fallback, multipart upload e timeout de backup.
- Image Optimization: imagens remotas do GCS/backend, `next/image`, SVG/DoS.
- Build Turbopack: Sentry wrapper e source maps.
- Lockfile: `npm audit fix` sem force pode alterar muitos transitivos; diff deve ser auditado antes de commit.
- `sharp`: possivel necessidade de decisao separada se `next@16.2.11` nao remover advisory.

## 14. Proposta cirurgica

**Recomendacao GO condicionada:**

1. Criar branch `fix/frontend-high-security-advisories`.
2. Atualizar somente `frontend/package.json` e `frontend/package-lock.json`, sem codigo funcional.
3. Bump direto minimo:
   - `next`: `16.2.6 -> 16.2.11`.
   - `eslint-config-next`: `16.2.2 -> 16.2.11` para manter plugin/config alinhados ao Next patch.
4. Rodar audit high.
5. Se restarem apenas transitivos de tooling (`brace-expansion`, `fast-uri`, `js-yaml`, low `@babel/core`), aplicar remediacao lockfile sem force e auditar diff:
   - preferencia: `npm --prefix frontend audit fix --package-lock-only` **sem** `--force`;
   - se o diff for amplo/inaceitavel, substituir por bumps ancestrais minimos ou overrides package-specific documentados.
6. Se `sharp` high persistir, parar e reportar. Opcao provavel: avaliar `sharp@0.35.0` ou override especifico, pois `next@16.2.11` ainda declara `sharp ^0.34.5`.

**Arquivos previstos:** `frontend/package.json`, `frontend/package-lock.json`, relatorio de conclusao posterior. Nenhuma alteracao funcional prevista.

## 15. Testes necessarios

Obrigatorios apos implementacao aprovada:
- `npm --prefix frontend audit --audit-level=high`
- `npm --prefix frontend run typecheck`
- `npm --prefix frontend run lint`
- `npm --prefix frontend run build`
- `npm --prefix frontend test`
- `npm --prefix backend run typecheck`
- `npm --prefix backend run build`

Playwright Chromium:
- login
- restoreSession sem refresh automatico
- dashboard ADMIN
- dashboard GERENTE
- menus desktop/mobile
- BFF/proxy
- rotas publicas
- imagens
- middleware/proxy
- logout
- multi-sessao em abas

Confirmacoes obrigatorias:
- `sessionStorage['access_token']` continua usado.
- `api.ts` continua enviando `Authorization: Bearer`.
- `restoreSession()` nao chama `/auth/refresh` automaticamente.
- backend continua priorizando Bearer antes do cookie.

## 16. Rollback

**Rollback local:** reverter apenas `frontend/package.json` e `frontend/package-lock.json` para a versao anterior, rodar `npm ci`, `npm audit --audit-level=high`, `typecheck`, `lint`, `build`, `test`.

**Rollback produtivo:** se deploy futuro falhar, usar rollback code-only existente do pipeline blue-green; banco nao deve ser tocado.

## 17. Decisao GO / NO-GO

**Decisao recomendada:** GO condicionado.

**Condicoes:**
- Aprovacao humana explicita antes de implementar.
- Nao usar `npm audit fix --force`.
- Parar se `sharp` exigir override ou dependencia direta nao prevista.
- Nao alterar React.
- Nao alterar autenticacao, multi-sessao, tenant isolation, `.env`, Docker Compose ou deploy.

## 18. Itens fora de escopo

- Atualizar React.
- Atualizar Next para outra major.
- Resolver vulnerabilidades low se exigirem mudanca funcional.
- Mudar CI para bloquear high.
- Deploy, PR, push, commit.
- Acesso SSH/VM, build na VM, `npm install` na VM, reinicio de containers.
- Alterar auth, tenant isolation, multi-sessao ou hard gates.

## Fontes externas oficiais

- npm Docs: `npm audit` envia a arvore ao registry, `audit-level` muda apenas o threshold de falha, e `audit fix --force` permite updates fora do range semver declarado: https://docs.npmjs.com/cli/v8/commands/npm-audit/
- npm Docs: severidade high deve ser tratada rapidamente, mas severidade e baseada no caso de uso comum do pacote: https://docs.npmjs.com/about-audit-reports/
- Next.js docs via Context7: Next 16 requer Node >=20.9, React 18.2/19 e TS >=5.1.
- sharp docs via Context7: sharp requer runtime Node-API v9, como Node >=20.9, e depende de optional dependencies/prebuilt binaries por plataforma.
