# OP44 — Cookie preferences: RLS and runtime ACL

## Decision

Authenticated cookie preferences are tenant-owned rows. Runtime reads and writes
are allowed only when `tenant_id` is non-null and matches the transaction-local
`app.current_tenant_id`. Anonymous preferences remain browser-local. The table
does not use `FORCE ROW LEVEL SECURITY`.

The reviewed runtime privilege manifest grants this table only `SELECT` and
`INSERT`, which supports the account preference endpoint's read/create flow.

## Validation path

The PostgreSQL spec creates a random database ending in `_test`, creates the
canonical table shape there, runs the RLS migration, invokes the real runtime
privilege helper, and connects with a temporary non-owner
`NOSUPERUSER NOBYPASSRLS` role. It checks tenant A/B isolation, null-tenant and
contextless denial, cross-tenant write denial, own-tenant insert, and reset of
the transaction-local tenant on the same backend connection. It drops the
temporary role and database in teardown.

Runtime PostgreSQL execution remains a CI gate. Source-level ACL unit, type,
build, and reviewer checks are not a substitute for that run.

## Release ordering

This change is based on the exact #549 candidate head `d19240de`. The UI sync
PR #659 depends on this RLS and ACL change. Merge/deploy ordering is not part
of this work item.
