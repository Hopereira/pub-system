# Auditoria  UI mutavel de destinatarios no Super Admin

Data: 2026-07-18

## Contexto

PRs anteriores entregaram o read model `management-state`, a aba `Destinatarios` read-only no modal do Super Admin e as mutacoes backend de assign, transfer e revoke.

## Ferramentas

Graphify:
- arquivos analisados: `TenantDetailsModal.tsx`, `RecipientManagementSection.tsx`, `superAdminService.ts`.
- dependencias relevantes: `TenantDetailsModal` importa `RecipientManagementSection`; `RecipientManagementSection` consome `superAdminService`.
- duplicacoes encontradas: nao ha segunda aba nem segundo service frontend de recipients.
- grafo atualizado: executado apos implementacao.

Codebase Memory:
- decisoes recuperadas: aba existente no Super Admin, `management-state` com Zod, request sequence, e-mail mascarado, idempotencia backend, GERENTE tenant no PR 416B1.
- decisoes confirmadas no codigo: `RecipientManagementSection` usa GET Super Admin; `TenantDetailsModal` renderiza a aba existente; `superAdminService` tem apenas GET de recipients.
- informacoes desatualizadas: relatorios antigos de ADMIN/GERENTE leitura-only nao valem para a politica final de recipients.

Context7:
- bibliotecas consultadas: React e Playwright.
- padroes oficiais aplicados: cleanup/ignore para respostas stale em efeitos, submit controlado com estado de submissao e lifecycle explicito de servidor E2E via setup/teardown.
- bibliotecas novas adicionadas: nenhuma.

Serena:
- simbolos navegados: `TenantDetailsModal`, `superAdminService`, `RecipientManagementSection`.
- referencias revisadas: aba `destinatarios`, chamada `getLifecycleNotificationRecipientManagementState`.
- refatoracoes realizadas: extensao do componente existente e do service existente, sem nova pagina.
- simbolos orfaos: nenhum identificado antes da implementacao.

UI UX Pro Max:
- foco aplicado: tela densa de admin, labels visiveis, confirmacao destrutiva, loading, foco/teclado, sem redesenhar o modal.

## Matriz de reutilizacao

| Necessidade | Implementacao existente | Reutilizar | Codigo novo necessario |
|---|---|---:|---:|
| GET management-state | `superAdminService.getLifecycleNotificationRecipientManagementState` | sim | nao |
| Assign recipient | endpoint backend Super Admin existente | sim | metodo frontend |
| Transfer owner | endpoint backend Super Admin existente | sim | metodo frontend |
| Revoke recipient | endpoint backend Super Admin existente | sim | metodo frontend |
| Modal de confirmacao | `AlertDialog` existente e confirm modal local do TenantDetailsModal | sim | dialog scoped da aba |
| Select de candidato | componentes existentes; native select e suficiente | sim | select no dialog |
| Toast | `sonner` usado no frontend | sim | mensagens locais na aba |
| Error mapper | mapper simples no componente | parcial | mapper de codigos recipients |
| Request sequence | `requestSequence` no componente | sim | reutilizar em refetch pos-mutacao |
| Idempotency key | helper de checkout existe para pagamento, nao para recipients | parcial | helper local pequeno com `crypto.randomUUID()` |

## Lacunas

- Mutacoes ausentes no `superAdminService`.
- UI read-only ainda informa que acoes virao depois.
- Sem confirmacao para revogacao de owner.
- Sem mapper especifico de erros de concorrencia/idempotencia/eligibilidade.
- Sem testes UI para assign, transfer, revoke, refetch e duplo submit.
- Playwright validava os cenarios, mas o `webServer` local nao encerrava antes do `global-timeout` no Windows.

## Fora de escopo

- UI tenant-scoped para ADMIN/GERENTE.
- Onboarding.
- E-mail/outbox.
- Migration.
- Novo entitlement.

## Resultado da auditoria

Endpoints reais reutilizados:
- `GET /super-admin/entitlements/lifecycle-notifications/recipients/management-state`
- `POST /super-admin/entitlements/lifecycle-notifications/recipients`
- `POST /super-admin/entitlements/lifecycle-notifications/recipients/revoke`
- `POST /super-admin/entitlements/lifecycle-notifications/recipients/primary-owner/transfer`

Duplicate Super Admin recipient UI implementation review: PASS.

Confirmacoes:
- um unico service frontend foi usado: `superAdminService`.
- billing/security compartilham o fluxo de assignment.
- nao existe segundo `management-state`.
- nao existe segundo gerador de request sequence.
- nao foi criada nova pagina.
- nao ha logica local de elegibilidade alem de remover assignments ja ativos do mesmo papel na lista apresentada.

## Auditoria Playwright

Config: `frontend/playwright.config.ts`.

Script: `npm --prefix frontend run test:e2e`.

Configuracao anterior: `webServer` iniciava `next dev --port 3001` em ambiente local, com `reuseExistingServer: true` fora de CI, `timeout: 180000` e `globalTimeout: 90000`.

Causa confirmada: os testes funcionais passavam, mas o lifecycle do `webServer` do Playwright no Windows nao encerrava o processo Next dentro do `global-timeout`. A execucao manual com servidor controlado por PID terminava com exit code 0, confirmando que a falha estava no teardown do servidor, nao nos cenarios.

Correcao aplicada: substituir `webServer` por `globalSetup` e `globalTeardown` dedicados, com PID persistido em arquivo temporario do SO, recusa de porta 3001 ja ocupada e teardown direcionado apenas ao processo criado pela propria execucao. O `globalTimeout: 90000` foi preservado.

Validacao:
- execucao 1: `2 passed (17.6s)`, exit code 0, porta 3001 liberada.
- execucao 2: `2 passed (14.9s)`, exit code 0, porta 3001 liberada.
- processos orfaos: nenhum identificado na porta 3001.
- workaround destrutivo: nao usado.
