# Preserved Gate 7 query runner proof harness

Source C: `artifacts/op41/gate7-queryrunner-proof-20261214/queryrunner-proof.cjs`.
Source SHA-256: `41F940823610BA25B160F088DFE6A4995936654E24EBFCE52395399DF4E431D1`. The staged file must remain byte-identical. It contains synthetic tenant labels and rows only; static review found no credentials, personal data, dump payload, or local absolute path.

Execution caveat: this harness connects to `127.0.0.1:55491`, expects PostgreSQL 17.9 and TypeORM in the current working tree, then creates two roles and `public.op41_gate7_rows`, configures RLS, and inserts synthetic rows. It performs no cleanup of those persistent objects. It was not executed during preservation. Do not run against any shared or valuable database; target isolation, cleanup, and dependencies require independent review.

Status: PRESERVED REMOTELY — CERTIFICATION PENDING. This artifact is not a current runtime or release certification.
