# Implementação  Revogação de primary owner

## Lacuna confirmada

`RevokeLifecycleNotificationRecipientDto.expectedRole` bloqueava `PRIMARY_OWNER`.

## Contrato anterior

O endpoint de revogação existia, mas limitado a billing/security no DTO.

## Correção aplicada

O DTO e os tipos do service agora aceitam `PRIMARY_OWNER` para revogação. O service também rejeita actor que não seja `SUPER_ADMIN`.

Código novo justificado: `SUPER_ADMIN_REQUIRED`, restrito à validação direta do service.

Durante a validação PostgreSQL segura, a concorrência revelou deadlock real causado pela ordem de locks: a operação idempotente era inserida antes do `FOR UPDATE` no tenant. O `runIdempotent` foi ajustado para bloquear o tenant antes do insert idempotente.

## Reutilização do endpoint existente

Reutilizado: `POST /super-admin/entitlements/lifecycle-notifications/recipients/revoke`.

## Transação e locks

Fluxo transacional existente preservado: lock de tenant antecipado e assignment com `FOR UPDATE`.

## Idempotência

Fluxo `runIdempotent('REVOKE_RECIPIENT', ...)` preservado.

## Concorrência

Teste cobre revogações concorrentes e owner transferido antes da revogação.

## Histórico

Registro mantido com `is_active=false`, `revoked_at`, `revoked_by`.

## Timeline

Evento `tenant_notification_recipient_revoked` preservado.

## Auditoria

`AuditService.log` best-effort preservado e sem PII no teste.

## Compatibilidade

Billing/security continuam revogáveis.

## Testes

Suítes afetadas:

- `backend/src/common/tenant/controllers/super-admin-entitlement.controller.spec.ts`
- `backend/test/integration/tenant-lifecycle-notification-recipient-management.postgres.spec.ts`

## Validações

- Unit/HTTP afetados: PASS, 46 testes.
- Lint backend: PASS com warnings preexistentes.
- Build backend: PASS.
- Typecheck backend: script inexistente.
- Integração PostgreSQL afetada: PASS, 5 testes, em container descartável `pub-postgres-pr416a-test`, database `pubsystem_pr416a_test`, host `127.0.0.1`.
- Prova não produção: `NODE_ENV=test`, `DATABASE_URL` vazio, database contém `_test`, host local, guard aceitou.
- Teardown: zero registros residuais nas tabelas relevantes; container descartável removido.
- Volume: nenhum volume nomeado criado; prune amplo não executado por haver muitos volumes órfãos preexistentes não atribuíveis com segurança a esta validação.
- Typecheck: `npx --prefix backend tsc --noEmit` não aplicável; equivalente `npx tsc --noEmit` dentro de `backend` PASS.
- Graphify: atualizado.

Status: READY_FOR_PR_PRIMARY_OWNER_REVOCATION.

## Fora de escopo

Frontend, e-mail, outbox, migration, nova entidade e autoatribuição.

## Próximo micro-PR

PR #416B  frontend de gestão completa de destinatários.
