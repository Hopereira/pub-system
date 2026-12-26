# Preserved OP41 lab browser smoke harness

Source C: `artifacts/op41/lab-v2/Verify-Op41LabBrowser.cjs`.
Source SHA-256: `27964885D40FFAD7C31683C55BE31EEE6D1C543B144CFD06848FA922EEBE2221`. Preserved byte-for-byte.

The script accepts an external protected directory containing `backend.env`, `credentials.txt`, and `tenant-admin-api.txt`; none of those files or any credential fixtures are included. It rejects a symlinked directory and symlinked input files, and requires an HTTPS `localhost` origin. It contains no machine-specific absolute path or personal account identifier.

Security limitation: the script does not inspect or enforce Windows ACLs on the supplied credential directory/files. Verify those ACLs externally before any use. The browser runner performs authentication and read-only plan/payment page checks against the configured local origin. It was not executed during preservation; required Playwright/runtime services and protected inputs remain external dependencies.

Status: PRESERVED REMOTELY — CERTIFICATION PENDING.
