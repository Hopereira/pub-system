# Preserved cancellation PostgreSQL integration runner

Source C: rtifacts/op41/billing/run-isolated-cancellation-postgres.ps1.

Source SHA-256: $sha. Password material is generated per invocation through .NET RandomNumberGenerator and passed through process environment/input, not committed as literal values. No emails, dumps, or logs are included.

Historical artifact caveat: this script has hardcoded container pubsystem-op41-billing-cron-pg-20261204-b, database op41_billing_cancellation_test, role op41_billing_runner, host port 55497, and backend path C:\tmp\pubsystem-gate7-retomada-07\.worktrees\op34-billing-confirmation\backend. These values are not validated as current. Do not run as-is; preserve only. It creates/changes a database role and test database in that target and launches a PostgreSQL integration suite. No Docker/database command was executed for this preservation.

Status: PRESERVED REMOTELY — CERTIFICATION PENDING.
