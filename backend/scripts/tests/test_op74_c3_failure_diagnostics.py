import os
import shutil
import subprocess
import unittest
from pathlib import Path
import re


_AWK_CANDIDATES = [
    os.environ.get("OP74_AWK"),
    r"C:\Program Files\Git\usr\bin\awk.exe",
    shutil.which("awk"),
]
AWK = next((candidate for candidate in _AWK_CANDIDATES if candidate and Path(candidate).is_file()), None)


@unittest.skipUnless(AWK, "awk is required by the C3 VM wrapper and GitHub Actions")
class Op74C3FailureDiagnosticsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.wrapper = Path(__file__).resolve().parents[3] / "scripts" / "op74-c3-backup-only.sh"

    def awk_program(self, marker):
        line = next(line for line in self.wrapper.read_text(encoding="utf-8").splitlines() if marker in line)
        match = re.search(r"\bawk '([^']*)' \"\$TEMP_STDERR\"", line)
        self.assertIsNotNone(match, f"could not extract production awk program for {marker}")
        return match.group(1)

    def test_forwards_only_safe_failure_descriptor_without_interval_regex(self):
        program = self.awk_program("^C3_FAILURE name=")
        source = "\n".join(
            [
                "C3_FAILURE name=BadRequestException code=DUMP_FAILED phase=POST_BACKUP",
                "C3_FAILURE name=BadRequestException code=NOT_ALLOWED phase=POST_BACKUP",
                "C3_FAILURE name=Bad Name code=DUMP_FAILED phase=POST_BACKUP",
                "C3_FAILURE name=Error code=UNAVAILABLE phase=BOOTSTRAP",
                "C3_FAILURE name=Error code=ECONNRESET phase=POST_BACKUP",
            ]
        )
        result = subprocess.run([AWK, program], input=source, text=True, capture_output=True, check=True)
        self.assertEqual(
            result.stdout.splitlines(),
            [
                "OP74_C3_COORDINATOR_FAILURE name=BadRequestException code=DUMP_FAILED phase=POST_BACKUP",
                "OP74_C3_COORDINATOR_FAILURE name=Error code=UNAVAILABLE phase=BOOTSTRAP",
            ],
        )

    def test_classifies_bootstrap_only_when_context_creation_marker_is_absent(self):
        program = self.awk_program("^C3_DIAG CLI_START / {started=1}")
        bootstrap = subprocess.run(
            [AWK, program],
            input="C3_DIAG CLI_START +0.1ms\nC3_DIAG EXIT +2.0ms code=1\n",
            text=True,
            capture_output=True,
            check=True,
        )
        backup = subprocess.run(
            [AWK, program],
            input="C3_DIAG CLI_START +0.1ms\nC3_DIAG APP_CREATED +1.0ms\nC3_DIAG BACKUP_START +2.0ms\n",
            text=True,
            capture_output=True,
            check=True,
        )
        self.assertEqual(bootstrap.stdout.strip(), "OP74_C3_COORDINATOR_FAILURE_STAGE=BOOTSTRAP")
        self.assertEqual(backup.stdout, "")


if __name__ == "__main__":
    unittest.main()
