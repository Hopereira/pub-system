# OP41 preserved source snapshot — tenant recovery admission pool

State: PRESERVED REMOTELY — CERTIFICATION PENDING
Source repository: Hopereira/pub-system
Source branch: op41/mp-checkout-ambiguous-transport-fix
Source HEAD at capture: ad323d119004340dbc10eb5444a8de25853cda39
Origin commit: 18d5d9305e5ad7bb5f14f09fc7e2b21e2584832f
Original path: backend/src/modulos/tenant-recovery/tenant-recovery-admission-data-source.ts
Original Git blob: 88d44eaa774155b87f9c5dc3273bb2f5bfbdd031

The GitHub main baseline `73433a65186826448fc8031218da5a6c1022ae4e` does not contain the original source path. Exact changed-filename comparison for #556–#638 found no PR covering this original path. This artifact preserves the source under artifacts/ and does not integrate it into main.

The component creates a separate bounded TypeORM PostgreSQL pool for long-lived recovery admission leases, disables migrations/subscribers/synchronize on that pool, and disposes it on module shutdown. The main-pool configuration is inherited and max connections is set to 8. It is a dependency for the preserved recovery maintenance coordinator candidate (#638) and is not independently wired into main by this snapshot.

Focused static review found no credentials, personal data, email literals, or machine-specific paths. No tests, builds, runtime, migration, merge, or deployment were run. Certification of runtime role permissions, pool sizing under load, admission fencing and recovery behavior remains pending.

Snapshot SHA-256: 5C0B8E34F982440384A3C02DEBE157835A2906304DF5B62FEBD3B3981A629BA8 (source and snapshot match).
