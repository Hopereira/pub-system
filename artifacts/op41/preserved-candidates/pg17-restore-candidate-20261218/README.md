# Preserved PG17 restore candidate runner

Source C: `artifacts/op41/restore/run-pg17-restore-candidate.ps1`.
Source SHA-256: `57C36E0B1C4C29D9755B956862D2BE36757CFE29F25FC07D8C19F144FEF09C85`. No credential literals or dump payload included or detected. The email-like fixture domain is `example.test` (synthetic); two UUID fixture identifiers are preserved in source.

Historical artifact caveats: contains four absolute C: paths and dependencies on old lab/source locations. Cleanup contains a variable-target `docker stop`, not volume removal. Preserved unchanged; not executed. Do not run until source and target database, paths, fixture isolation, container identity, and cleanup ownership are independently revalidated. No dumps, logs, or backup data included.

Status: PRESERVED REMOTELY — CERTIFICATION PENDING.
