# PubSystem agent entrypoint

Before planning or changing this checkout, read `docs/current/RELATORIO_OPERACIONAL_CONTINUO.md`, `docs/current/STATUS_PROJETO.md`, `.agents/README.md`, and `.agents/core/Agents.md`. Then run:

```powershell
python scripts/agent_memory.py start
```

The command checks the canonical memory structure and prints the local Git baseline. It does not replace reading the required documents. If the helper or memory file is absent or fails its check, do not claim a successful memory bootstrap; record the limitation and follow `.agents/README.md`'s rule for missing or contradictory required documents before editing.

## Session closeout

- The coordinator is the sole writer of `docs/current/RELATORIO_OPERACIONAL_CONTINUO.md` for a session. Agents return evidence separately; the coordinator verifies it before consolidation.
- Use a unique `session_id` and a sanitized JSON file with `python scripts/agent_memory.py closeout --input <path>`. Do not put credentials, tokens, production data, or personal data in the input. The helper's credential patterns are only a tripwire; the coordinator must manually review for secrets and PII.
- The helper uses a single-writer lock, rejects duplicate session IDs, and atomically replaces the report. A stale lock fails closed; investigate it rather than removing it automatically.
- Run `python scripts/agent_memory.py check` and inspect the diff. A closeout is a record, not proof of tests or release readiness.
- Update `STATUS_PROJETO.md` only when the executive state changes. Keep evidence in dated `docs/sessions/` reports and preserve historical records.
- This workflow grants no merge, deployment, production, migration, or payment authorization.
