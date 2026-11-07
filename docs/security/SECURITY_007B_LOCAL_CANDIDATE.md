# PubSystem Security 007B — Candidata local

Data: 2026-11-07
Estado: **IMPLEMENTADO NÃO COMPROVADO**; release permanece **NO_GO**.

## Objetivo e baselines

Validar localmente as atualizações de dependências da 007A, corrigir erros do lint e adicionar cobertura sintética de logout BFF/Auth, sem publicar alterações.

- `BASELINE_DOCUMENTAL`: STATUS_PROJETO e documentos de segurança/checklists consultados como governança, não como prova de execução. A documentação declara segurança como estável em termos gerais; o relatório 007A mostra riscos de dependências ainda parciais. Essa candidata não altera o estado da produção.
- `BASELINE_LOCAL`: checkout compartilhado em `fix/frontend-high-security-advisories`, HEAD `fb45d042a79e9a0e6e7566c423a299722e0d2786`, sujo antes da tarefa; preservado integralmente.
- `BASELINE_ORIGIN_MAIN`: `df12597499cde0a3adec521b2c403fc6544d25f4`, conforme observado no checkout compartilhado. Não coincide com o SHA autorizado para esta candidata.
- `BASELINE_AUTORIZADO`: `926e83bc07f70c5d4ea10ef999d808cb1dcd9773`. O clone novo `C:\tmp\pubsystem-security-007b-implementation` foi iniciado exatamente nesse SHA, branch local `security/007b-local-candidate`.
- O clone 007A e os clones/worktrees históricos permanecem sem alterações desta tarefa.

Documentos consultados: `docs/current/STATUS_PROJETO.md`, `.agents/README.md`, `.agents/core/Agents.md`, `.agents/core/AGENTE_IDE_ROADMAP.md`, `.agents/core/PROTOCOLO_FERRAMENTAS.md`, `.agents/core/CHECKLIST_FRONTEND.md`, `.agents/core/CHECKLIST_PR.md`, `docs/architecture/SAFE_CHANGE_GUIDE.md`, `docs/current/TROUBLESHOOTING.md`, `docs/current/SEGURANCA.md` e `docs/current/ARQUITETURA.md`.

## Ambiente e dependências

- Node 22.22.2 foi instalado no diretório de versões per-user do NVM. Não foi executado `nvm use`; o link ativo permaneceu em `C:\Users\perei\AppData\Local\nvm\v20.17.0`, `nvm current` continuou em `v20.17.0`, e nenhuma versão anterior foi removida.
- Procedência/integridade: SHA-256 de `win-x64/node.exe` = `ae1a50511be58e987483fdbc12125407443926d2d394669ade2352776e920dd3`, igual ao arquivo oficial `https://nodejs.org/dist/v22.22.2/SHASUMS256.txt`.
- No contexto isolado: `node --version` = `v22.22.2`; `npm --version` = `10.9.7`.
- Instalação executada em `frontend` com `npm ci --ignore-scripts --no-audit --no-fund --cache C:\tmp\pubsystem-security-007b-implementation\.npm-cache`; resultado exit 0, 1.043 pacotes. Scripts de lifecycle foram desativados.
- `package-lock.json` versão 3: 1.165 entradas e zero divergências entre dependências diretas do `package.json` e `packages[""]` do lock. `npm ci` validou a instalação reproduzível.
- O npm é o lockfile canônico do CI. `frontend/yarn.lock` foi mantido idêntico ao baseline; não será incluído no commit.
- O diff npm lock continua amplo: 8.786 inserções e 6.417 remoções. A revisão minimizou o escopo mantendo apenas o lock usado pelo CI e removendo churn Yarn; não foi feita reconstrução manual do lock.

## Alterações

- `frontend/package.json` e `frontend/package-lock.json`: pins e overrides já desenvolvidos na 007A (Next/eslint-config-next 16.4.5, Sentry 10.78.0, Sharp 0.35.5 e dependências transitivas protegidas).
- 30 arquivos TS/TSX ajustados para as regras do React Compiler/ESLint: callbacks movidos ou estabilizados com `useCallback` e dependências de efeitos atualizadas. Nenhuma regra foi desativada.
- `frontend/src/app/api/auth/logout/route.test.ts`: cobre encaminhamento de cookie/Bearer, status, reescrita e limpeza de cookies e falha sintética do upstream.
- Nenhum código de backend, migration, segredo, CI remoto, infraestrutura ou configuração de produção foi alterado.

## Validações

| Verificação | Resultado |
|---|---|
| `npm ci --ignore-scripts --no-audit --no-fund` | PASS — 1.043 pacotes |
| Auditoria `npm audit --audit-level=critical` | PASS no threshold — 29 achados: 3 baixos, 26 moderados, 0 altos/críticos |
| Auditoria `npm audit --omit=dev --audit-level=critical` | PASS no threshold — 5 moderados, 0 altos/críticos em produção |
| ESLint completo (JSON) | 0 erros, 150 avisos |
| `npm run lint -- --quiet` | PASS, exit 0 (sem erros) |
| `npm run typecheck` | PASS, exit 0 |
| `npm run build` | PASS, 79 páginas geradas |
| `npm test -- --runInBand` | PASS — 70 suítes, 428 testes |
| `git diff --check` | PASS após remover whitespace apenas das linhas novas apontadas |

## Vulnerabilidades residuais e riscos

1. Permanecem cinco findings moderados de produção pela cadeia `@sentry/nextjs` → `@sentry/bundler-plugins` → `glob`/`minimatch`, incluindo GHSA-3g3m-2fjr-6pw4 e GHSA-g3hv-75wg-m249. `npm audit` sugere correção via `@sentry/nextjs@11.11.0`, upgrade major incompatível com a linha atual. Não foi usado `npm audit fix --force`. Esses findings mantêm o gate de release em **NO_GO**.
2. O audit completo também aponta `deepmerge` (GHSA-gcqx-w48w-w2h4) na árvore de Jest/desenvolvimento, além dos demais findings moderados/baixos de desenvolvimento.
3. O lint passa sem erros, mas mantém 152 avisos (principalmente variáveis não usadas e dependências de hooks). A limpeza desses avisos não foi ampliada além do escopo desta candidata.
4. O build ainda avisa que Turbopack escolheu a raiz do clone por existirem lockfiles na raiz e em `frontend`; também registra depreciação de `withSentryConfig`, falta do hook `onRouterTransitionStart` e `preferredRegion` deprecado. Não alterei configuração fora do escopo.
5. Uma execução pós-build do Jest emitiu aviso de colisão de nome `frontend` com `.next/standalone`; a suíte terminou exit 0. A execução final repetida passou sem falhas.
6. Validação é exclusivamente local. Não houve browser E2E real, staging, produção, serviços autenticados ou prova de capability em runtime.

## Documentação e encerramento

- `STATUS_PROJETO.md` e roadmap de produção não foram alterados porque esta candidata local não muda nem certifica produção; permanece **NO_GO**.
- Artefatos temporários de lint e o cache npm permanecem no clone para rastreabilidade/reciclagem local e não devem ser staged.
- Commit pretendido: somente manifests/lock npm, código de lint, teste de logout e este relatório. Sem push, PR, merge, CI remoto, Vercel, Oracle ou deploy.
- Próximo passo: revisão humana dos advisories moderados do Sentry e decisão de versão compatível antes de qualquer autorização de publicação.
