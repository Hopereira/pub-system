# RELATÓRIO — TI-RECOVERY-QR-TENANT-CONTEXT-FE-003

BASELINE
- branch: `fix/tenant-recovery-qr-context-003`
- base: `origin/main`
- HEAD inicial: `a75d33ce11f2ccc6975487b28d4441b8a1726a18`
- origin/main: `a75d33ce11f2ccc6975487b28d4441b8a1726a18`
- worktree: isolado em `.worktrees/ti-recovery-qr-context-003`; worktree raiz dirty não utilizado.

FERRAMENTAS
- Codebase Memory: index full persistente; localizou símbolos, callers e fluxo `getSlug()`/recovery.
- Graphify: executado em modo `--code-only`; 8.772 nós/23.202 arestas. Limitação: extração semântica de docs não executada por ausência de chave LLM.
- Serena: onboarding, `find_symbol`/referências e leitura das implementações; `getSlug()` confirmado como fonte canônica disponível na tela protegida.
- Context7: não usado; não surgiu dúvida externa real.

CAUSA RAIZ
- QR anterior: `window.location.origin/recuperar-comanda`.
- tenant no link anterior: ausente.
- hostname apex: `getTenantSlugFromHostname()` retorna `null` sem subdomínio.
- risco: navegador/dispositivo do cliente não possui o storage do funcionário e a recuperação CPF chega sem tenant, sendo corretamente recusada pelo backend fail-closed.

FONTE TENANT
- fonte escolhida: `getSlug()` de `frontend/src/services/tenantSettingsService.ts`, via API autenticada `/empresa/slug`.
- justificativa: é a fonte canônica já definida pelo backend para o tenant da sessão GARCOM; não depende de localStorage, hostname apex ou nome do estabelecimento.
- slug ou UUID: slug público; UUID interno não é colocado no link.

PATCH
- arquivos: QR page, recovery page, service, helper exportado e testes; `docs/current/STATUS_PROJETO.md` atualizado.
- QR generator: carrega slug canônico, gera `/recuperar-comanda?tenant=<slug>` com `URLSearchParams` e não renderiza QR/link CPF quando não identifica o tenant.
- recovery page: lê `tenant` via `useSearchParams()` sob `Suspense`; CPF passa o slug ao serviço; UUID mantém chamada sem tenant.
- service: `recuperarComandaPublica(termo, tenantSlug?)` envia `X-Tenant-ID` quando há slug, preserva `{ params: { q } }` sem contexto e falha fechado em conflito URL/hostname.
- BFF alterado: não; forwarding já coberto pelo contrato/teste de #473.

URL
- formato: `https://<origem>/recuperar-comanda?tenant=<slug>`.
- tenant encoded: sim, por `URLSearchParams`; cobertura unitária verifica encoding.
- segredo presente: não; nenhum token, CPF, senha, sessão ou UUID interno é incluído.

TENANT FLOW
- GARCOM: obtém slug canônico por `getSlug()` na tela `/garcom/qrcode-comanda`.
- QR: link de recuperação contém o slug público.
- cliente browser limpo: abre URL autossuficiente, sem storage compartilhado.
- page: recupera `tenant` da query pública.
- service: mantém `q` e associa o slug ao request.
- X-Tenant-ID: enviado como `X-Tenant-ID: <slug>`.
- BFF: encaminha o header existente para o backend.
- backend resolver: TenantInterceptor valida slug; filtro SQL pertence ao PR #474, não alterado.

CONFLITO DE CONTEXTO
- hostname tenant: usado pelo helper existente quando o domínio é tenant-aware.
- URL tenant: usado explicitamente quando presente.
- regra: se ambos existirem e divergirem, o service falha fechado sem request; se forem iguais, o mesmo tenant é enviado.
- teste: cobertura unitária de conflito hostname/URL; browser público em apex observou header explícito.

REGRESSÃO
- CPF: slug opcional no contrato do serviço e enviado no header quando presente.
- UUID: busca continua sem tenant obrigatório e com `q` inalterado.
- QR seguro/capability: fluxo `/acesso-cliente/<id>#cap=...` não foi alterado.
- outros links: callers públicos de `/recuperar-comanda` fora do QR permanecem legados e sem contexto explícito; não foram expandidos nesta microsprint.

TESTES
- focused: 3 suítes/39 testes PASS; recuperação após `Suspense`: 5/5 PASS.
- Jest: 67 suítes/414 testes PASS.
- lint: PASS, 0 erros e 145 warnings preexistentes.
- typecheck: PASS.
- build: PASS; `/recuperar-comanda` prerenderizada após `Suspense`.
- Playwright: `public-smoke` 10/10 PASS; prova browser pública do header PASS.

PLAYWRIGHT
- Context A: geração autenticada do QR não executada; não havia `.env.e2e`/seed local.
- URL gerada: coberta por unit/component test como `http://localhost/recuperar-comanda?tenant=tenant-a` e encoding.
- Context B limpo: novo BrowserContext abriu `/recuperar-comanda?tenant=tenant-a`.
- storage compartilhado: nenhum; `localStorage=0`, `sessionStorage=0`.
- X-Tenant-ID observado: `tenant-a` na requisição `/api/proxy/comandas/recuperar?q=12345678901`.
- resultado: transporte público comprovado; geração autenticada completa ficou parcial por credencial/seed ausente.

DIFF
- arquivos: 8 versionados no commit; 4 arquivos frontend de produção/testes, 1 helper frontend, 1 service frontend, 1 status e 1 relatório.
- diff --check: PASS antes do commit.
- frontend-only: sim na aplicação; sem backend, BFF, infra, workflow, segredo ou produção.

PR
- número: #475
- URL: https://github.com/Hopereira/pub-system/pull/475
- HEAD: `132e159ce0fe7adf1970c07249907fa4d1b9b387` (inclui o commit documental; implementação em `d741521eac63bd69dcf42b71e11a51880d083dd0`).
- CI: workflow `32990138482` PASS — Backend, Frontend, E2E Public Smoke, Multi-Tenant Isolation e Security Audit; deploy jobs SKIPPED.
- Vercel: PASS (`DEdEcFeddnVtPd7XwQFNHp1BRjds`).
- estado: aberto, aguardando review.

PR #474
- alterado: NÃO
- thread resolvida: NÃO
- merge realizado: NÃO

PRODUÇÃO
- alterada: NÃO
- deploy backend: NÃO

CAPABILITY

TI — RECOVERY QR TENANT CONTEXT:

COMPROVADO para transporte público em browser limpo; geração GARCOM autenticada pendente de credencial/seed E2E.

TI — PUBLIC COMANDA RECOVERY CPF TENANT ISOLATION:

backend:
COMPROVADO NO BRANCH #474

frontend transport:
COMPROVADO por testes unitários/componentes, build, CI e observação browser do request ao BFF.

P1 DO REVIEW #474:

AINDA ABERTO — depende da integração/revalidação após este PR.

GATE 7:

PARCIAL

PRÓXIMA AÇÃO ÚNICA

Somente após PR #475 CI/Vercel verde e review aprovado: mergear primeiro o PR frontend; aguardar CI de `main`; atualizar/revalidar #474 contra o novo `main`; reexecutar CI do #474; comprovar a thread P1; então resolver a thread e executar o review gate final do #474. Não realizar esses passos nesta microsprint.
