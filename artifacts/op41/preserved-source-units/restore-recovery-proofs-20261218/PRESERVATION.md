# OP41 tenant restore recovery proofs

Status: PRESERVED REMOTELY — CERTIFICATION PENDING.

This artifact contains the complete candidate source files from the isolated local worktree, without importing its commit history. The corresponding files are absent from GitHub main at the preservation baseline, so they are stored under this recoverable source-unit directory.

Source worktree branch: `op41/mp-checkout-ambiguous-transport-fix`
Source worktree HEAD: `ad323d119004340dbc10eb5444a8de25853cda39`
Coverage-spec change: `9dc94045` (`test(restore): expand executable matrix and failure proofs`)
Integration-spec latest path change: `6c8f89cf` (`test(restore): assert FK preservation through tenant context`)

| Original candidate path | Snapshot SHA-256 |
| --- | --- |
| `backend/src/modulos/tenant-recovery/tests/tenant-recovery-restore-coverage.spec.ts` | `B4A492CEEF03AB3287BCD3CF7F14C48214216487D3855459E74D6EA7B09DC444` |
| `backend/test/integration/tenant-recovery-restore-synthetic.postgres.spec.ts` | `7B52CC941E76A6A60A395EF086D449F747DBEE928F139EF0EC9E9EB5A099237D` |

The specs cover dependency-closed restore coverage, ambiguous commit acknowledgement and restart reconciliation, cross-tenant foreign-key rejection, and tenant-scoped fixture reads. Fixtures are synthetic; emails use the reserved `.invalid` domain. No secrets, personal data, dumps, or machine paths were found in the reviewed files.

The candidate requires the matching tenant-recovery restore implementation and PostgreSQL fixtures, which are not all present in current main. This snapshot is preservation evidence, not proof of runtime certification. Tests/build/runtime were not run; no database/backend actions were executed.
