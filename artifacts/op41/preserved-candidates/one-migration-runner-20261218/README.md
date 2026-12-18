# Preserved one-migration runner

Source C: `artifacts/op41/recovery/post-forward-migration-pg17/run-one-migration.cjs`.
Source SHA-256: `B9300FBE9A26DB9DE159C2BC758457A6A3CF31E02E0C41F0B966FA8AF4B52EE4`. Preserved byte-for-byte.

**This is a migration executor. Preserving it does not authorize running it.** It connects only to `127.0.0.1` with caller-supplied port, database name, and migration module; operation is `up` by default or `down` to exercise forward-only refusal. It can modify database schema/state. The source specifies no password and contains no credential literals, personal data, dump, or machine-specific path.

It was not executed. Do not run it against production, shared, valuable, or ordinary development databases. Any future use requires separate owner authorization, full review of the migration module, and a disposable local PostgreSQL database with verified isolation and cleanup. TypeORM, ts-node, and the selected migration module are external dependencies.

Status: PRESERVED REMOTELY — CERTIFICATION PENDING. This artifact is preservation only and carries no execution permission or release certification.
