# OP41 runtime role and RLS applicability map

Baseline: `496e1a2febffbbf5bb06f0fc1f745940f27afa5c` (`main` verified after PR #541). The source paths in this matrix are unchanged since `4894026dc115965bbf533367475076a2a2c31579`; #540/#541 changed frontend order display and analytics role access only. This is a static source map only; no production identity query or database operation was performed.

| Surface | Static evidence | Status / gap |
|---|---|---|
| App runtime DB identity | `backend/src/app.module.ts:231` reads `DB_USER`; `backend/src/database/data-source.ts:7,25` falls back to `POSTGRES_USER`. No runtime/migration role split or role-attribute assertion appears in these configuration paths. | **UNPROVEN** least privilege, `NOINHERIT`, `BYPASSRLS`, table/column grants, and ownership separation. CI workflow uses `DB_USER: postgres` (`.github/workflows/ci.yml:76,243`), which is test configuration, not production identity evidence. |
| RLS allowlist and entity-mapped name | `backend/src/database/migrations/1745520000000-EnableRowLevelSecurity.ts:39` lists `medalhas_garcom`; entity `backend/src/modulos/medalha/entities/medalha-garcom.entity.ts:14,17` maps non-null tenant rows to `medalhas_garcons`. | The entity-mapped table name is omitted by this historical migration’s allowlist. This is a source mapping mismatch, not a claim about the live schema. |
| Policy semantics | Same migration: `:92` enables RLS but `:96` leaves FORCE commented; `:104-121` creates a permissive policy allowing missing/empty GUC and `tenant_id IS NULL`. | **FAIL-OPEN** when context is absent; table owner can bypass without FORCE. |
| Context establishment | `tenant-rls.middleware.ts:134,149,204` uses session-level `set_config(..., false)` on the DataSource; `tenant-rls.subscriber.ts:60-80` uses `SET LOCAL` only for write events and suppresses setup failures. | Does not prove transaction-bound context for all reads/raw SQL or fail-closed handling. |
| Readiness check | `backend/scripts/rls-readiness.ts:18-24` repeats singular `medalhas_garcom`; it reports RLS enabled and `relforcerowsecurity` as ENABLED/FORCE, but accepts either value as OK. | Does not require FORCE or certify the entity-mapped table, restrictive semantics, or effective role privileges. |
| Global/admin boundaries | Hard delete keeps global notifications and incident rows while deleting only tenant associations (`tenant-deletion.service.ts:310-325`); client-error records are anonymized/detached (`:405`). Tenant recovery registry includes `MedalhaGarcom` and its table mapping (`tenant-recovery-entity.registry.ts:14,181`). | A strict policy needs explicit treatment of these authorized global/maintenance paths and runtime roles; not all callers are proven compatible. |

## Decision

No migration is safe to add from this evidence alone. A restrictive policy would require knowing effective runtime roles, RLS bypass/ownership, and the complete authorized global and recovery paths; current middleware/subscriber behavior cannot establish fail-closed context universally. Next certification input should be a sanitized effective-privilege/role matrix for the production runtime and migrator, plus a bounded caller map for each target table. Do not infer production role state from CI's `postgres` user or `.github/workflows/runtime-identity-readonly.yml`, which does not query PostgreSQL grants.

