# Implementação  Revogação de primary owner

## Lacuna confirmada

O endpoint existente de revogação já delegava para o fluxo transacional genérico, mas o DTO rejeitava `expectedRole: 'PRIMARY_OWNER'`.

## Contrato anterior

`POST /super-admin/entitlements/lifecycle-notifications/recipients/revoke` aceitava:

- `tenantId`
- `recipientAssignmentId`
- `expectedRole: 'BILLING_CONTACT' | 'SECURITY_CONTACT'`
- `idempotencyKey`

## Correção aplicada

`RevokeLifecycleNotificationRecipientDto.expectedRole` agora aceita:

- `PRIMARY_OWNER`
- `BILLING_CONTACT`
- `SECURITY_CONTACT`

O tipo `RevokeRecipientInput` e o resultado de revogação foram ajustados para representar os três papéis.

O actor transacional agora carrega `cargo` e o service rejeita chamada direta que não seja `SUPER_ADMIN`.

Código novo justificado: `SUPER_ADMIN_REQUIRED`. Foi criado apenas para a barreira direta do service porque os códigos existentes cobrem domínio/idempotência/assignment, não autorização de actor fora do controller.

Correção complementar da validação PostgreSQL: `runIdempotent` agora bloqueia o tenant antes de inserir a linha de operação idempotente. A primeira execução real em PostgreSQL de teste revelou deadlock entre FK key-share da operação e `FOR UPDATE` posterior do tenant em revogações/transferências concorrentes. O lock antecipado preserva o fluxo genérico e elimina a inversão de lock.

## Reutilização do endpoint existente

Nenhum endpoint novo foi criado. O endpoint reutilizado é:

`POST /super-admin/entitlements/lifecycle-notifications/recipients/revoke`

## Transação e locks

O service existente continua usando:

- transação TypeORM;
- lock do tenant com `FOR UPDATE` antes do insert idempotente e novamente dentro da mutação, sem endpoint novo;
- lock do assignment por `id` e `tenant_id` com `FOR UPDATE`.

## Idempotência

Preservada via `runIdempotent('REVOKE_RECIPIENT', ...)`.

- A chave vem no body.
- A chave bruta não é persistida.
- O fingerprint ignora `idempotencyKey`.
- Mesmo payload e mesma chave retornam replay.
- Payload diferente com mesma chave retorna `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST`.

## Concorrência

Coberto por teste PostgreSQL:

- duas revogações concorrentes do mesmo owner terminam com zero owners ativos;
- só uma timeline efetiva de revogação é gravada;
- owner transferido antes da revogação não remove o owner substituto.

## Histórico

O registro é preservado. A revogação marca:

- `is_active=false`;
- `revoked_at`;
- `revoked_by`.

Não há hard delete.

## Timeline

Preservada com evento `tenant_notification_recipient_revoked` e source `TENANT_RECIPIENT_MANAGEMENT`.

## Auditoria

Preservada via `AuditService.log` best-effort. O teste verifica ausência de PII no payload auditado.

## Compatibilidade

Billing e security continuam usando o mesmo endpoint e contrato anterior.

## Testes

Cobertura adicionada/ajustada:

- contrato HTTP aceita revoke de `PRIMARY_OWNER`;
- contrato HTTP rejeita body inválido;
- revoga primary owner ativo;
- deixa zero primary owners ativos;
- preserva histórico;
- preenche campos de revogação;
- cria timeline;
- registra auditoria sem PII;
- replay idempotente;
- payload divergente falha;
- assignment já revogado retorna deterministicamente;
- assignment inexistente;
- assignment de outro tenant;
- role divergente;
- concorrência;
- owner transferido antes da revogação;
- billing/security permanecem cobertos pelo teste existente.

## Validações

- PostgreSQL de teste: container descartável `pub-postgres-pr416a-test`, host `127.0.0.1`, database `pubsystem_pr416a_test`; `DATABASE_URL` removido do ambiente.
- Prova não produção: database contém `_test`, host local permitido pelo guard, `NODE_ENV=test`, consulta read-only retornou `current_database() = pubsystem_pr416a_test` e `inet_server_addr() = 127.0.0.1`.
- Setup DB: `synchronize` somente das entidades de integração e tabela mínima `funcionarios`; a suíte executou a migration `AddTenantLifecycleNotificationRecipientManagement1752200000000`.
- Teardown: a suíte deixou `0` registros em `tenants`, `funcionarios`, `tenant_lifecycle_notification_recipients`, `tenant_lifecycle_notification_recipient_operations`, `tenant_timeline_events` e `tenant_lifecycle_notification_outbox`.
- Limpeza: container descartável `pub-postgres-pr416a-test` removido. Nenhum volume nomeado foi criado; não foi executado prune de volumes porque havia muitos volumes órfãos preexistentes não identificáveis com segurança.
- `npm --prefix backend run test:integration:postgres -- --runTestsByPath test/integration/tenant-lifecycle-notification-recipient-management.postgres.spec.ts`: PASS, 5 testes.
- `npm --prefix backend test -- src/common/tenant/controllers/super-admin-entitlement.controller.spec.ts src/common/tenant/services/tenant-lifecycle-notification-recipient-management.service.spec.ts`: PASS, 46 testes.
- `npx --prefix backend tsc --noEmit`: não aplicável nesta estrutura; imprimiu help.
- Equivalente factual `npx tsc --noEmit` dentro de `backend`: PASS.
- `npm --prefix backend run lint`: PASS com warnings preexistentes de unused vars.
- `npm --prefix backend run build`: PASS.
- `graphify update .`: executado após mudança de código.
- Status: `READY_FOR_PR_PRIMARY_OWNER_REVOCATION`.

## Fora de escopo

Não foi implementado:

- UI;
- botão;
- modal;
- alteração em `RecipientManagementSection`;
- e-mail;
- outbox;
- fila;
- cron;
- templates;
- migration;
- nova entidade;
- alteração da política 0..1;
- autoatribuição;
- fallback para ADMIN;
- slug;
- login;
- Super Admin health.

## Próximo micro-PR

PR #416B  frontend de gestão completa de destinatários.
