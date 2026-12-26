# Preserved candidate migration metadata inspection

Source C: `artifacts/op41/recovery/post-forward-migration-pg17-fullapp/inspect-canonical-migrations.cjs`.
Source SHA-256: `AFFA0212B77B791CC82321690FE17F193B79BB3934A7A0D700E1F18775634571`.
Published sanitized copy SHA-256: `54B60281B4A383F61F13A74A6B2516356EBF49E2901E8A34BA6E6171D3C0A250`.

Sanitization in the published copy: replaced the former absolute C: worktree with a required `OP41_CANDIDATE_BACKEND_ROOT` environment path, and cleared the synthetic placeholder DB password. The source on C: remains unchanged. The script only calls TypeORM `buildMetadatas()`; it does not initialize a data source or run migrations. It uses port `1` as a non-connective configuration. No database data, dumps, logs, personal data, or real credentials included.

Historical limitations: requires a separately supplied backend checkout with `ts-node` and the project source files. Metadata inspection results are not runtime recovery evidence or migration certification. No script execution was performed for preservation.

Status: PRESERVED REMOTELY — CERTIFICATION PENDING.
