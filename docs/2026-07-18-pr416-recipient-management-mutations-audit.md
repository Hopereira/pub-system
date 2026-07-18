# Auditoria  Gestão mutável de destinatários

Data: 2026-07-18

Escopo auditado: PR416, antes de implementação frontend.

Atualização PR416A: a lacuna de contrato para revogação de `PRIMARY_OWNER` foi confirmada e corrigida no backend sem criar endpoint paralelo.

## Auditoria complementar PR416A

- Enum real: `TenantNotificationRecipientRole` contém `PRIMARY_OWNER`, `BILLING_CONTACT`, `SECURITY_CONTACT`.
- DTO de revogação anterior: `RevokeLifecycleNotificationRecipientDto.expectedRole` aceitava apenas `BILLING_CONTACT | SECURITY_CONTACT`.
- Service de revogação: `TenantLifecycleNotificationRecipientManagementService.revokeRecipient`.
- Bloqueio encontrado: validação `@IsIn` e tipo TypeScript do DTO; o service genérico já suportava comparar role real com `expectedRole`.
- Histórico: revogação atualiza `is_active=false`, `revoked_at`, `revoked_by`; não apaga registro.
- Timeline: `tenant_notification_recipient_revoked` via `timeline(...)`, com `source='TENANT_RECIPIENT_MANAGEMENT'`.
- Auditoria: `auditBestEffort('RECIPIENT_REVOKED', ...)` preservado.
- Actor: controller passa `cargo` e o service rejeita mutação direta sem `SUPER_ADMIN`.
- Idempotência: `runIdempotent('REVOKE_RECIPIENT', input, actor, ...)` salva snapshot e fingerprint canônico sem a chave bruta.
- Validação PostgreSQL PR416A: concorrência revelou deadlock quando a operação idempotente era inserida antes do lock do tenant; corrigido para bloquear tenant antes do insert idempotente.
- Assignment já revogado: retorna `REVOKED` de forma determinística sem nova alteração efetiva.
- Role divergente: erro real reaproveitado `RECIPIENT_TENANT_MISMATCH`.
- Management-state posterior: lê apenas assignments ativos; com zero owners retorna `primaryOwners: []` e `currentPrimaryOwnerAssignmentId: null`, com readiness calculado pelo resolver.
- Readiness sem primary owner: regra existente retorna `PRIMARY_OWNER_NOT_DEFINED` / `NOT_CONFIGURED`.
- Constraints/locks: tenant lock `FOR UPDATE`, assignment lock `FOR UPDATE`, índice de unicidade de primary owner ativo preserva 0..1.

## Endpoints existentes

Base controller: `backend/src/common/tenant/controllers/super-admin-entitlement.controller.ts`

Controller base path: `/super-admin/entitlements`

| Operação | Método | Endpoint | DTO | Resposta | Idempotência | Erros |
|---|---|---|---|---|---|---|
| Definir primary owner | POST | `/super-admin/entitlements/lifecycle-notifications/recipients/primary-owner/transfer` | `TransferPrimaryOwnerDto` com `expectedCurrentOwnerAssignmentId: null` ou omitido e `confirmation: 'TRANSFER_PRIMARY_OWNER'` | `PrimaryOwnerTransferResult` | body `idempotencyKey` | `TENANT_NOT_FOUND`, `RECIPIENT_TENANT_MISMATCH`, `RECIPIENT_INACTIVE`, `RECIPIENT_EMAIL_MISSING`, `RECIPIENT_EMAIL_INVALID`, `RECIPIENT_ROLE_NOT_ALLOWED`, `PRIMARY_OWNER_TRANSFER_CONFIRMATION_REQUIRED`, `PRIMARY_OWNER_EXPECTATION_MISMATCH`, `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST` |
| Transferir primary owner | POST | `/super-admin/entitlements/lifecycle-notifications/recipients/primary-owner/transfer` | `TransferPrimaryOwnerDto` | `PrimaryOwnerTransferResult` | body `idempotencyKey` | `TENANT_NOT_FOUND`, `RECIPIENT_TENANT_MISMATCH`, `RECIPIENT_INACTIVE`, `RECIPIENT_EMAIL_MISSING`, `RECIPIENT_EMAIL_INVALID`, `RECIPIENT_ROLE_NOT_ALLOWED`, `PRIMARY_OWNER_TRANSFER_CONFIRMATION_REQUIRED`, `PRIMARY_OWNER_EXPECTATION_MISMATCH`, `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST` |
| Adicionar billing contact | POST | `/super-admin/entitlements/lifecycle-notifications/recipients` | `AssignLifecycleNotificationRecipientDto` com `role: 'BILLING_CONTACT'` | `RecipientMutationResult` | body `idempotencyKey` | `TENANT_NOT_FOUND`, `RECIPIENT_TENANT_MISMATCH`, `RECIPIENT_INACTIVE`, `RECIPIENT_EMAIL_MISSING`, `RECIPIENT_EMAIL_INVALID`, `RECIPIENT_ROLE_NOT_ALLOWED`, `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST` |
| Adicionar security contact | POST | `/super-admin/entitlements/lifecycle-notifications/recipients` | `AssignLifecycleNotificationRecipientDto` com `role: 'SECURITY_CONTACT'` | `RecipientMutationResult` | body `idempotencyKey` | `TENANT_NOT_FOUND`, `RECIPIENT_TENANT_MISMATCH`, `RECIPIENT_INACTIVE`, `RECIPIENT_EMAIL_MISSING`, `RECIPIENT_EMAIL_INVALID`, `RECIPIENT_ROLE_NOT_ALLOWED`, `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST` |
| Revogar assignment | POST | `/super-admin/entitlements/lifecycle-notifications/recipients/revoke` | `RevokeLifecycleNotificationRecipientDto` | `RecipientMutationResult` | body `idempotencyKey` | `TENANT_NOT_FOUND`, `RECIPIENT_ASSIGNMENT_NOT_FOUND`, `RECIPIENT_TENANT_MISMATCH`, `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST` |

Lacuna PR416 original: `RevokeLifecycleNotificationRecipientDto.expectedRole` aceitava apenas `BILLING_CONTACT` e `SECURITY_CONTACT`.

Status PR416A: corrigido para aceitar também `PRIMARY_OWNER` no mesmo endpoint de revogação.

## DTOs e contratos

Arquivo: `backend/src/common/tenant/dto/tenant-lifecycle-notification-recipient-management.dto.ts`

- `AssignLifecycleNotificationRecipientDto`
  - `tenantId: uuid`
  - `funcionarioId: uuid`
  - `role: 'BILLING_CONTACT' | 'SECURITY_CONTACT'`
  - `idempotencyKey: string`, tamanho 1..128
- `RevokeLifecycleNotificationRecipientDto`
  - `tenantId: uuid`
  - `recipientAssignmentId: uuid`
  - `expectedRole: 'BILLING_CONTACT' | 'SECURITY_CONTACT'`
  - `idempotencyKey: string`, tamanho 1..128
- `TransferPrimaryOwnerDto`
  - `tenantId: uuid`
  - `newFuncionarioId: uuid`
  - `expectedCurrentOwnerAssignmentId?: uuid | null`
  - `confirmation: 'TRANSFER_PRIMARY_OWNER'`
  - `idempotencyKey: string`, tamanho 1..128
- `RecipientManagementStateQuery`
  - `tenantId: uuid`

Arquivo frontend read model: `frontend/src/services/superAdminService.ts`

- `lifecycleNotificationRecipientManagementStateSchema` valida `tenantId`, `readiness`, `assignments` e `eligibleCandidates`.
- Assignments resolvidos expõem `display.name`, `display.emailMasked`, `display.cargo`, `display.status`.
- Assignments órfãos expõem `display.name/cargo/status` como `null`; o schema rejeita `emailMasked` em órfão.

## Operações transacionais

Arquivo: `backend/src/common/tenant/services/tenant-lifecycle-notification-recipient-management.service.ts`

- `assignRecipient`
  - Permite apenas `BILLING_CONTACT` e `SECURITY_CONTACT`.
  - Executa `lockTenant`.
  - Valida funcionário e elegibilidade.
  - Reativa assignment histórico para mesmo tenant/role/funcionário ou insere novo.
  - Não duplica assignment ativo para o mesmo tenant/role/funcionário.
- `transferPrimaryOwner`
  - Exige `confirmation: 'TRANSFER_PRIMARY_OWNER'`.
  - Executa `lockTenant`.
  - Valida novo funcionário para `PRIMARY_OWNER`.
  - Bloqueia owners ativos com `FOR UPDATE`.
  - Se `expectedCurrentOwnerAssignmentId` divergir do owner atual, retorna conflito.
  - Revoga owner atual e cria/reativa o novo owner na mesma transação.
  - Se o novo funcionário já é o owner atual, retorna `TRANSFERRED` sem alteração.
- `revokeRecipient`
  - Rejeita actor sem `cargo: 'SUPER_ADMIN'`.
  - Executa `lockTenant`.
  - Busca assignment por `id` e `tenant_id` com `FOR UPDATE`.
  - Se inativo, retorna `REVOKED` sem nova alteração; comportamento idempotente por estado.
  - PR416A: aceita `expectedRole` para `PRIMARY_OWNER`, `BILLING_CONTACT` e `SECURITY_CONTACT`.

## Idempotência

Implementação: `runIdempotent`.

- A chave é enviada no body como `idempotencyKey`.
- Hash SHA-256 da chave é persistido; a chave bruta não é gravada.
- Escopo de unicidade: `(actor_id, operation, idempotency_key_hash)`.
- Fingerprint canônico ignora `idempotencyKey` e inclui `operation` + payload.
- Mesma chave, mesma operação e mesmo payload retorna `result_snapshot`.
- Mesma chave, mesma operação e payload diferente retorna `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST`.
- A mesma chave pode colidir entre operações diferentes sem conflito por causa do campo `operation`; o frontend ainda deve gerar nova chave por intenção.

## Concorrência

- `lockTenant` faz `SELECT id FROM tenants WHERE id=$1 FOR UPDATE`.
- Assign/revoke bloqueiam linhas relevantes com `FOR UPDATE`.
- Transfer bloqueia todos os active primary owners do tenant com `FOR UPDATE`.
- Conflito explícito de expectativa: `PRIMARY_OWNER_EXPECTATION_MISMATCH`.
- Constraint/migration existente preserva unicidade de primary owner ativo: índice `ux_tlnr_active_primary_owner` criado na fundação anterior.
- A operação de transfer é atômica: revoga anterior e cria/reativa novo na mesma transação.
- Teste de integração cobre concorrência de transfer e rollback após revogação parcial.

## Auditoria e timeline

Timeline:

- Tabela: `tenant_timeline_events`
- Source: `TENANT_RECIPIENT_MANAGEMENT`
- `source_id`: id da operação idempotente
- `request_id`: requestId recebido no request
- Eventos:
  - `tenant_notification_recipient_assigned`
  - `tenant_notification_recipient_revoked`
  - `tenant_primary_owner_transferred`
- Índice único: `(source, source_id)` quando `source = 'TENANT_RECIPIENT_MANAGEMENT'`.

Auditoria:

- `auditBestEffort` chama `AuditService.log`.
- `entityName`: `tenant_lifecycle_notification_recipient`
- `source`: `SUPER_ADMIN`
- `newData` inclui `operation`, `role` e `assignmentId`.

## Componentes frontend reutilizáveis

- `RecipientManagementSection`: aba read-only existente a ser estendida.
- `TenantDetailsModal`: renderiza a aba `Destinatários` e passa `tenant.id`.
- `Button`: `frontend/src/components/ui/button`.
- `Card`: `frontend/src/components/ui/card`.
- `Badge`: `frontend/src/components/ui/badge`.
- `Skeleton`: `frontend/src/components/ui/skeleton`.
- `AlertDialog`: existente em `frontend/src/components/ui/alert-dialog` e usado em fluxos destrutivos como `EventoDeleteAlert` e mídia órfã.
- `Alert`: existente em `frontend/src/components/ui/alert`.
- `Select`: existente em `frontend/src/components/ui/select`.
- `toast`: padrão atual via `sonner`.
- Ícones/loading: `lucide-react`, padrão já usado com `RefreshCw`, `AlertTriangle`.

## Serviços e tipos reutilizáveis

- `superAdminService`: deve ser estendido; não criar novo cliente HTTP.
- `api`: cliente HTTP existente usado por `superAdminService`.
- Tipos Zod do management-state já existem em `frontend/src/services/superAdminService.ts`.
- Testes existentes:
  - `frontend/src/services/__tests__/superAdminService.test.ts`
  - `frontend/src/components/super-admin/RecipientManagementSection.test.tsx`
  - `backend/src/common/tenant/controllers/super-admin-entitlement.controller.spec.ts`
  - `backend/src/common/tenant/services/tenant-lifecycle-notification-recipient-management.service.spec.ts`
  - `backend/test/integration/tenant-lifecycle-notification-recipient-management.postgres.spec.ts`

## Duplicações encontradas

- Não há implementação frontend mutável existente para recipient management.
- A busca por `assignPrimaryOwner`, `transferPrimaryOwner`, `revokeAssignment`, `billingContact`, `securityContact`, `idempotency`, `confirmation modal`, `recipient management`, `management-state` encontrou:
  - backend transacional já existente;
  - read model frontend já existente;
  - padrões genéricos de confirmação/toast/select/loading já existentes;
  - nenhum serviço frontend mutável duplicado para esses endpoints.

Duplicate recipient mutation implementation review: PASS para PR416A; endpoint e fluxo genérico existentes foram reutilizados.

## Lacunas reais

Resolvida no PR416A:

- Revogação de `PRIMARY_OWNER` não existia no contrato backend; o DTO foi estendido para `PRIMARY_OWNER | BILLING_CONTACT | SECURITY_CONTACT`.

Não bloqueante, mas relevante:

- Não existe endpoint separado `assignPrimaryOwner`; definir owner pode ser modelado com `transferPrimaryOwner` quando não há owner atual, usando `expectedCurrentOwnerAssignmentId: null`.
- O backend retorna `TRANSFERRED` quando o novo owner é o mesmo funcionário atual; a UI deve bloquear esse caso antes do submit.
- `revokeRecipient` é idempotente por estado para assignment já inativo, sem erro específico `ASSIGNMENT_ALREADY_REVOKED`.
- Os nomes reais dos erros divergem dos exemplos do pedido:
  - real: `RECIPIENT_ASSIGNMENT_NOT_FOUND`, não `ASSIGNMENT_NOT_FOUND`;
  - real: `PRIMARY_OWNER_EXPECTATION_MISMATCH`, não `PRIMARY_OWNER_CONFLICT`;
  - real: `RECIPIENT_*`, não `CANDIDATE_NOT_ELIGIBLE`;
  - real: `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST`, não `IDEMPOTENCY_CONFLICT`.

## Arquivos prováveis

Se a lacuna de backend for resolvida ou o escopo remover revogação de primary owner:

- `frontend/src/services/superAdminService.ts`
- `frontend/src/services/__tests__/superAdminService.test.ts`
- `frontend/src/components/super-admin/RecipientManagementSection.tsx`
- `frontend/src/components/super-admin/RecipientManagementSection.test.tsx`
- `docs/2026-07-18-pr416-recipient-management-mutations-implementation.md`
- `docs/sessions/2026-07-18/RELATORIO_SESSAO_PR416_RECIPIENT_MUTATIONS.md`

Arquivos backend auditados, mas não alterados:

- `backend/src/common/tenant/controllers/super-admin-entitlement.controller.ts`
- `backend/src/common/tenant/dto/tenant-lifecycle-notification-recipient-management.dto.ts`
- `backend/src/common/tenant/services/tenant-lifecycle-notification-recipient-management.service.ts`
- `backend/src/common/tenant/services/tenant-lifecycle-notification-recipient-eligibility.policy.ts`
- `backend/src/database/migrations/1752200000000-AddTenantLifecycleNotificationRecipientManagement.ts`

## Plano mínimo

Bloqueado agora. Plano mínimo após decisão de escopo:

1. Se revogação de primary owner continuar obrigatória, primeiro adicionar/confirmar contrato backend explícito para essa operação em PR próprio ou autorização explícita.
2. Se revogação de primary owner sair do PR416, implementar apenas:
   - define/transfer primary owner via endpoint de transfer;
   - add billing/security via endpoint de assign;
   - revoke billing/security via endpoint de revoke.
3. Estender `superAdminService` com schemas Zod de request/response mínimos.
4. Estender `RecipientManagementSection` com um modal reutilizável para assign/transfer/revoke.
5. Gerar idempotency key por intenção de usuário e reutilizar só no retry da mesma intenção.
6. Após sucesso, executar novo GET de `management-state` e reconciliar pela resposta.
7. Não aplicar estado final por otimismo local.

## Riscos e mitigação

- Risco: UI prometer revogação de primary owner sem backend suportar. Mitigação: bloquear implementação até contrato existir ou escopo ser reduzido.
- Risco: concorrência entre modal aberto e read model alterado. Mitigação: enviar `expectedCurrentOwnerAssignmentId` no transfer, tratar 409 com refetch obrigatório.
- Risco: PII em UI/testes/docs. Mitigação: usar apenas `display.emailMasked`, nunca reconstruir e-mail/CPF/telefone.
- Risco: duplicar regra de elegibilidade no frontend. Mitigação: usar somente `eligibleCandidates` retornado pelo backend.
- Risco: idempotency key reaproveitada entre intenções. Mitigação: chave criada por abertura/confirmação de intenção; retry preserva a mesma chave.
- Risco: envio acidental de e-mail/outbox. Mitigação: PR frontend não deve tocar serviços de e-mail/outbox.
