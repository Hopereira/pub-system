# OP41 medalha read paths tenant-bound

Candidate base: `91cb90e2035749f837c016e80e245007083e0ccc`.

## Scope and caller map

The only direct runtime callers of `getMedalhasGarcom` and `getProgressoMedalhas` are the corresponding `MedalhaController` routes. Those routes require `ADMIN`, `GERENTE`, or `GARCOM`; `SUPER_ADMIN` is not an allowed global caller. The controller forwards `req.user.tenantId`. Service reads execute in one QueryRunner transaction with transaction-local `app.current_tenant_id`, require an employee row matching both employee ID and tenant ID, and add explicit tenant predicates to `medalhas_garcons`, `medalhas`, and `itens_pedido`.

The award-list response preserves medalha ID, display fields, award timestamp, metadata, and ordering. Progress retains the existing response shape and ordering.

## RLS boundary

The historical RLS migration names `medalhas_garcom` (singular), while the entity and runtime table are `medalhas_garcons` (plural); its policy also permits missing/empty context. A targeted `rg` found additional generic access paths in tenant deletion and tenant recovery registry. This unit does not add a strict policy or claim RLS certification; those administrative paths need a separate privilege/context map before a FORCE/RESTRICTIVE policy can be safe.

## Validation status

Focused specs cover tenant forwarding, missing tenant rejection, employee/tenant ownership, and the three explicit tenant query predicates. Static `git diff --check` is the planned check. No PostgreSQL/Docker run or dependency install is in scope.
