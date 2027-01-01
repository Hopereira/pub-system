import shutil
import subprocess
import unittest


AWK = shutil.which("awk")


@unittest.skipUnless(AWK, "awk is required by the C3 VM wrapper and GitHub Actions")
class Op74C3FailureDiagnosticsTests(unittest.TestCase):
    def test_forwards_only_safe_failure_descriptor_without_interval_regex(self):
        program = r'''
/^C3_FAILURE name=[A-Za-z][A-Za-z0-9_]* code=(UNAVAILABLE|[A-Z0-9_-]+|[0-9][0-9][0-9])$/ {
  sub(/^C3_FAILURE /, "")
  print "OP74_C3_COORDINATOR_FAILURE " $0
}
'''
        source = "\n".join(
            [
                "C3_FAILURE name=QueryFailedError code=42P01",
                "C3_FAILURE name=Bad Name code=42P01",
                "C3_FAILURE name=Error code=database-secret",
                "C3_FAILURE name=Error code=ECONNRESET",
            ]
        )
        result = subprocess.run([AWK, program], input=source, text=True, capture_output=True, check=True)
        self.assertEqual(
            result.stdout.splitlines(),
            [
                "OP74_C3_COORDINATOR_FAILURE name=QueryFailedError code=42P01",
                "OP74_C3_COORDINATOR_FAILURE name=Error code=ECONNRESET",
            ],
        )

    def test_classifies_bootstrap_only_when_context_creation_marker_is_absent(self):
        program = r'''
/^C3_DIAG CLI_START / {started=1}
/^C3_DIAG APP_CREATED / {created=1}
END {if (started && !created) print "OP74_C3_COORDINATOR_FAILURE_STAGE=BOOTSTRAP"}
'''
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
