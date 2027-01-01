import json
import re
import shlex
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path


BASH = shutil.which("bash")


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
        cls.fail = source_function(cls.wrapper, "fail")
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
            harness = f"""
set -euo pipefail
PROJECT_DIR={shlex.quote(str(project))}
STAGE=WRAPPER_STAGE
FAILURE_STAGE=
OP74_RUN_ID=53195106968
OP74_RELEASE_SHA={'a' * 40}
CONTAINER=pub-op74-test
CONTAINER_READY=true
TEMP_RAW= TEMP_FILTERED= TEMP_RESULT= TEMP_STDERR= TEMP_GCS= TEMP_ARCHIVE=
docker() {{ return 1; }}
{self.fail}
{self.cleanup}
trap cleanup EXIT
fail ORIGINAL_FAILURE
"""
            result = subprocess.run([BASH, "-c", harness], text=True, capture_output=True, check=False)
            receipt = project / "deploy" / "op74-evidence" / "c3-53195106968.failure.json"
            self.assertEqual(result.returncode, 1)
            self.assertEqual(result.stderr.count("OP74_C3_FAILED stage=ORIGINAL_FAILURE"), 1)
            self.assertTrue(receipt.is_file())
            self.assertEqual(json.loads(receipt.read_text(encoding="utf-8"))["stage"], "ORIGINAL_FAILURE")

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
