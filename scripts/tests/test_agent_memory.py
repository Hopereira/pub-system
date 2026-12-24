"""Isolated tests for the shared operational memory CLI. No network or production."""
from __future__ import annotations

from contextlib import redirect_stdout
from io import StringIO
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest import mock

SCRIPT = Path(__file__).resolve().parents[1] / "agent_memory.py"
spec = importlib.util.spec_from_file_location("agent_memory_under_test", SCRIPT)
memory = importlib.util.module_from_spec(spec)
assert spec and spec.loader
spec.loader.exec_module(memory)

FIXTURE = """# Memory
## ESTADO CONSOLIDADO
## ÚLTIMO FECHAMENTO AUTOMATIZADO
<!-- AUTO-SNAPSHOT-START -->
- Initial state
<!-- AUTO-SNAPSHOT-END -->
## HISTÓRICO DE SESSÕES
<!-- APPEND-SESSIONS-BELOW -->
"""

def sample(session_id="TEST-2026-11-21-001"):
    return {
        "session_id": session_id,
        "objective": "Test memory",
        "summary": "Validate a synthetic closeout",
        "environment": "Synthetic temporary directory",
        "result": "PARTIAL",
        "release_status": "NO_GO",
        "issues": [493],
        "agents": ["coordinator"],
        "changes": ["Docs only"],
        "decisions": [],
        "risks": ["No production operation"],
        "evidence": ["unit test synthetic evidence"],
        "tests": [{"name": "local memory test", "status": "PASS", "evidence": "this unittest"}],
        "next_steps": ["Review and commit"],
    }


class MemoryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        (self.root / "docs/current").mkdir(parents=True)
        self.report = self.root / "docs/current/RELATORIO_OPERACIONAL_CONTINUO.md"
        self.report.write_text(FIXTURE, encoding="utf-8")
        patches = [
            mock.patch.object(memory, "ROOT", self.root),
            mock.patch.object(memory, "REPORT", self.report),
            mock.patch.object(memory, "MANDATORY", [
                "docs/current/RELATORIO_OPERACIONAL_CONTINUO.md"
            ]),
        ]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)
        self.input = self.root / "session.json"

    def write_session(self, data):
        import json
        self.input.write_text(json.dumps(data), encoding="utf-8")

    def test_check_and_start(self):
        self.assertEqual(memory.inspect(), [])
        with redirect_stdout(StringIO()):
            self.assertEqual(memory.start_session(), 0)

    def test_closeout_updates_snapshot_and_appends_history(self):
        self.write_session(sample())
        with redirect_stdout(StringIO()):
            self.assertEqual(memory.closeout(self.input), 0)
        content = self.report.read_text(encoding="utf-8")
        self.assertEqual(content.count("### TEST-2026-11-21-001"), 1)
        self.assertIn("- **Resumo:** Validate a synthetic closeout", content)
        self.assertIn("[PASS] local memory test", content)
        self.assertEqual(content.count(memory.APPEND), 1)
        self.assertEqual(memory.inspect(), [])
        self.assertFalse(self.report.with_suffix(".md.lock").exists())

    def test_duplicate_session_is_rejected_without_overwriting(self):
        self.write_session(sample())
        with redirect_stdout(StringIO()):
            memory.closeout(self.input)
        previous = self.report.read_text(encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "already recorded"):
            memory.closeout(self.input)
        self.assertEqual(previous, self.report.read_text(encoding="utf-8"))

    def test_sensitive_token_is_rejected(self):
        data = sample()
        data["summary"] = "Bearer " + "abc_" * 12
        self.write_session(data)
        with self.assertRaisesRegex(ValueError, "secret"):
            memory.closeout(self.input)
        self.assertEqual(self.report.read_text(encoding="utf-8"), FIXTURE)

    def test_stale_lock_fails_closed(self):
        self.write_session(sample())
        lock = self.report.with_suffix(".md.lock")
        lock.write_text("other writer", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Memory lock exists"):
            memory.closeout(self.input)
        self.assertTrue(lock.exists())
        self.assertEqual(self.report.read_text(encoding="utf-8"), FIXTURE)

    def test_not_run_requires_reason(self):
        data = sample()
        data["tests"] = [{"name": "tenant E2E", "status": "NOT_RUN",
                          "evidence": "DB unavailable; no PASS claimed"}]
        self.write_session(data)
        with redirect_stdout(StringIO()):
            self.assertEqual(memory.closeout(self.input), 0)


if __name__ == "__main__":
    unittest.main()
