# Integração Controlada PR423 Main

## 1. Contexto
Integração controlada da `main` no PR #423 em worktree separado para resolver conflito em `frontend/package-lock.json` sem tocar no worktree principal.

## 2. Motivo do uso de worktree separado
O worktree principal continha alterações locais preexistentes e não relacionadas. A execução ficou restrita a `D:/Ficando_rico/Projetos/pubsystem-pr423-integration`.

## 3. SHA inicial do PR #423
`bb0f1e2752dade11e5c28fea3598f93e7651e157`.

## 4. SHA da main
`5ba6131fb5d700cad428dffd1ed7fdb7c618ce4a`.

## 5. Divergência entre branches
Antes do merge: `origin/main...HEAD = 2 1`; `main` continha o merge do PR #422 e a branch continha a remediação do PR #423.

## 6. Conflitos encontrados
Conflito original: `frontend/package-lock.json`. `frontend/package.json` foi auto-mesclado preservando `next@16.2.11`, `eslint-config-next@16.2.11`, `overrides.postcss` e `overrides.sharp@0.35.0`.

## 7. Estratégia de resolução
A primeira regeneração completa do lockfile a partir do `package.json` preservou Next/sharp/fast-uri, mas reintroduziu 2 highs: `brace-expansion` e `js-yaml`. A remediação final codificou no `package.json` as resoluções seguras que antes existiam apenas incidentalmente no lockfile validado do PR #423.

## 8. package.json final
Mantém dependências diretas aprovadas:
- `next`: `16.2.11`
- `eslint-config-next`: `16.2.11`
- `react`: preservado em `19.1.0`
- sem dependência direta de `sharp`

Overrides finais:
- `postcss`: `^8.5.10`
- `sharp`: `0.35.0`
- `minimatch@3.1.5 -> brace-expansion@1.1.16`
- `minimatch@9.0.9 -> brace-expansion@2.1.2`
- `minimatch@10.2.5 -> brace-expansion@5.0.8`
- `@eslint/eslintrc -> js-yaml@4.3.0`
- `@istanbuljs/load-nyc-config -> js-yaml@3.15.0`

## 9. Regeneração do lockfile
`frontend/package-lock.json` foi regenerado por `npm --prefix frontend install --package-lock-only --ignore-scripts`. Não houve edição manual do lockfile. O `frontend/yarn.lock` foi tocado pelo npm durante a operação e a alteração não staged foi restaurada no worktree temporário; permanece apenas o auto-merge já vindo da `main`.

## 10. Dependências efetivas
`npm --prefix frontend ls next eslint-config-next sharp fast-uri`:
- `next@16.2.11`
- `eslint-config-next@16.2.11`
- `sharp@0.35.0 overridden`
- `fast-uri@3.1.4`

## 11. Resultado de npm ci
`npm --prefix frontend ci`: exit 0. Resultado: 1019 packages, 1026 audited, 0 vulnerabilities. Warning local: `eslint-visitor-keys@5.0.1` requer Node `^20.19.0 || ^22.13.0 || >=24`; máquina local usa Node `20.17.0`, CI usa Node 22.

## 12. Resultado de npm ls
`npm --prefix frontend ls --depth=0`: exit 0. `npm ls` das cadeias vulneráveis: exit 0, sem `invalid`, `missing`, `extraneous` ou `ELSPROBLEMS`.

## 13. Resultado do npm audit
`npm --prefix frontend audit --audit-level=critical`: exit 0, 0 vulnerabilidades.
`npm --prefix frontend audit --audit-level=high`: exit 0, 0 vulnerabilidades.
`npm --prefix frontend audit --json`: `critical=0`, `high=0`, `moderate=0`, `low=0`, `total=0`.

## 14. Typecheck
`npm --prefix frontend run typecheck`: exit 0.

## 15. Lint
`npm --prefix frontend run lint`: exit 0, 0 erros, 150 warnings preexistentes.

## 16. Frontend build
`npm --prefix frontend run build`: exit 0. Next.js `16.2.11` com Turbopack compilou com sucesso e gerou 78 páginas. Warnings: Sentry `onRouterTransitionStart` e inferência de workspace root por múltiplos lockfiles.

## 17. Backend build
`npm --prefix backend ci`: exit 0, 0 vulnerabilidades.
`npm --prefix backend run build`: exit 0.

## 18. Revisão do workflow
`.github/workflows/ci.yml` preservado. `NODE_VERSION=22`; o job Security Audit executa `npm ci` antes de `npm audit` no backend e no frontend; cache é de npm com `cache-dependency-path`, sem cache de `node_modules`.

## 19. Arquivos alterados
Funcionais:
- `frontend/package.json`
- `frontend/package-lock.json`

Auto-merge da main no índice:
- `frontend/yarn.lock`

Relatório:
- `docs/sessions/2026-07-23/RELATORIO_INTEGRACAO_CONTROLADA_PR423_MAIN.md`

## 20. Riscos residuais
- `sharp@0.35.0` segue fora do range optional formal `^0.34.5` declarado por `next@16.2.11`, embora já validado em Docker/Linux na auditoria anterior.
- Overrides transitivos para `brace-expansion` e `js-yaml` agora são explícitos; risco é limitado a tooling/build/test e mitigado por `npm ci`, `npm ls`, audit, typecheck, lint e build.
- Jest continua falhando por problemas preexistentes de configuração/coleta, não tratados nesta fase.

## 21. GO/NO-GO
GO local para concluir o commit de merge na branch temporária, condicionado à autorização humana. Não houve commit, push, merge do PR ou deploy nesta fase.

## 22. Confirmação de que o worktree principal não foi alterado
Nenhum comando de checkout, switch, stash, restore, reset, clean, merge, rebase, npm install ou npm ci foi executado no worktree principal nesta fase.

## 23. Cadeia de brace-expansion
- `@eslint/eslintrc@3.3.1 -> minimatch@3.1.5 -> brace-expansion@1.1.13` corrigido para `1.1.16`.
- `@eslint/config-array@0.21.0 -> minimatch@3.1.5 -> brace-expansion@1.1.13` corrigido para `1.1.16`.
- `@jest/reporters|jest-config|jest-runtime -> glob@10.5.0 -> minimatch@9.0.9 -> brace-expansion@2.0.3` corrigido para `2.1.2`.
- `typescript-eslint/@typescript-eslint/typescript-estree -> minimatch@10.2.5 -> brace-expansion@5.0.6` corrigido para `5.0.8`.
- `@sentry/nextjs -> @sentry/bundler-plugin-core -> glob@13.0.6 -> minimatch@10.2.5 -> brace-expansion@5.0.6` corrigido para `5.0.8`.

## 24. Cadeia de js-yaml
- `@eslint/eslintrc@3.3.1 -> js-yaml@4.1.1` corrigido para `4.3.0`.
- `jest -> @jest/transform -> babel-plugin-istanbul -> @istanbuljs/load-nyc-config@1.1.0 -> js-yaml@3.14.2` corrigido para `3.15.0`.

## 25. Versões vulneráveis
- `brace-expansion@1.1.13`, `2.0.3`, `5.0.6`.
- `js-yaml@4.1.1`, `3.14.2`.

## 26. Versões seguras aplicadas
- `brace-expansion@1.1.16`, `2.1.2`, `5.0.8`.
- `js-yaml@4.3.0`, `3.15.0`.

## 27. Estratégia escolhida
Overrides escopados por pacote pai/versão do pacote pai, em vez de `npm audit fix` ou edição manual do lockfile.

## 28. Justificativa de compatibilidade
As versões aplicadas mantêm a mesma major em cada cadeia e já tinham sido resolvidas no lockfile validado do PR #423 antes da integração da `main`.

## 29. Alterações no package.json
Adição de cinco overrides transitivos; nenhuma alteração de scripts, React, Next adicional, dependência direta de sharp ou dependência funcional.

## 30. Regeneração do lockfile
Executada exclusivamente via npm com `--package-lock-only --ignore-scripts`.

## 31. Resultado do Sharp
Smoke local: `sharp=0.35.0`, `vips=8.18.3`, buffer PNG gerado com 107 bytes.

## 32. Jest
`npm --prefix frontend test -- --runInBand`: exit 1. O npm emitiu warning de config desconhecida para `--runInBand` e executou a suite Jest completa. Resultado: 34 suites passaram, 15 falharam; 235 testes passaram, 2 falharam. Falhas observadas seguem o perfil preexistente documentado: specs Playwright coletadas pelo Jest com `TransformStream is not defined`, matcher `toHaveNoViolations` ausente e restrição de `jest.mock`/Babel em mocks. Não foi feita correção de testes nesta fase.

## 33. Estado do merge
Merge ainda em andamento, com resolução dos arquivos de dependência preparada no índice. Nenhum commit foi criado.

## 34. GO/NO-GO pré-commit
GO para concluir o commit de merge na branch temporária, se autorizado. Merge do PR #423 e deploy permanecem bloqueados.
