# Auditoria - PR 416B1 backend tenant-scoped de destinatarios

## Regra confirmada

SUPER_ADMIN visualiza e altera qualquer tenant por endpoints `/super-admin/...` com `tenantId` explicito.

ADMIN visualiza e altera recipients do proprio tenant. O `tenantId` deve vir do contexto autenticado.

GERENTE visualiza e altera recipients do proprio tenant.

Correcao pre-commit em 2026-07-18: a decisao anterior de GERENTE somente leitura foi substituida pela regra de produto. Gestao de recipients nao e excecao estrutural reservada ao dono.

Demais cargos nao acessam o modulo tenant-scoped.

## Service atual

Service: `TenantLifecycleNotificationRecipientManagementService`.

Metodos compartilhaveis:

| Metodo | Recebe tenantId | Recebe actor | Reutilizavel |
|---|---:|---:|---:|
| `assignRecipient` | sim | sim | sim |
| `revokeRecipient` | sim | sim | sim |
| `transferPrimaryOwner` | sim | sim | sim |

O service ja concentrava idempotencia, lock por tenant, elegibilidade, historico, timeline e auditoria. O acoplamento principal era a validacao interna fixa de `SUPER_ADMIN` e valores fixos de ator/origem.

## Actor e source antes

Actor atual: recebido pelo controller Super Admin com `id`, `cargo` e `requestId`.

Actor type atual: timeline gravava `SUPER_ADMIN`.

Source atual: auditoria usava `SUPER_ADMIN`; timeline persistia `TENANT_RECIPIENT_MANAGEMENT`.

Request/correlation: `requestId` vinha do request e era gravado na timeline/auditoria quando presente.

## Acoplamento a Super Admin

Existia acoplamento no service por `assertSuperAdmin(actor)`. Os controllers Super Admin permaneciam responsaveis por receber `tenantId` explicito e chamar o mesmo service.

## TenantContext

O tenant-scoped deve usar `TenantContextService.getTenantId()`. Nao deve aceitar `tenantId` de body ou query.

## DTOs

DTOs Super Admin contem `tenantId`.

DTOs tenant-scoped precisam omitir `tenantId`:

| DTO | Campo tenantId |
|---|---:|
| `TenantAssignLifecycleNotificationRecipientDto` | nao |
| `TenantRevokeLifecycleNotificationRecipientDto` | nao |
| `TenantTransferPrimaryOwnerDto` | nao |

Com `ValidationPipe` e `forbidNonWhitelisted`, `tenantId` no body deve ser rejeitado.

## Auditoria

A auditoria existente grava entidade, tenant, ator, requestId e resumo da operacao. Nao registra idempotency key, fingerprint, JWT ou payload bruto.

## Timeline

A timeline usa `source='TENANT_RECIPIENT_MANAGEMENT'` como source tecnico para unicidade por `source/source_id`. A diferenciacao do ator deve ocorrer por `actor_type` e pelo metadata `source`.

## Idempotencia

Escopo persistido atual: `actor_id + operation + idempotency_key_hash`.

Fingerprint atual: payload canonico da operacao sem `idempotencyKey`; inclui `tenantId`.

Comportamento:

| Caso | Resultado esperado |
|---|---|
| mesma key e mesmo payload | replay |
| mesma key e payload diferente | conflito |
| mesma key usada por outro actor | nao colide |
| mesma key por Super Admin e ADMIN tenant com actors diferentes | nao colide |
| mesma key, mesmo actor, outro tenant | conflito pelo escopo atual do indice se a key/operation repetir |

## Concorrencia

Lock atual: `SELECT id FROM tenants WHERE id=$1 FOR UPDATE`.

O lock continua tenant-scoped. Concorrencia entre ADMIN e SUPER_ADMIN no mesmo tenant deve serializar. Tenants diferentes nao compartilham lock global.

## Tenant suspenso/cancelado

A entidade `Tenant` usa status como `ATIVO`, `TRIAL`, `SUSPENSO` e `INATIVO`, alem de `deletedAt`. Nao foi encontrada politica especifica de recipients para `CANCELLED`/`DELETED`.

Este PR preserva o comportamento existente: o service exige que o tenant exista e confia nas guards/contexto existentes para bloqueios gerais. Nao cria regra nova para tenant suspenso/cancelado.

## Contratos de resposta

Os contratos existentes de mutation retornam status, `tenantId`, assignment/owner ids e readiness. O read model `management-state` deve permanecer o mesmo builder/servico de observabilidade.

## Validacao PostgreSQL final

Ambiente descartavel:

| Item | Valor |
|---|---|
| container | `pub-postgres-pr416b1-test` |
| database | `pubsystem_pr416b1_test` |
| host | `127.0.0.1` |
| porta | `60312` |
| `NODE_ENV` | `test` |
| `DATABASE_URL` | ausente |

Prova de seguranca:

- host local;
- database contem `_test`;
- guard `assertSafeTestDatabase` aceitou o ambiente;
- nenhuma producao, homologacao, VM Oracle ou banco compartilhado foi usado.

Schema do banco descartavel:

- schema sincronizado via TypeORM CLI apenas no container descartavel;
- extension `pgcrypto` habilitada apenas no container descartavel para asserts SQL com `digest()`;
- migration `AddTenantLifecycleNotificationRecipientManagement1752200000000` executada pela propria suite.

Resultado:

- `test/integration/tenant-lifecycle-notification-recipient-management.postgres.spec.ts`: 9 testes passaram.
- residuos relevantes apos a suite: `tenants=0`, `funcionarios=0`, `recipients=0`, `operations=0`, `timeline=0`, `outbox=0`.

Idempotencia cross-tenant:

| Caso | Resultado |
|---|---|
| mesmo actor, mesma operation, mesma key, tenant A depois tenant B | conflito de fingerprint |
| mutacao no tenant B nesse caso | nao |
| replay de snapshot do tenant A para tenant B | nao |
| actors diferentes, mesma key, tenants diferentes | permitido sem colisao |

Classificacao: `SAFE_CONSERVATIVE_CONFLICT`.

## Possibilidade de reutilizacao

Reutilizacao confirmada: o service transacional pode ser compartilhado com contexto de ator explicito, sem duplicar regra de assign, revoke, transfer, idempotencia, lock, timeline, auditoria ou elegibilidade.

Status final: `READY_FOR_PR_416B1_TENANT_RECIPIENT_BACKEND`.

## Correcao pre-commit - permissoes do GERENTE

Matriz factual revisada:

| Operacao | ADMIN | GERENTE | Feature/entitlement | Protecao backend |
|---|---:|---:|---|---|
| Alterar Empresa | sim | nao | regra estrutural existente | modulo Empresa |
| Alterar slug/URL | sim | nao | regra estrutural existente | Empresa/slug |
| Exportar dados | sim | nao | exportacao tenant | tenant-settings |
| Alterar plano | sim | nao | planos/assinatura | plan/payment |
| Criar ambiente | sim | nao | regra estrutural existente | Ambiente |
| Ver destinatarios | sim | sim | recipient management entitlement nao definido | `@Roles(Cargo.ADMIN, Cargo.GERENTE)` |
| Gerir destinatarios | sim | sim | recipient management entitlement nao definido | `@Roles(Cargo.ADMIN, Cargo.GERENTE)` |

`ROLES_GERENCIAIS`: nao foi usado neste PR; o controller usa explicitamente `Cargo.ADMIN, Cargo.GERENTE`.

`actorType`: representa categoria administrativa tenant-scoped, nao cargo literal. O modelo atual persiste `actorId` e `actor_type`; nao foi adicionada PII.

Duplicate tenant recipient authorization review: PASS.
