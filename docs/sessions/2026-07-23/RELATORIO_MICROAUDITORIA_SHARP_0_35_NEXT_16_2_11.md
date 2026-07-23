# Microauditoria  sharp 0.35.0 com Next 16.2.11

Data: 2026-07-23
Branch: `fix/frontend-high-security-advisories`

## 1. Motivo

Validar, sem commit/push/PR/deploy, se um override local de `sharp@0.35.0` e compativel com `next@16.2.11` no Pub System.

## 2. Estado anterior

Estado original confirmado apos o bump aprovado:

```text
next@16.2.11
eslint-config-next@16.2.11
sharp@0.34.5 optional via next
```

`npm --prefix frontend audit --audit-level=high` ainda falhava por:

```text
sharp <0.35.0
brace-expansion
fast-uri
js-yaml
@babel/core low
```

## 3. Override testado

Override experimental adicionado somente em `frontend/package.json`:

```json
"overrides": {
  "postcss": "^8.5.10",
  "sharp": "0.35.0"
}
```

Nao foi adicionada dependencia direta de `sharp`. Nao foi usado `npm audit fix`, `--force`, commit, push, PR, merge ou deploy.

## 4. Arvore resultante

Estado intermediario antes do `npm ci`:

```text
sharp@0.34.5 invalid: "0.35.0" from node_modules/next
ELSPROBLEMS
```

Esse resultado ocorreu depois de `npm --prefix frontend install --package-lock-only`, com `node_modules` ainda refletindo a instalacao antiga. Nao foi tratado como arvore final.

Estado final apos reinstalacao local:

```text
frontend@0.1.0
└─┬ next@16.2.11
  └── sharp@0.35.0 overridden
```

`npm --prefix frontend explain sharp`:

```text
sharp@0.35.0 optional overridden
optional overridden sharp@"0.35.0" (was "^0.34.5") from next@16.2.11
```

Nao apareceu `sharp@0.34.5`, segunda versao de `sharp`, `invalid` ou `ELSPROBLEMS` na arvore final.

## 5. Binarios opcionais instalados

Em maquina local `win32/x64`, a arvore final mostrou:

```text
@img/sharp-win32-x64@0.35.0
@img/sharp-linux-x64@0.35.0
@img/sharp-libvips-linux-x64@1.3.0
```

Pacotes opcionais de outras plataformas podem estar ausentes sem falha, desde que o modulo carregue na plataforma local.

## 6. Versoes de sharp e libvips

Comando:

```text
node -e "const sharp = require('./frontend/node_modules/sharp'); console.log(JSON.stringify({platform:process.platform, arch:process.arch, versions:sharp.versions}, null, 2))"
```

Resultado relevante:

```text
platform: win32
arch: x64
sharp: 0.35.0
vips: 8.18.3
webp: 1.6.0
png: 1.6.58
```

O modulo nativo carregou sem erro.

## 7. Resultado do npm audit

`npm --prefix frontend audit --json` apos override:

```text
total: 4
critical: 0
high: 3
moderate: 0
low: 1
```

Highs residuais:

```text
brace-expansion
fast-uri
js-yaml
```

Low residual:

```text
@babel/core
```

`sharp` deixou de aparecer no audit. O gate da microauditoria exigia `high = 0`; portanto a execucao parou neste ponto. Nao foi executado `npm audit fix`.

## 8. Typecheck

Nao executado. Motivo: o gate de audit ainda tem `high = 3`.

## 9. Lint

Nao executado. Motivo: o gate de audit ainda tem `high = 3`.

## 10. Build

Nao executado. Motivo: o gate de audit ainda tem `high = 3`.

## 11. Testes Jest

Nao executados. Motivo: o gate de audit ainda tem `high = 3`.

## 12. Smoke isolado do sharp

Nao executado. Motivo: o gate de audit ainda tem `high = 3`.

Observacao: o carregamento nativo de `sharp` foi validado com sucesso antes do audit.

## 13. Smoke de next/image

Nao executado. Motivo: o gate de audit ainda tem `high = 3`; as validacoes completas e smokes de Next so estavam autorizados se arvore, carregamento, audit e smoke isolado passassem.

## 14. Impacto no lockfile

Arquivos modificados pelo experimento:

```text
frontend/package.json
frontend/package-lock.json
```

`frontend/yarn.lock` foi alterado pelo npm durante `install --package-lock-only` e `npm ci`, mas foi restaurado imediatamente porque esta fora do escopo autorizado.

Diff de escopo permitido:

```text
frontend/package.json: bump de next/eslint-config-next ja aprovado e override sharp@0.35.0.
frontend/package-lock.json: next/eslint-config-next 16.2.11, sharp 0.35.0 e pacotes @img/libvips 0.35.0/1.3.0.
```

Alteracoes locais preexistentes fora do escopo continuam preservadas:

```text
.devin/workflows/protocolo.md
.gitignore
arquivos/diretorios untracked locais
```

## 15. Riscos de usar versao fora do range do Next

`next@16.2.11` declara `sharp` optional como `^0.34.5`. O override força `sharp@0.35.0` fora do range formal do Next.

Riscos:

- Next Image Optimization pode usar APIs/comportamentos de `sharp` assumidos pela linha `0.34.x`.
- A compatibilidade com Linux CI/producao depende dos pacotes opcionais `@img/sharp-linux-x64` e `@img/sharp-libvips-linux-x64`.
- A arvore local carrega em Windows, mas build/smoke Next nao foram executados porque o audit ainda falhou por highs de tooling.

## 16. Rollback

Rollback do experimento:

1. Remover `"sharp": "0.35.0"` de `frontend/package.json`.
2. Regenerar `frontend/package-lock.json` com npm.
3. Restaurar `frontend/yarn.lock` se npm tocar nele.
4. Confirmar `npm --prefix frontend ls sharp` retornando `sharp@0.34.5` via Next ou aguardar versao Next com range oficial atualizado.

## 17. Decisao GO / NO-GO

Decisao recomendada: **NO-GO para commit do override neste momento**.

Motivo:

- Positivo: `sharp@0.35.0` ficou unico na arvore final, sem `invalid`/`ELSPROBLEMS`, e carregou nativamente em `win32/x64` com libvips `8.18.3`.
- Bloqueio: `npm audit --audit-level=high` ainda falha com `high = 3` por `brace-expansion`, `fast-uri` e `js-yaml`.
- Como o gate exige `high = 0`, nao foram executados typecheck, lint, build, Jest, smoke isolado de sharp nem smoke de `next/image`.

## 18. Remediacao dos highs transitivos

Foi executado somente:

```text
npm --prefix frontend audit fix --package-lock-only
```

Sem `--force`, sem nova dependencia direta, sem novo override e sem alteracao funcional.

O primeiro audit fix sem elevacao falhou por erro de endpoint/cache do npm registry. A repeticao com acesso ao registry concluiu com `found 0 vulnerabilities`.

O comando atualizou transitivos no `frontend/package-lock.json` para remover os highs residuais e tambem eliminou o low de `@babel/core`.

## 19. Diff do lockfile

Arquivos alterados pela remediacao aprovada:

```text
frontend/package.json
frontend/package-lock.json
```

`frontend/package.json` permaneceu restrito a:

```text
next: 16.2.6 -> 16.2.11
eslint-config-next: 16.2.2 -> 16.2.11
overrides.sharp: 0.35.0
overrides.postcss: preservado
```

`frontend/package-lock.json` atualizou cadeias transitivas relevantes:

```text
brace-expansion: 1.1.13 -> 1.1.16
brace-expansion: 2.0.3 -> 2.1.2
brace-expansion: 5.0.6 -> 5.0.8
fast-uri: 3.1.2 -> 3.1.4
js-yaml: 3.14.2 -> 3.15.0
js-yaml: 4.1.1 -> 4.3.0
@babel/core: 7.28.5/7.29.0 -> 7.29.7
```

Tambem permanecem no lockfile as alteracoes ja auditadas do bump de `next`, `eslint-config-next` e `sharp`.

`frontend/yarn.lock` foi tocado por `npm ci` e restaurado imediatamente.

## 20. Arvore final apos npm ci

`npm --prefix frontend ci` concluiu localmente e reconstruiu `frontend/node_modules`.

Arvore de `sharp`:

```text
frontend@0.1.0
└─┬ next@16.2.11
  └── sharp@0.35.0 overridden
```

Arvore dos transitivos:

```text
brace-expansion@1.1.16
brace-expansion@2.1.2
brace-expansion@5.0.8
fast-uri@3.1.4
js-yaml@3.15.0
js-yaml@4.3.0
@babel/core@7.29.7
```

Nao houve `sharp@0.34.5`, segunda versao de `sharp`, `invalid` ou `ELSPROBLEMS`.

## 21. Audit final

Resultados finais:

```text
npm --prefix frontend audit: found 0 vulnerabilities
npm --prefix frontend audit --audit-level=high: found 0 vulnerabilities
npm --prefix frontend audit --json:
critical: 0
high: 0
moderate: 0
low: 0
total: 0
```

## 22. Smoke isolado de sharp

Comando executado com buffer de imagem em memoria, sem arquivo permanente.

Resultado:

```json
{
  "status": "sharp-smoke-ok",
  "bytes": 58,
  "sharp": "0.35.0",
  "vips": "8.18.3",
  "platform": "win32",
  "arch": "x64"
}
```

## 23. Typecheck

`npm --prefix frontend run typecheck`

Resultado:

```text
exit code: 0
tsc --noEmit passou
```

## 24. Lint

`npm --prefix frontend run lint`

Resultado:

```text
exit code: 0
0 errors
150 warnings
```

Warnings observados sao de codigo existente, principalmente `no-unused-vars`, `react-hooks/exhaustive-deps` e `jsx-a11y/alt-text`. Nenhum arquivo funcional foi alterado para corrigi-los nesta etapa.

## 25. Build

Primeira execucao sem elevacao:

```text
exit code: 1
falha ao baixar Inter via Google Fonts no next/font
```

Reexecucao com acesso de rede:

```text
exit code: 0
Next.js 16.2.11 Turbopack compilou com sucesso
78/78 paginas estaticas geradas
```

Warnings:

```text
Sentry: onRouterTransitionStart ausente em instrumentation-client
Next: workspace root inferido por multiplos lockfiles
```

## 26. Jest

`npm --prefix frontend test`

Resultado:

```text
exit code: 1
Test Suites: 16 failed, 34 passed, 50 total
Tests: 2 failed, 235 passed, 237 total
```

Falhas principais:

```text
src/components/ui/__tests__/Button.test.tsx:
- expect(...).toHaveNoViolations is not a function

src/components/auth/AuthGuard.test.tsx:
- jest.mock factory referencia pushMock fora do escopo permitido pelo transform

e2e/*.spec.ts executados pelo Jest:
- ReferenceError: TransformStream is not defined ao importar @playwright/test
```

Observacao: a remediacao atualizou `@babel/core` para `7.29.7`; as falhas de transform/mocks devem ser tratadas como risco a investigar antes de commit.

## 27. Backend typecheck/build

`npm --prefix backend run typecheck`

Resultado:

```text
exit code: 1
Missing script: "typecheck"
```

`backend/package.json` nao possui script `typecheck`.

`npm --prefix backend run build`

Resultado:

```text
exit code: 0
nest build passou
```

## 28. Smoke local de next/image

Servidor local usado:

```text
npm --prefix frontend run start -- -p 3001
```

Pagina publica:

```text
GET http://127.0.0.1:3001/
status: 200
Content-Type: text/html; charset=utf-8
```

Imagem local:

```text
GET /_next/image?url=%2Fglobe.svg&w=64&q=75
status: 400
```

Limitacao: `frontend/public` nao contem bitmap local; contem SVGs e audio. Nao foi criado asset permanente para o teste.

Imagem remota em origem ja permitida por `remotePatterns`:

```text
Origem temporaria: http://localhost:3000/public/test.png
remotePatterns ja existentes: http://localhost:3000/public/**
Fonte remota respondeu: 200 image/png
GET /_next/image?url=http%3A%2F%2Flocalhost%3A3000%2Fpublic%2Ftest.png&w=64&q=75
status: 400
erro observado anteriormente: "url" parameter is not allowed
```

Nao houve alteracao em `next.config.ts` nem adicao de dominio em `remotePatterns`.

## 29. Limitacao de validacao Linux

Validacao nativa executada somente em:

```text
platform: win32
arch: x64
Node local: v20.17.0
```

Aviso recorrente do npm:

```text
eslint-visitor-keys@5.0.1 requer node ^20.19.0 || ^22.13.0 || >=24
Node local atual: v20.17.0
```

Compatibilidade Linux/producao ainda nao esta confirmada. A CI Linux deve validar:

```text
npm ci em Linux
build em Linux
pacotes @img/sharp-linux-* instalados
sharp carrega no runner
next/image funciona no runner
```

## 30. Decisao final da microauditoria

Decisao anterior corrigida:

```text
NO-GO temporario para commit do override enquanto high > 0.
GO condicionado para continuar a auditoria dos transitivos.
```

Decisao apos remediacao dos transitivos:

```text
NO-GO local para commit neste momento.
```

Motivos:

- Positivo: `npm audit` zerou `critical/high/moderate/low`.
- Positivo: `sharp@0.35.0` ficou unico, overridden, sem `invalid`/`ELSPROBLEMS`.
- Positivo: modulo nativo carregou e smoke isolado passou.
- Positivo: typecheck, lint e build passaram.
- Bloqueio: Jest falhou.
- Bloqueio: smoke local/remoto de `next/image` retornou 400 no optimizer.
- Pendente: validacao Linux em CI.

Recomendacao: nao commitar ainda. O proximo passo deve decidir se as falhas de Jest e `next/image` sao preexistentes/ambientais ou regressao da remediacao lockfile, antes de aprovar commit.
