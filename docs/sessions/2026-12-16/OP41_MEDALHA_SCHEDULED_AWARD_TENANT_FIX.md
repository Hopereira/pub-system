# OP41 medalha scheduled-award tenant fix

Candidate base: `dc56ff685de8e86c82e705b997bc9bcce2676653`.

## Scoped change

The scheduled award flow now forwards the employee's tenant ID. The shared award service rejects a missing or malformed tenant, opens a QueryRunner transaction, binds `app.current_tenant_id` locally on that connection, serializes concurrent attempts for the same tenant/employee with a transaction advisory lock, verifies the employee belongs to that tenant, and applies explicit tenant predicates to `itens_pedido`, `medalhas`, and `medalhas_garcons`. The award entity maps to the actual plural table `medalhas_garcons`. The HTTP verification route forwards authenticated `req.user.tenantId` to the same transaction path.

Focused specs cover missing context, foreign employee rejection/rollback, tenant predicates, controller forwarding, and scheduler forwarding. No database or Docker proof was run.

## RLS and schema boundary

The historical `EnableRowLevelSecurity1745520000000` migration names `medalhas_garcom` (singular), while the entity table is `medalhas_garcons` (plural). Its policy also permits empty or missing tenant context. Do not claim strict RLS certification from this change. A new FORCE/strict policy on the actual table is deferred until the other Medalha read routes (`getMedalhasGarcom` and `getProgressoMedalhas`) are moved onto transaction-local tenant context; applying it now could break those routes. No additive schema migration was created.

The entity currently declares no unique constraint on `(tenant_id, funcionario_id, medalha_id)`. The transaction advisory lock makes this shared service path idempotent for concurrent HTTP and scheduler invocations, but a database uniqueness invariant and migration compatibility proof remain open. Existing duplicate rows must be checked before adding such an index.

## Validation

`git diff --check` passed. Runtime tests, typecheck, PostgreSQL, and Docker were not run; this worktree has no `backend/node_modules`.
