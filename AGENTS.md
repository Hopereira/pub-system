# PubSystem agent entrypoint

Before planning or changing this checkout, read `docs/current/RELATORIO_OPERACIONAL_CONTINUO.md`, `docs/current/STATUS_PROJETO.md`, `.agents/README.md`, and `.agents/core/Agents.md`. Then run:

```powershell
python scripts/agent_memory.py start
```

The command checks the canonical memory structure and prints the local Git baseline. It does not replace reading the required documents. If the helper or memory file is absent or fails its check, do not claim a successful memory bootstrap; record the limitation and follow `.agents/README.md`'s rule for missing or contradictory required documents before editing.

## Evidence reuse and bounded coordination (owner policy)

- READ_MEMORY_FIRST once per session/worktree baseline: use the canonical consolidated snapshot and linked evidence, then inspect relevant historical entries and required governance documents. Do not reload the same unchanged material for every agent or poll. Preserve the required preflight, semantic mapping, security checks and independent review.
- Before initiating work, identify capability, exact candidate SHA, existing evidence (PR/run/test/conditions), missing scope and acceptance criterion. If a previous proof remains applicable, reuse it; do not infer runtime certification from CI, static review or an open/closed issue.
- A new SHA alone is not a reason to manually rerun an unchanged proof. Evaluate the causal diff and dependencies; keep mandatory CI and merge gates intact. Manually rerun only for a relevant change, explicit uncovered criterion or invalid/unavailable evidence. Record the reason before execution.
- Before an expensive hosted/manual test, check the actual schema and fixtures, tenant/Empresa slug mapping, roles, API startup/build output, UI selectors and pinned image digests against the current candidate and previous failures. Do not rediscover an already documented cause.
- Delegate non-overlapping units to available agents, with one responsible writer per unit and bounded deliverables. Wait for completion or terminal failure rather than repeatedly querying unchanged agent status or workflow runs; use event notifications or bounded waits where available. Review the final result and only request targeted corrections.
- Report only meaningful deltas: new SHA, new evidence, changed classification, objective blocker, authorization needed and next action. Do not copy logs, repeated PASS results or full historical summaries into each checkpoint. Use one canonical shared report with unique session IDs and immutable evidence links; no parallel history or new report for routine polling.
- Prioritize existing release-critical PRs, reconcile already-integrated deltas and group compatible owner authorizations. An unrelated blocked front must not stop independent work. Do not create PRs just to restate evidence or merge without authorization.
- Preserve all prior scope and safety limits: hosted product tests as authorized, explicit one-shot run limits/no retry where applicable, no extra spend, local installations, production actions, visibility changes or real charges without separate authorization. A consumed authorization does not become valid after a commit.
- Close each capability/issue only when its actual acceptance criteria are met, with a precise evidence reference. Scope historical Gate 6/DR certification separately from new recovery gaps; do not reset a certified baseline without a demonstrated causal regression. Release GO requires applicable gates, not an empty backlog.

## Session closeout

- The coordinator is the sole writer of `docs/current/RELATORIO_OPERACIONAL_CONTINUO.md` for a session. Agents return evidence separately; the coordinator verifies it before consolidation.
- Use a unique `session_id` and a sanitized JSON file with `python scripts/agent_memory.py closeout --input <path>`. Do not put credentials, tokens, production data, or personal data in the input. The helper's credential patterns are only a tripwire; the coordinator must manually review for secrets and PII.
- The helper uses a single-writer lock, rejects duplicate session IDs, and atomically replaces the report. A stale lock fails closed; investigate it rather than removing it automatically.
- Run `python scripts/agent_memory.py check` and inspect the diff. A closeout is a record, not proof of tests or release readiness.
- Update `STATUS_PROJETO.md` only when the executive state changes. Keep evidence in dated `docs/sessions/` reports and preserve historical records.
- This workflow grants no merge, deployment, production, migration, or payment authorization.
