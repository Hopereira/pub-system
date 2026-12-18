# Preserved PG17 R38 restore candidate

Source C: `artifacts/op41/restore/run-pg17-r38-candidate.ps1`.
Source SHA-256: `26406F298BE921E4C0FE4DDA912DE6DBE025C620C436B37D98E16D6EC89D39D8`. The source contains a synthetic fixture email domain (`example.test`) and two UUID fixture identifiers. Static review found no fixed password assignment or token literal, no dump payload, and no destructive Docker prune/remove command.

Historical artifact caveats: five absolute C: path references and seven `Remove-Item` calls require target ownership and scope review before any use. Preserved unchanged; not executed. Restore target, cleanup scope, fixture isolation, dependencies, and durability remain uncertified. No dumps, logs, or backup data included.

Status: PRESERVED REMOTELY — CERTIFICATION PENDING.
