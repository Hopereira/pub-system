import importlib.util
import json
import re
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[3]
HELPER = ROOT / "scripts" / "op74-c3-sanitize-diagnostic.py"
WORKFLOW = ROOT / ".github" / "workflows" / "op74-c3-predeploy-backup.yml"
TYPESCRIPT = ROOT / "backend" / "src" / "scripts" / "backup-coverage-c3.ts"
SPEC = importlib.util.spec_from_file_location("op74_c3_sanitize_diagnostic", HELPER)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError("could not load the C3 diagnostic sanitizer")
SANITIZER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SANITIZER)


def diagnostic():
    return {
        "version": 1,
        "phase": "POST_BACKUP",
        "category": "DEPENDENCY_INJECTION",
        "exceptionName": "UnknownDependenciesException",
        "code": "UNAVAILABLE",
        "environmentKeys": ["DB_HOST"],
        "provider": "BackupMonitorService",
        "module": "C3BackupModule",
        "frames": [{"function": "defaultBootstrap", "file": "dist/src/scripts/backup-coverage-c3.js", "line": 142}],
    }


class Op74C3FailureReceiptTests(unittest.TestCase):
    def parse_text(self, content):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "stderr.log"
            source.write_text(content, encoding="utf-8")
            return SANITIZER.parse_marker(source)

    def test_parses_single_marker_and_discards_unstructured_stderr(self):
        marker = diagnostic()
        result = self.parse_text("RAW_PRIVATE_SENTINEL\nC3_DIAGNOSTIC=" + json.dumps(marker) + "\n")
        self.assertEqual(result, marker)
        self.assertNotIn("RAW_PRIVATE_SENTINEL", json.dumps(result))

    def test_rejects_duplicate_malformed_and_extra_field_markers(self):
        encoded = json.dumps(diagnostic())
        self.assertIsNone(self.parse_text(f"C3_DIAGNOSTIC={encoded}\nC3_DIAGNOSTIC={encoded}\n"))
        self.assertIsNone(self.parse_text("C3_DIAGNOSTIC={not-json}\n"))
        invalid = diagnostic()
        invalid["message"] = "PRIVATE_SENTINEL"
        self.assertIsNone(self.parse_text("C3_DIAGNOSTIC=" + json.dumps(invalid) + "\n"))

    def test_rejects_oversized_logs_and_unsafe_frames(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "stderr.log"
            source.write_bytes(b"x" * (262144 + 1))
            self.assertIsNone(SANITIZER.parse_marker(source))
        invalid = diagnostic()
        invalid["frames"][0]["file"] = "dist/../secrets.env"
        self.assertIsNone(self.parse_text("C3_DIAGNOSTIC=" + json.dumps(invalid) + "\n"))

    def test_rejects_environment_values_and_unknown_environment_names(self):
        invalid = diagnostic()
        invalid["environmentKeys"] = ["DB_PASSWORD=PRIVATE_SENTINEL"]
        self.assertIsNone(self.parse_text("C3_DIAGNOSTIC=" + json.dumps(invalid) + "\n"))

    def test_rejects_unapproved_business_codes_and_phases(self):
        invalid = diagnostic()
        invalid["code"] = "ECONNRESET"
        self.assertIsNone(self.parse_text("C3_DIAGNOSTIC=" + json.dumps(invalid) + "\n"))
        invalid = diagnostic()
        invalid["phase"] = "SECRET"
        self.assertIsNone(self.parse_text("C3_DIAGNOSTIC=" + json.dumps(invalid) + "\n"))

    def test_categories_frames_and_size_limits_fail_closed(self):
        invalid = diagnostic()
        invalid["category"] = "PRIVATE_CATEGORY"
        self.assertIsNone(self.parse_text("C3_DIAGNOSTIC=" + json.dumps(invalid) + "\n"))
        invalid = diagnostic()
        invalid["frames"] *= 7
        self.assertIsNone(self.parse_text("C3_DIAGNOSTIC=" + json.dumps(invalid) + "\n"))
        invalid = diagnostic()
        invalid["frames"][0]["line"] = 1000000
        self.assertIsNone(self.parse_text("C3_DIAGNOSTIC=" + json.dumps(invalid) + "\n"))
        invalid = diagnostic()
        invalid["provider"] = "P" * 65
        self.assertIsNone(self.parse_text("C3_DIAGNOSTIC=" + json.dumps(invalid) + "\n"))

    def test_typescript_and_python_allowlists_and_limits_match(self):
        source = TYPESCRIPT.read_text(encoding="utf-8")
        coordinator = (ROOT / "backend" / "src" / "modulos" / "backup-monitor" / "entities" / "backup-coverage-batch.entity.ts").read_text(encoding="utf-8")
        shell = (ROOT / "scripts" / "op74-c3-backup-only.sh").read_text(encoding="utf-8")
        workflow = WORKFLOW.read_text(encoding="utf-8")
        inspector = (ROOT / ".github" / "workflows" / "op74-c3-inspect-receipt.yml").read_text(encoding="utf-8")
        code_block = re.search(r"const OPERATIONAL_CODES = new Set\(\[(.*?)\]\);", source, re.S)
        coordinator_codes_block = re.search(r"export const BACKUP_COVERAGE_SAFE_ERROR_CODES = \[(.*?)\] as const;", coordinator, re.S)
        category_block = re.search(r"const SAFE_CATEGORIES = new Set\(\[(.*?)\]\);", source, re.S)
        phase_block = re.search(r"type C3DiagnosticPhase = ([^;]+);", source)
        self.assertIsNotNone(code_block)
        self.assertIsNotNone(coordinator_codes_block)
        self.assertIsNotNone(category_block)
        self.assertIsNotNone(phase_block)
        ts_codes = set(re.findall(r"'([A-Z0-9_]+)'", code_block.group(1))) | {"UNAVAILABLE"}
        coordinator_codes = set(re.findall(r"'([A-Z0-9_]+)'", coordinator_codes_block.group(1)))
        shell_codes_match = re.search(r"C3_FAILURE name=\[A-Za-z\]\[A-Za-z0-9_\]\* code=\(([^)]+)\)", shell)
        workflow_codes_match = re.search(r"FAILURE name=\[A-Za-z\]\[A-Za-z0-9_\]\* code=\(([^)]+)\)", workflow)
        receipt_codes_match = re.search(r"safe_codes = \{([^}]+)\}", inspector)
        inspector_projection_match = re.search(r"code=\(([^)]+)\)\\ envKeys=", inspector)
        self.assertIsNotNone(shell_codes_match)
        self.assertIsNotNone(workflow_codes_match)
        self.assertIsNotNone(receipt_codes_match)
        self.assertIsNotNone(inspector_projection_match)
        shell_codes = set(shell_codes_match.group(1).split("|"))
        workflow_codes = set(workflow_codes_match.group(1).split("|"))
        receipt_codes = set(re.findall(r'"([A-Z0-9_]+)"', receipt_codes_match.group(1)))
        inspector_projection_codes = set(inspector_projection_match.group(1).split("|"))
        ts_categories = set(re.findall(r"'([A-Z0-9_]+)'", category_block.group(1)))
        ts_phases = set(re.findall(r"'([A-Z_]+)'", phase_block.group(1)))
        self.assertEqual(ts_codes, SANITIZER.OPERATIONAL_CODES)
        self.assertTrue(coordinator_codes <= ts_codes)
        self.assertTrue(ts_codes <= shell_codes)
        self.assertTrue(ts_codes <= workflow_codes)
        self.assertTrue(ts_codes <= receipt_codes)
        self.assertTrue(ts_codes <= inspector_projection_codes)
        self.assertEqual(ts_categories, SANITIZER.CATEGORIES)
        self.assertEqual(ts_phases, SANITIZER.PHASES)
        self.assertIn("if (frames.length === 6) break;", source)
        self.assertIn("frameLine > 999999", source)
        self.assertIn("serialized.length <= 3072", source)
        self.assertIn("> 3072", HELPER.read_text(encoding="utf-8"))

    def test_remote_package_stages_and_checks_each_invoked_helper(self):
        workflow = WORKFLOW.read_text(encoding="utf-8")
        required_helpers = {
            "run-c3.sh": "scripts/op74-c3-backup-only.sh",
            "verify-c3.py": "scripts/verify_c3_backup_result.py",
            "update-env-safe.py": "scripts/update-env-safe.py",
            "op74-c3-sanitize-diagnostic.py": "scripts/op74-c3-sanitize-diagnostic.py",
        }
        self.assertIn("scripts/op74-c3-sanitize-diagnostic.py", workflow)
        for staged, source in required_helpers.items():
            self.assertIn(f"'{staged}': '{source}'", workflow)
            self.assertIn(f"{source} \"$SSH_USER@$SSH_HOST:~/$remote_dir/{staged}\"", workflow)
        self.assertIn("path.is_file()", workflow)
        self.assertIn("os.access(path, os.R_OK)", workflow)
        self.assertIn("hashlib.sha256(path.read_bytes())", workflow)
        self.assertIn("actual_hash != expected_hash", workflow)


if __name__ == "__main__":
    unittest.main()
