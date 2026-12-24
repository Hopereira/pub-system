"""Synthetic tests for shared operational memory; no network or production."""
from __future__ import annotations

from contextlib import redirect_stdout
from io import StringIO
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock

SCRIPT = Path(__file__).resolve().parents[1] / "agent_memory.py"
spec = importlib.util.spec_from_file_location("agent_memory_under_test", SCRIPT)
memory = importlib.util.module_from_spec(spec)
assert spec and spec.loader
spec.loader.exec_module(memory)

FIXTURE = f"""# Memory
## Estado consolidado
<!-- AUTO-SNAPSHOT-START -->
- Initial state
<!-- AUTO-SNAPSHOT-END -->
## Histórico de sessões
<!-- APPEND-SESSIONS-BELOW -->
"""


def sample(session_id="TEST-2026-12-23-001"):
    return {
        "session_id": session_id,
        "objective": "Test memory",
        "summary": "Validate synthetic closeout",
        "environment": "Synthetic temporary directory",
        "result": "PARTIAL",
        "release_status": "NO_GO",
        "issues": [493],
        "agents": ["coordinator"],
        "changes": ["Docs only"],
        "decisions": [],
        "risks": ["No production operation"],
        "evidence": ["Synthetic test evidence"],
        "tests": [{"name": "memory test", "status": "PASS", "evidence": "This unittest"}],
        "next_steps": ["Review and commit"],
    }


class AgentMemoryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / "docs/current").mkdir(parents=True)
        self.report = self.root / "docs/current/RELATORIO_OPERACIONAL_CONTINUO.md"
        self.report.write_text(FIXTURE, encoding="utf-8")
        for patcher in (
            mock.patch.object(memory, "ROOT", self.root),
            mock.patch.object(memory, "REPORT", self.report),
            mock.patch.object(memory, "MANDATORY", ("docs/current/RELATORIO_OPERACIONAL_CONTINUO.md",)),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.input = self.root / "session.json"

    def write_session(self, data):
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
        self.assertEqual(content.count("### TEST-2026-12-23-001"), 1)
        self.assertIn("Validate synthetic closeout", content)
        self.assertIn("[PASS] memory test", content)
        self.assertEqual(content.count(memory.APPEND), 1)
        self.assertEqual(memory.inspect(), [])
        self.assertFalse(self.report.with_suffix(".md.lock").exists())

    def test_duplicate_session_rejected_without_overwrite(self):
        self.write_session(sample())
        with redirect_stdout(StringIO()):
            memory.closeout(self.input)
        previous = self.report.read_text(encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "already recorded"):
            memory.closeout(self.input)
        self.assertEqual(previous, self.report.read_text(encoding="utf-8"))

    def test_sensitive_value_rejected_without_write(self):
        data = sample()
        data["summary"] = "Bearer " + "a" * 32
        self.write_session(data)
        with self.assertRaisesRegex(ValueError, "credential"):
            memory.closeout(self.input)
        self.assertEqual(FIXTURE, self.report.read_text(encoding="utf-8"))

    def test_reserved_report_markers_rejected_without_write(self):
        cases = (
            ("summary", memory.START),
            ("summary", memory.END),
            ("evidence", memory.APPEND),
            ("risks", "## Estado consolidado"),
            ("next_steps", "## Histórico de sessões"),
        )
        for field, marker in cases:
            with self.subTest(field=field, marker=marker):
                self.report.write_text(FIXTURE, encoding="utf-8")
                data = sample()
                text = f"Verified {marker} is preserved"
                data[field] = text if field == "summary" else [text]
                self.write_session(data)
                with self.assertRaisesRegex(ValueError, "Expected one"):
                    memory.closeout(self.input)
                self.assertEqual(FIXTURE, self.report.read_text(encoding="utf-8"))
                self.assertEqual(memory.inspect(), [])
                self.assertFalse(self.report.with_suffix(".md.lock").exists())
                self.assertEqual([], list(self.report.parent.glob(".memory-*.tmp")))

    def test_stale_lock_fails_closed(self):
        self.write_session(sample())
        lock = self.report.with_suffix(".md.lock")
        lock.write_text("other writer", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Memory lock exists"):
            memory.closeout(self.input)
        self.assertTrue(lock.exists())
        self.assertEqual(FIXTURE, self.report.read_text(encoding="utf-8"))

    def test_not_run_requires_reason_and_is_recorded(self):
        data = sample()
        data["tests"] = [{"name": "tenant E2E", "status": "NOT_RUN", "evidence": "DB unavailable; no PASS claimed"}]
        self.write_session(data)
        with redirect_stdout(StringIO()):
            self.assertEqual(memory.closeout(self.input), 0)
        self.assertIn("[NOT_RUN] tenant E2E — DB unavailable; no PASS claimed", self.report.read_text(encoding="utf-8"))

    def test_malformed_status_types_are_rejected(self):
        data = sample()
        data["result"] = []
        with self.assertRaisesRegex(ValueError, "result must be"):
            memory.validate(data)
        data = sample()
        data["tests"] = [{"name": "memory test", "status": [], "evidence": "recorded"}]
        with self.assertRaisesRegex(ValueError, "Test status must be"):
            memory.validate(data)

    def test_atomic_replace_failure_keeps_original_and_removes_temp(self):
        self.write_session(sample())
        with mock.patch.object(memory.os, "replace", side_effect=OSError("synthetic replace failure")):
            with self.assertRaisesRegex(OSError, "synthetic replace failure"):
                memory.closeout(self.input)
        self.assertEqual(FIXTURE, self.report.read_text(encoding="utf-8"))
        self.assertFalse(self.report.with_suffix(".md.lock").exists())
        self.assertEqual([], list(self.report.parent.glob(".memory-*.tmp")))


if __name__ == "__main__":
    unittest.main()
