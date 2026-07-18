# Implementacao  UI mutavel de destinatarios no Super Admin

Data: 2026-07-18

## Contexto

O PR 416B2 tornou mutavel a aba `Destinatarios` ja existente no modal de detalhes do Super Admin. O backend continua sendo a fonte da verdade para readiness, elegibilidade, idempotencia, locks, historico, timeline e auditoria.

## Arquitetura analisada com Graphify

Graphify indicou o fluxo existente `TenantDetailsModal` -> `RecipientManagementSection` -> `superAdminService`. A implementacao manteve esse fluxo e nao criou pagina, client HTTP ou service paralelo.

## Decisoes recuperadas com Codebase Memory

Foram recuperadas decisoes dos PRs 413 a 417 sobre `management-state`, mascaramento de e-mail, idempotencia, isolamento multi-tenant e politica de cargos. Todas foram confirmadas no codigo antes da alteracao.

## Documentacao oficial consultada via Context7

React foi consultado para padroes de efeito com cleanup contra respostas antigas e submissao controlada por estado. Playwright foi consultado para confirmar o comportamento suportado de lifecycle de servidor em Windows. Nenhuma biblioteca nova foi adicionada.

## Navegacao e refatoracao com Serena

Serena foi usado para navegar `TenantDetailsModal`, `RecipientManagementSection` e `superAdminService`. A alteracao ficou restrita aos simbolos existentes e aos testes/documentos do PR.

## Auditoria da UI existente

A aba `Destinatarios` ja existia dentro de `TenantDetailsModal` e carregava `management-state` em modo read-only. O componente ja tinha request sequence, loading, empty states, readiness, assignments, candidatos elegiveis e e-mails mascarados.

## Endpoints reutilizados

- `GET /super-admin/entitlements/lifecycle-notifications/recipients/management-state`
- `POST /super-admin/entitlements/lifecycle-notifications/recipients`
- `POST /super-admin/entitlements/lifecycle-notifications/recipients/revoke`
- `POST /super-admin/entitlements/lifecycle-notifications/recipients/primary-owner/transfer`

## Componentes reutilizados

Foram reutilizados `Card`, `Badge`, `Button`, `Skeleton` e `AlertDialog`. O select de candidato usa controle nativo com label visivel.

## Componentes criados

Foram criados helpers internos no proprio arquivo da aba: `CandidateSelect`, `AssignmentList`, `CandidateList`, type guard de candidatos e mapper de erros de recipients.

## Definicao de owner

Quando nao ha owner ativo, a UI mostra `Definir responsavel principal`, nao pre-seleciona candidato, exige confirmacao, envia idempotency key da intencao e refaz o GET apos sucesso.

## Transferencia de owner

Quando ha exatamente um owner, a UI mostra `Transferir responsabilidade`, remove o contato atual das opcoes, envia `expectedCurrentOwnerAssignmentId` e refaz o GET. Com multiplos owners, a transferencia comum fica bloqueada.

## Billing contact

`Adicionar contato financeiro` usa os candidatos retornados pelo backend e nao duplica contato ativo do mesmo papel na lista apresentada.

## Security contact

`Adicionar contato de seguranca` compartilha o mesmo fluxo de billing parametrizado por role.

## Revogacao

`Revogar atribuicao` vale para `PRIMARY_OWNER`, `BILLING_CONTACT` e `SECURITY_CONTACT`. A revogacao de owner exige checkbox explicito informando que o tenant ficara sem responsavel principal.

## Idempotencia

A chave e criada na confirmacao da intencao. Retry do mesmo request usa a mesma chave; nova selecao ou nova abertura cria nova intencao. A chave nao aparece na UI.

## Concorrencia

Em 409 e erros de estado alterado, a UI exibe mensagem amigavel, fecha/reset o dialog quando necessario e refaz o GET. Respostas antigas sao ignoradas por tenant/request sequence.

## Tratamento de erros

Foram mapeados codigos de owner expectation, idempotencia, recipient inativo, e-mail ausente/invalido, role nao permitido, assignment inexistente/revogado/mismatch, tenant mismatch e `TENANT_NOT_FOUND`, alem de HTTP 400, 401, 403, 404, 409, 422, 429 e 500.

## Acessibilidade

Ha labels visiveis, dialog com confirmacao, botao bloqueado durante submissao, `aria-live` para feedback, loading textual/visual, Escape respeitado quando nao ha submissao e controles com nomes acessiveis.

## Responsividade

A estrutura manteve o modal existente, usa grids responsivos e `min-w-0`/quebras de texto para evitar overflow nas listas.

## Playwright

Foi criado `frontend/e2e/specs/super-admin-recipient-management.spec.ts` com mocks locais em `/api/proxy/**` e JWT falso de Super Admin sem dados reais.

A causa do erro final foi o teardown do `webServer` do Playwright no Windows: os cenarios passavam, mas o processo Next iniciado pelo `webServer` nao era encerrado antes do `global-timeout`. A correcao minima foi remover o `webServer` da configuracao e controlar o servidor por `globalSetup`/`globalTeardown`, gravando apenas o PID e a URL local em arquivo temporario do sistema operacional.

Arquivos de lifecycle:
- `frontend/e2e/next-server.setup.cjs`
- `frontend/e2e/next-server.teardown.cjs`

O setup recusa uma porta 3001 ja ocupada para evitar reutilizar servidor antigo. O teardown encerra somente o PID iniciado pela propria execucao e remove o arquivo temporario. Nao houve `taskkill` amplo, `node.exe` global, aumento arbitrario de timeout nem remocao de cenarios. O `globalTimeout: 90000` foi preservado.

Validacao do lifecycle:
- execucao 1: 2 cenarios passaram em 17.6s, exit code 0, porta 3001 liberada.
- execucao 2: 2 cenarios passaram em 14.9s, exit code 0, porta 3001 liberada.
- processos orfaos: nenhum identificado.
- global-timeout: nao atingido.

## Testes

- `RecipientManagementSection.test.tsx`: owner, transfer, billing, security, revoke, duplo clique, retry, 409, tenant trocado, PII e idempotency key nao visivel.
- `superAdminService.test.ts`: endpoints Super Admin de GET, assign, revoke e transfer.
- Playwright: fluxo completo local com mocks, conflito 409/responsividade e teardown limpo.

## Validacoes

- typecheck: aprovado.
- lint: 0 erros; warnings preexistentes permanecem.
- jest afetado: 30 testes passaram.
- Playwright: 2 testes passaram em duas execucoes consecutivas com `globalTimeout: 90000`, exit code 0, porta liberada.
- build: aprovado apos liberar rede para o fetch de Google Fonts do `next/font`.
- diff check: aprovado.

## Duplicacoes evitadas

Duplicate Super Admin recipient UI implementation review: PASS.

Confirmado:
- um unico `superAdminService`.
- billing/security compartilham fluxo.
- um unico `management-state`.
- sem segundo error mapper global.
- sem segundo request sequence externo.
- sem nova pagina.
- sem elegibilidade inferida no frontend.

## Fora de escopo

Nao houve UI tenant-scoped, onboarding, e-mail, outbox, migration, novo entitlement, novo cargo, alteracao de Empresa, slug, planos, ambientes, exportacao ou login.

## Proximo micro-PR

PR #416B3  UI tenant-scoped para ADMIN e GERENTE.

Status: READY_FOR_PR_416B2_SUPER_ADMIN_RECIPIENT_UI.
