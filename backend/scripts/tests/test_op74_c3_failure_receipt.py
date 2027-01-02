import importlib.util
import json
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[3]
HELPER = ROOT / "scripts" / "op74-c3-sanitize-diagnostic.py"
SPEC = importlib.util.spec_from_file_location("op74_c3_sanitize_diagnostic", HELPER)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError("could not load the C3 diagnostic sanitizer")
SANITIZER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SANITIZER)


def diagnostic():
    return {
        "version": 1,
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
        result = self.parse_text("RAW_PRIVATE_SENTINEL\nC3_BOOTSTRAP_DIAGNOSTIC=" + json.dumps(marker) + "\n")
        self.assertEqual(result, marker)
        self.assertNotIn("RAW_PRIVATE_SENTINEL", json.dumps(result))

    def test_rejects_duplicate_malformed_and_extra_field_markers(self):
        encoded = json.dumps(diagnostic())
        self.assertIsNone(self.parse_text(f"C3_BOOTSTRAP_DIAGNOSTIC={encoded}\nC3_BOOTSTRAP_DIAGNOSTIC={encoded}\n"))
        self.assertIsNone(self.parse_text("C3_BOOTSTRAP_DIAGNOSTIC={not-json}\n"))
        invalid = diagnostic()
        invalid["message"] = "PRIVATE_SENTINEL"
        self.assertIsNone(self.parse_text("C3_BOOTSTRAP_DIAGNOSTIC=" + json.dumps(invalid) + "\n"))

    def test_rejects_oversized_logs_and_unsafe_frames(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "stderr.log"
            source.write_bytes(b"x" * (262144 + 1))
            self.assertIsNone(SANITIZER.parse_marker(source))
        invalid = diagnostic()
        invalid["frames"][0]["file"] = "dist/../secrets.env"
        self.assertIsNone(self.parse_text("C3_BOOTSTRAP_DIAGNOSTIC=" + json.dumps(invalid) + "\n"))

    def test_rejects_environment_values_and_unknown_environment_names(self):
        invalid = diagnostic()
        invalid["environmentKeys"] = ["DB_PASSWORD=PRIVATE_SENTINEL"]
        self.assertIsNone(self.parse_text("C3_BOOTSTRAP_DIAGNOSTIC=" + json.dumps(invalid) + "\n"))


if __name__ == "__main__":
    unittest.main()
