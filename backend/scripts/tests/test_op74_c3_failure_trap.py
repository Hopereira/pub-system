import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


_BASH_CANDIDATES = [
    os.environ.get("OP74_BASH"),
    r"C:\Program Files\Git\bin\bash.exe",
    shutil.which("bash"),
]
BASH = next((candidate for candidate in _BASH_CANDIDATES if candidate and Path(candidate).is_file()), None)


def bash_path(value: str | Path) -> str:
    if BASH and os.name == "nt":
        cygpath = Path(BASH).parent.parent / "usr" / "bin" / "cygpath.exe"
        if cygpath.is_file():
            return subprocess.check_output([str(cygpath), "-u", str(value)], text=True).strip()
    return str(value)


def source_function(wrapper: Path, name: str) -> str:
    source = wrapper.read_text(encoding="utf-8")
    match = re.search(rf"(?ms)^{re.escape(name)}\(\) \{{\n.*?^\}}", source)
    if match is None:
        raise AssertionError(f"shell function not found: {name}")
    return match.group(0)


@unittest.skipUnless(BASH, "bash is required by the C3 VM wrapper and GitHub Actions")
class Op74C3FailureTrapTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.wrapper = Path(__file__).resolve().parents[3] / "scripts" / "op74-c3-backup-only.sh"
        cls.fail_function = source_function(cls.wrapper, "fail")
        cls.cleanup = source_function(cls.wrapper, "cleanup")
        cls.read_docker_storage_path = source_function(cls.wrapper, "read_docker_storage_path")
        cls.require_docker_storage_path = source_function(cls.wrapper, "require_docker_storage_path")

    def run_storage_guard(self, status: int, output: str) -> subprocess.CompletedProcess:
        harness = f"""
set -euo pipefail
FAILURE_STAGE=
docker_root=
DOCKER_INFO_STATUS={status}
DOCKER_INFO_OUTPUT={shlex.quote(output)}
timeout() {{ printf '%s' "$DOCKER_INFO_OUTPUT"; return "$DOCKER_INFO_STATUS"; }}
fail() {{ printf 'OP74_C3_FAILED stage=%s\\n' "$1" >&2; exit 1; }}
{self.require_docker_storage_path}
{self.read_docker_storage_path}
read_docker_storage_path
"""
        return subprocess.run([BASH, "-c", harness], text=True, capture_output=True, check=False)

    def test_explicit_fail_writes_original_stage_once_through_exit_cleanup(self):
        with tempfile.TemporaryDirectory() as directory:
            project = Path(directory) / "project"
            home = f"/tmp/op74-c3-test-{os.getpid()}-{id(self)}"
            harness = f"""
set -euo pipefail
HOME={shlex.quote(str(home))}
PROJECT_DIR={shlex.quote(bash_path(project))}
SCRIPT_DIR={shlex.quote(bash_path(self.wrapper.parent))}
PYTHON_EXE={shlex.quote(bash_path(sys.executable))}
python3() {{ "$PYTHON_EXE" "$@"; }}
STAGE=WRAPPER_STAGE
FAILURE_STAGE=
OP74_RUN_ID=53195106968
OP74_RELEASE_SHA={'a' * 40}
CONTAINER=pub-op74-test
CONTAINER_READY=true
C3_EXIT_CODE=unknown
TEMP_RAW= TEMP_FILTERED= TEMP_RESULT= TEMP_STDERR= TEMP_GCS= TEMP_ARCHIVE=
docker() {{ return 1; }}
{self.fail_function}
{self.cleanup}
trap cleanup EXIT
fail ORIGINAL_FAILURE
"""
            result = subprocess.run([BASH, "-c", harness], text=True, capture_output=True, check=False)
            receipt = project / "deploy" / "op74-evidence" / "c3-53195106968.failure.json"
            self.assertEqual(result.returncode, 1)
            self.assertEqual(result.stderr.count("OP74_C3_FAILED stage=ORIGINAL_FAILURE"), 1, result.stderr)
            self.assertTrue(receipt.is_file())
            receipt_data = json.loads(receipt.read_text(encoding="utf-8"))
            self.assertEqual(receipt_data["stage"], "ORIGINAL_FAILURE")
            self.assertEqual(receipt_data["schemaVersion"], 2)
            self.assertIsNone(receipt_data["exitCode"])
            self.assertIsNone(receipt_data["diagnostic"])

    def test_cleanup_persists_only_allowlisted_diagnostic_before_removing_stderr(self):
        with tempfile.TemporaryDirectory() as directory:
            project = Path(directory) / "project"
            home = f"/tmp/op74-c3-test-{os.getpid()}-{id(self)}"
            stderr_path = Path(directory) / "stderr.log"
            marker = {
                "version": 1,
                "phase": "POST_BACKUP",
                "category": "ENV_VALIDATION",
                "exceptionName": "C3BackupEnvironmentError",
                "code": "UNAVAILABLE",
                "environmentKeys": ["DB_HOST", "DB_PASSWORD"],
                "provider": None,
                "module": "C3BackupModule",
                "frames": [{"function": "defaultBootstrap", "file": "dist/src/scripts/backup-coverage-c3.js", "line": 142}],
            }
            stderr_path.write_text(
                "C3_DIAGNOSTIC=" + json.dumps(marker) + "\nRAW_SECRET_SENTINEL\n",
                encoding="utf-8",
            )
            harness = f"""
set -euo pipefail
HOME={shlex.quote(str(home))}
PROJECT_DIR={shlex.quote(bash_path(project))}
SCRIPT_DIR={shlex.quote(bash_path(self.wrapper.parent))}
PYTHON_EXE={shlex.quote(bash_path(sys.executable))}
python3() {{ "$PYTHON_EXE" "$@"; }}
STAGE=C3_COORDINATOR
FAILURE_STAGE=
OP74_RUN_ID=53195106969
OP74_RELEASE_SHA={'b' * 40}
CONTAINER=pub-op74-test
CONTAINER_READY=false
C3_EXIT_CODE=7
TEMP_RAW= TEMP_FILTERED= TEMP_RESULT= TEMP_GCS= TEMP_ARCHIVE=
TEMP_STDERR={shlex.quote(bash_path(stderr_path))}
{self.fail_function}
{self.cleanup}
trap cleanup EXIT
fail ORIGINAL_FAILURE
"""
            result = subprocess.run([BASH, "-c", harness], text=True, capture_output=True, check=False)
            receipt = project / "deploy" / "op74-evidence" / "c3-53195106969.failure.json"
            self.assertEqual(result.returncode, 1, result.stderr)
            self.assertTrue(receipt.is_file(), result.stderr)
            receipt_data = json.loads(receipt.read_text(encoding="utf-8"))
            self.assertEqual(receipt_data["exitCode"], 7)
            self.assertEqual(receipt_data["diagnostic"], marker)
            self.assertFalse(stderr_path.exists())
            self.assertNotIn("RAW_SECRET_SENTINEL", receipt.read_text(encoding="utf-8"))
            if os.name != "nt":
                self.assertEqual(receipt.stat().st_mode & 0o777, 0o600)

    def test_cleanup_trap_is_installed_before_input_validation(self):
        source = self.wrapper.read_text(encoding="utf-8")
        trap_position = source.index("trap cleanup EXIT")
        validation_position = source.index("for key in OP74_RUN_ID")
        self.assertLess(trap_position, validation_position)

    def test_docker_info_exit_is_distinct_from_empty_and_non_directory_paths(self):
        timeout = self.run_storage_guard(124, "")
        failed = self.run_storage_guard(1, "")
        empty = self.run_storage_guard(0, "")
        with tempfile.TemporaryDirectory() as directory:
            file_path = Path(directory) / "not-a-directory"
            file_path.write_text("fixture", encoding="utf-8")
            not_directory = self.run_storage_guard(0, str(file_path))
        expected = [
            (timeout, "DOCKER_STORAGE_INFO_TIMEOUT"),
            (failed, "DOCKER_STORAGE_INFO_FAILED"),
            (empty, "DOCKER_STORAGE_PATH_EMPTY"),
            (not_directory, "DOCKER_STORAGE_PATH_NOT_DIRECTORY"),
        ]
        for result, stage in expected:
            with self.subTest(stage=stage):
                self.assertEqual(result.returncode, 1)
                self.assertEqual(result.stderr.strip(), f"OP74_C3_FAILED stage={stage}")

    def test_valid_directory_passes_after_docker_info_succeeds(self):
        with tempfile.TemporaryDirectory() as directory:
            result = self.run_storage_guard(0, directory)
        self.assertEqual(result.returncode, 0)
        self.assertEqual(result.stderr, "")


if __name__ == "__main__":
    unittest.main()
