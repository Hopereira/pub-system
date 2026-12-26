# Preserved lab browser ACL wrapper

Source C: `artifacts/op41/lab-v2/Verify-Op41LabBrowser.ps1`.
Source SHA-256: `F7E62D6E3A086A493E4F7DE40301D57A8A3C7DB0980487DA6B20C6AFFB6A52A0`. Preserved byte-for-byte at its original repository-relative path; no machine-specific absolute path or account identifier appears in the script.

This wrapper checks that the supplied lab directory and three expected credential/config files are regular, non-reparse-point inputs under `%TEMP%\pubsystem-op41-lab-v2\op41-lab-v2-<id>`, owned by the current user, and have protected ACLs containing only current user and SYSTEM. It passes the external protected directory to `Verify-Op41LabBrowser.cjs`; credential files and runtime fixtures are not included. The wrapper expects the CJS file as a sibling at the original `artifacts/op41/lab-v2` location. Draft PR #608 preserves byte-identical CJS code only under a separate `preserved-candidates` directory, so this PR alone is not directly runnable.

The wrapper and ACL behavior were not executed; no actual credential directory ACL was inspected in this preservation task. Playwright and protected local runtime inputs remain external. Status: PRESERVED REMOTELY — CERTIFICATION PENDING.
