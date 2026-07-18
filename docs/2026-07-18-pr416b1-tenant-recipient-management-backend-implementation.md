# Implementacao - Gestao tenant-scoped de destinatarios

## Politica de cargos

ADMIN e GERENTE visualizam e alteram recipients do proprio tenant. Demais cargos nao acessam o modulo tenant-scoped.

Correcao pre-commit em 2026-07-18: a decisao anterior de GERENTE somente leitura foi substituida pela regra de produto. Recipients nao entram nas excecoes estruturais de Empresa, slug/URL, exportacao, planos ou ambientes.

## Endpoints tenant-scoped

| Operacao | Endpoint |
|---|---|
| management-state | `GET /tenant/lifecycle-notifications/recipients/management-state` |
| assign recipient | `POST /tenant/lifecycle-notifications/recipients` |
| revoke recipient | `POST /tenant/lifecycle-notifications/recipients/revoke` |
| transfer owner | `POST /tenant/lifecycle-notifications/recipients/primary-owner/transfer` |

## Endpoints Super Admin preservados

Os endpoints `/super-admin/entitlements/lifecycle-notifications/recipients/...` foram preservados e continuam recebendo `tenantId` explicito.

## TenantContext

Os endpoints tenant-scoped usam `TenantContextService.getTenantId()`. `tenantId` enviado por query e rejeitado. `tenantId` enviado no body e rejeitado pelo DTO tenant-scoped com `ValidationPipe` whitelist/forbid.

## Service compartilhado

O mesmo `TenantLifecycleNotificationRecipientManagementService` atende Super Admin e ADMIN tenant. Nao foi criado segundo service de dominio.

## Actor e source

Contextos usados:

| Origem | actorType | source |
|---|---|---|
| Super Admin | `SUPER_ADMIN` | `SUPER_ADMIN_RECIPIENT_MANAGEMENT` |
| Admin do tenant | `TENANT_ADMIN` | `TENANT_RECIPIENT_MANAGEMENT` |

Os valores ficam centralizados em `RECIPIENT_MANAGEMENT_CONTEXT`.

## DTOs

DTOs tenant-scoped criados sem `tenantId`:

| DTO | Uso |
|---|---|
| `TenantAssignLifecycleNotificationRecipientDto` | assign billing/security |
| `TenantRevokeLifecycleNotificationRecipientDto` | revoke qualquer assignment ativo |
| `TenantTransferPrimaryOwnerDto` | transfer primary owner |

## Autorizacao

`GET management-state`: `ADMIN` e `GERENTE`.

Mutacoes: `ADMIN` e `GERENTE`.

O controller tenant faz checagem explicita de cargo para evitar bypass de `SUPER_ADMIN` pela rota comum.

## Idempotencia

O mecanismo existente foi preservado. Nao houve novo indice, nova tabela ou nova regra de deduplicacao.

## Concorrencia

O lock por tenant foi preservado. Concorrencia ADMIN x ADMIN e ADMIN x SUPER_ADMIN usa a mesma serializacao transacional.

## Timeline

Timeline preserva `source='TENANT_RECIPIENT_MANAGEMENT'` como fonte tecnica. A diferenca entre Super Admin e ADMIN tenant aparece em `actor_type` e no metadata `source`.

## Auditoria

Auditoria registra ator, tenant, requestId e resumo de operacao. Nao inclui payload bruto, JWT, idempotency key, hash, fingerprint ou PII de recipient.

## Isolamento multi-tenant

Tenant endpoints nao aceitam `tenantId` externo. Candidates e assignments de outro tenant continuam rejeitados pelo service compartilhado.

## Testes

Foram adicionados testes HTTP/controller tenant para autorizacao, contexto, DTO e tenantId proibido. Foram ajustados testes unitarios do service para actor/source tenant e regressao Super Admin. A suite PostgreSQL existente recebeu cobertura adicional para GERENTE, ADMIN x GERENTE e GERENTE x SUPER_ADMIN.

## PostgreSQL

A suite PostgreSQL afetada foi executada em container descartavel local:

| Item | Valor |
|---|---|
| container | `pub-postgres-pr416b1-manager-test` |
| database | `pubsystem_pr416b1_manager_test` |
| host | `127.0.0.1` |
| porta | `64488` |
| producao usada | nao |

Preparacao:

- `NODE_ENV=test`;
- `DATABASE_URL` removido do ambiente do processo;
- schema sincronizado via TypeORM CLI no banco descartavel;
- `pgcrypto` habilitado no banco descartavel;
- migration de recipient management aplicada pela propria suite.

Comando real da suite:

```bash
npx jest --config ./test/jest-integration.json --runInBand --runTestsByPath test/integration/tenant-lifecycle-notification-recipient-management.postgres.spec.ts
```

Resultado da validacao revisada: 1 suite passou, 9 testes passaram.

Cobertura confirmada:

- assign, transfer e revoke por ADMIN e GERENTE;
- billing/security/primary owner sem regressao;
- candidate e assignment cross-tenant rejeitados;
- historico preservado;
- timeline com `TENANT_RECIPIENT_MANAGEMENT`;
- actor `TENANT_ADMIN`;
- auditoria sem PII desnecessaria;
- outbox zero;
- concorrencia ADMIN x GERENTE e GERENTE x SUPER_ADMIN serializada;
- ausencia de deadlock;
- management-state refletindo estado final.

Idempotencia cross-tenant:

- mesmo actor/key/operation em tenants diferentes gera conflito conservador seguro;
- nenhuma mutacao no tenant B;
- nenhum replay de snapshot de outro tenant;
- actors diferentes com mesma key em tenants diferentes nao colidem.

Classificacao: `SAFE_CONSERVATIVE_CONFLICT`.

## Validacoes

Passaram:

- `npx tsc --noEmit`
- `npm --prefix backend run lint` com avisos pre-existentes
- `npm --prefix backend test -- ...` para suites afetadas
- `npm --prefix backend run build`

- `test/integration/tenant-lifecycle-notification-recipient-management.postgres.spec.ts` em PostgreSQL descartavel: passou, 9 testes.

## Duplicacoes evitadas

Duplicate tenant recipient management implementation review: PASS.

Um unico service de dominio foi usado. Nao ha segundo builder de management-state, segunda politica de elegibilidade, segundo fluxo de idempotencia ou segundo mecanismo de lock.

## Fora de escopo

Nao houve frontend, onboarding, email, outbox, consumer, cron, template, migration, novo cargo, support ticket obrigatorio, commit, push, PR ou deploy.

## Proximo micro-PR

PR #416B2 - UI mutavel do Super Admin.

Status final: `READY_FOR_PR_416B1_TENANT_RECIPIENT_BACKEND`.

Recipient management entitlement: not currently defined.

Duplicate tenant recipient authorization review: PASS.
