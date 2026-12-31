#!/usr/bin/env python3
"""Static control-plane contract tests; no VM, Docker or GitHub API access."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github" / "workflows" / "ci.yml"
DEPLOY = ROOT / "scripts" / "deploy-blue-green.sh"
ROLLBACK = ROOT / "scripts" / "rollback-global.sh"
PINNED_SSH = ROOT / "scripts" / "prepare-pinned-ssh.sh"
IMAGE_ID_MATCH = "sha256:" + "a" * 64
IMAGE_ID_OTHER = "sha256:" + "b" * 64
IMAGE_ID_ACTIVE = "sha256:" + "c" * 64


def bash_executable() -> str | None:
    if os.name != "nt":
        return shutil.which("bash")
    candidate = Path(r"C:\Program Files\Git\bin\bash.exe")
    return str(candidate) if candidate.exists() else None


def bash_path(path: Path) -> str:
    value = path.resolve().as_posix()
    if os.name == "nt" and re.match(r"^[A-Za-z]:/", value):
        return "/" + value[0].lower() + value[2:]
    return value


def section(source: str, start: str, end: str) -> str:
    start_index = source.index(start)
    end_index = source.index(end, start_index + len(start))
    return source[start_index:end_index]


class ControlPlaneContractsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.workflow = WORKFLOW.read_text(encoding="utf-8")
        cls.deploy = DEPLOY.read_text(encoding="utf-8")
        cls.rollback = ROLLBACK.read_text(encoding="utf-8")

    def test_blue_green_env_update_has_no_secret_sed(self) -> None:
        block = section(self.workflow, "      - name: Update .env on VM", "      - name: Execute Blue-Green deploy")
        self.assertNotIn("set_env", block)
        self.assertNotIn("sed -i", block)
        self.assertIn("bash scripts/prepare-pinned-ssh.sh", block)
        self.assertLess(PINNED_SSH.read_text(encoding="utf-8").index("umask 077"), PINNED_SSH.read_text(encoding="utf-8").index('> "$SSH_DIR/deploy_key"'))
        self.assertIn("update-env-safe.py prepare", block)
        self.assertIn("TENANT_RECOVERY_GCS_BUCKET_NAME: ${{ vars.TENANT_RECOVERY_GCS_BUCKET_NAME }}", block)
        self.assertIn("TENANT_RECOVERY_GCS_KMS_KEY: ${{ vars.TENANT_RECOVERY_GCS_KMS_KEY }}", block)
        self.assertIn("GLOBAL_BACKUP_GCS_WRITE_ENABLED: ${{ vars.GLOBAL_BACKUP_GCS_WRITE_ENABLED }}", block)
        self.assertIn("scp", block)
        self.assertIn("command -v python3", block)
        self.assertIn("update-env-safe.py\" apply", block)
        self.assertIn("trap cleanup_env_patch EXIT", block)

    def test_rollback_workflow_is_fail_closed_and_color_bound(self) -> None:
        block = section(self.workflow, "      - name: Rollback on failure", "      - name: Deploy report")
        self.assertIn("active_before", block)
        self.assertNotIn("rollback-global.sh --force 2>&1 || true", block)
        self.assertNotRegex(block, r"3001[^\n]*\|\|[^\n]*3002")
        self.assertIn("test \"$actual_color\" = \"$EXPECTED_ROLLBACK_COLOR\"", block)
        self.assertIn("/health/ready", block)
        blue_green_rollback = section(
            self.workflow,
            "      - name: Rollback on failure (rollback-global.sh --force)",
            "      - name: Deploy report",
        )
        self.assertIn("steps.bg.outputs.previous_code_health_readiness_after_migrations == 'true'", blue_green_rollback)
        self.assertIn("does not claim complete RLS-path compatibility", blue_green_rollback)

    def test_release_jobs_pin_ssh_and_protect_private_key_creation(self) -> None:
        legacy = section(self.workflow, "  deploy-legacy-candidate:", "  deploy-blue-green:")
        blue_green = self.workflow[self.workflow.index("  deploy-blue-green:") :]
        helper = PINNED_SSH.read_text(encoding="utf-8")

        for job in (legacy, blue_green):
            self.assertNotIn("ssh-keyscan", job)
            self.assertNotIn("StrictHostKeyChecking=no", job)
            self.assertNotIn('echo "$SSH_PRIVATE_KEY" > ~/.ssh/deploy_key', job)
            self.assertIn("StrictHostKeyChecking=yes", job)
            self.assertIn("UserKnownHostsFile=$HOME/.ssh/known_hosts", job)
            self.assertEqual(job.count("scripts/prepare-pinned-ssh.sh"), job.count("secrets.ORACLE_KNOWN_HOSTS"))
            options = re.findall(r'^\s*SSH_OPTS="([^"]+)"', job, re.MULTILINE)
            self.assertTrue(options)
            self.assertTrue(all("StrictHostKeyChecking=yes" in option for option in options))
            self.assertTrue(all("UserKnownHostsFile=" in option for option in options))
            steps = re.split(r"(?m)^      - ", job)[1:]
            for step in steps:
                if "ssh " in step or "scp " in step:
                    self.assertIn("scripts/prepare-pinned-ssh.sh", step)
                    self.assertIn("secrets.ORACLE_KNOWN_HOSTS", step)

        self.assertLess(helper.index("umask 077"), helper.index('> "$SSH_DIR/deploy_key"'))
        self.assertIn("ssh-keygen -F", helper)
        self.assertIn("ORACLE_KNOWN_HOSTS is required", helper)
        self.assertIn(r'^[A-Za-z0-9][A-Za-z0-9._-]*$', helper)
        self.assertIn(r'^[A-Za-z0-9][A-Za-z0-9.-]*$', helper)

    def test_release_metadata_is_validated_before_remote_shell_interpolation(self) -> None:
        build = section(
            self.workflow,
            "      - name: Build Docker image (no runner)",
            "      - name: Create Git bundle",
        )
        for contract in (
            '[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]]',
            '[[ "$GITHUB_REPOSITORY" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]]',
            '[[ "$GITHUB_SERVER_URL" =~ ^https://[A-Za-z0-9.-]+$ ]]',
            '[[ "$GITHUB_RUN_ID" =~ ^[0-9]+$ ]]',
            '[[ "$IMAGE_ID" =~ ^sha256:[0-9a-f]{64}$ ]]',
            'test "$IMAGE_PLATFORM" = "linux/amd64"',
            'test "$IMAGE_REVISION" = "$GITHUB_SHA"',
            '[[ "$IMAGE_ARCHIVE_SHA256" =~ ^[0-9a-f]{64}$ ]]',
            '[[ "$BUILD_RUN_URL" =~ ^https://',
        ):
            self.assertIn(contract, build)
        self.assertIn('IMAGE_TAG="$GITHUB_SHA"', build)
        docker_build = build.index("docker build")
        for contract in (
            '[[ "$GITHUB_SHA" =~',
            '[[ "$GITHUB_REPOSITORY" =~',
            '[[ "$GITHUB_SERVER_URL" =~',
            '[[ "$GITHUB_RUN_ID" =~',
        ):
            self.assertLess(build.index(contract), docker_build)
        self.assertLess(build.index('[[ "$IMAGE_ID" =~'), build.index('printf \'IMAGE_TAG='))
        self.assertLess(build.index('[[ "$IMAGE_ARCHIVE_SHA256" =~'), build.index('printf \'IMAGE_TAG='))
        self.assertLess(build.index('[[ "$BUILD_RUN_URL" =~'), build.index('printf \'IMAGE_TAG='))
        self.assertIn("EXPECTED_IMAGE_ID='$IMAGE_ID'", self.workflow)

    def test_remote_step_outputs_are_validated_before_shell_use(self) -> None:
        execute = section(
            self.workflow,
            "      - name: Execute Blue-Green deploy",
            "      - name: Verify external health",
        )
        self.assertIn('case "$BEFORE" in blue|green|NOT_SET)', execute)
        self.assertIn("printf 'active_before=%s\\n' \"$BEFORE\" >> \"$GITHUB_OUTPUT\"", execute)
        self.assertIn('case "$AFTER" in blue|green|UNKNOWN)', execute)
        self.assertIn("printf 'active_after=%s\\n' \"$AFTER\" >> \"$GITHUB_OUTPUT\"", execute)
        self.assertIn("previous_code_health_readiness_after_migrations=%s", execute)

        rollback = section(
            self.workflow,
            "      - name: Rollback on failure (rollback-global.sh --force)",
            "      - name: Deploy report",
        )
        self.assertIn("ACTIVE_BEFORE: ${{ steps.bg.outputs.active_before }}", rollback)
        self.assertIn('EXPECTED_ROLLBACK_COLOR="$ACTIVE_BEFORE"', rollback)
        self.assertNotIn('EXPECTED_ROLLBACK_COLOR="${{', rollback)

        report = self.workflow[self.workflow.index("      - name: Deploy report") :]
        self.assertIn("ACTIVE_BEFORE: ${{ steps.bg.outputs.active_before || 'N/A' }}", report)
        self.assertIn("ACTIVE_AFTER: ${{ steps.bg.outputs.active_after || 'N/A' }}", report)
        self.assertIn("printf 'Cor antes: %s\\n' \"$ACTIVE_BEFORE\"", report)
        self.assertIn("printf 'Cor depois: %s\\n' \"$ACTIVE_AFTER\"", report)
        self.assertNotIn('echo "Cor antes: ${{', report)
        self.assertNotIn('echo "Cor depois: ${{', report)

    def test_deploy_preserves_previous_and_uses_full_release_identity(self) -> None:
        park = section(self.deploy, "park_previous_container()", "# O candidato parado")
        self.assertNotIn("docker rm", park)
        self.assertIn("docker stop", park)
        self.assertIn("exited|stopped", park)
        self.assertIn("remove_stale_inactive_container", self.deploy)
        self.assertIn("register_release", self.deploy)
        self.assertIn("git rev-parse HEAD", self.deploy)
        self.assertRegex(self.deploy, r"\^\[0-9a-f\]\{40\}\$")
        self.assertIn("image_id", self.deploy)
        self.assertNotIn("bash \"${HOME}/pub-system/scripts/rollback-global.sh\"", self.deploy)

    def test_rollback_requires_candidate_and_readiness_before_nginx(self) -> None:
        self.assertIn("start_previous_container", self.rollback)
        self.assertIn("rollback candidate unavailable", self.rollback)
        self.assertIn("wait_for_local_readiness", self.rollback)
        self.assertIn("nginx -t", self.rollback)
        self.assertIn("register_rollback", self.rollback)
        self.assertIn("rollbackEvents", self.rollback)
        self.assertIn("park_demoted_container", self.rollback)
        self.assertNotIn("docker rm", self.rollback)
        self.assertRegex(
            self.rollback,
            r"start_previous_container[\s\S]*?wait_for_local_readiness[\s\S]*?update_nginx",
        )

    def test_shell_syntax_is_checked_without_running_scripts(self) -> None:
        bash = bash_executable()
        if bash is None:
            self.skipTest("bash unavailable")
        for script in (DEPLOY, ROLLBACK, PINNED_SSH):
            result = subprocess.run([bash, "-n", str(script)], capture_output=True, text=True, check=False)
            if result.returncode != 0 and "not found" in (result.stderr or "").lower():
                self.skipTest("bash unavailable")
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_rollback_helpers_start_stopped_candidate_and_park_without_rm(self) -> None:
        bash = bash_executable()
        if bash is None:
            self.skipTest("bash unavailable")
        with tempfile.TemporaryDirectory() as temp:
            temp_path = Path(temp)
            bin_path = temp_path / "bin"
            bin_path.mkdir()
            (temp_path / "pub-system" / "deploy").mkdir(parents=True)
            state_file = temp_path / "docker-state"
            docker_log = temp_path / "docker.log"
            state_file.write_text("pub-backend-blue=running\npub-backend-green=exited\n", encoding="utf-8")

            docker = bin_path / "docker"
            docker.write_text(
                """#!/usr/bin/env bash
set -euo pipefail
cmd="$1"; shift
case "$cmd" in
  inspect)
    name="$1"; shift
    status="$(awk -F= -v n="$name" '$1 == n {print $2}' "$FAKE_DOCKER_STATE")"
    [[ -n "$status" ]]
    if [[ "$*" == *"{{.Image}}"* ]]; then printf '%s\n' "$FAKE_DOCKER_IMAGE_ID"; else echo "$status"; fi
    ;;
  start)
    name="$1"; echo "start $name" >> "$FAKE_DOCKER_LOG"
    sed -i "s/^${name}=.*/${name}=running/" "$FAKE_DOCKER_STATE"
    ;;
  stop)
    name="$1"; echo "stop $name" >> "$FAKE_DOCKER_LOG"
    sed -i "s/^${name}=.*/${name}=exited/" "$FAKE_DOCKER_STATE"
    ;;
  rm) echo "rm $*" >> "$FAKE_DOCKER_LOG"; exit 99 ;;
  *) exit 99 ;;
esac
""",
                encoding="utf-8",
            )
            docker.chmod(0o755)
            curl = bin_path / "curl"
            curl.write_text("#!/usr/bin/env bash\n[[ \"${FAKE_CURL_MODE:-ok}\" == ok ]]\n", encoding="utf-8")
            curl.chmod(0o755)

            command = (
                f'source "{ROLLBACK}"; sleep() {{ :; }}; '
                'curl() { return 0; }; '
                'start_previous_container green; wait_for_local_readiness green 1; '
                'park_demoted_container blue'
            )
            environment = os.environ.copy()
            environment.update(
                {
                    "HOME": bash_path(temp_path),
                    "PATH": f"{bash_path(bin_path)}:/usr/bin:/bin",
                    "FAKE_DOCKER_STATE": bash_path(state_file),
                    "FAKE_DOCKER_LOG": bash_path(docker_log),
                    "FAKE_DOCKER_IMAGE_ID": IMAGE_ID_MATCH,
                }
            )
            command = command.replace(str(ROLLBACK), bash_path(ROLLBACK))
            result = subprocess.run([bash, "-c", command], env=environment, capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertEqual(
                state_file.read_text(encoding="utf-8"),
                "pub-backend-blue=exited\npub-backend-green=running\n",
            )
            self.assertNotIn("rm ", docker_log.read_text(encoding="utf-8"))

    def run_rollback_with_image_ids(self, expected_image_id: str, started_image_id: str) -> dict[str, object]:
        bash = bash_executable()
        if bash is None:
            self.skipTest("bash unavailable")
        with tempfile.TemporaryDirectory() as temp:
            temp_path = Path(temp)
            bin_path = temp_path / "bin"
            bin_path.mkdir()
            deploy_dir = temp_path / "pub-system" / "deploy"
            deploy_dir.mkdir(parents=True)
            active_color_file = deploy_dir / "active-color"
            active_color_file.write_text("blue\n", encoding="utf-8")
            releases_file = deploy_dir / "releases.json"
            releases_file.write_text(
                json.dumps(
                    {
                        "active": {
                            "color": "blue",
                            "imageId": IMAGE_ID_ACTIVE,
                            "containerName": "pub-backend-blue",
                        },
                        "previous": {
                            "color": "green",
                            "imageId": expected_image_id,
                            "containerName": "pub-backend-green",
                        },
                    }
                ),
                encoding="utf-8",
            )
            state_file = temp_path / "docker-state"
            docker_log = temp_path / "docker.log"
            state_file.write_text("pub-backend-blue=running\npub-backend-green=exited\n", encoding="utf-8")
            docker = bin_path / "docker"
            docker.write_text(
                """#!/usr/bin/env bash
set -euo pipefail
cmd="$1"; shift
case "$cmd" in
  inspect)
    name="$1"; shift
    status="$(awk -F= -v n="$name" '$1 == n {print $2}' "$FAKE_DOCKER_STATE")"
    [[ -n "$status" ]] || exit 1
    if [[ "$*" == *"{{.Image}}"* ]]; then printf '%s\\n' "$FAKE_DOCKER_IMAGE_ID"; else echo "$status"; fi
    ;;
  start|stop)
    name="$1"
    if [[ "$cmd" == start ]]; then value=running; else value=exited; fi
    echo "$cmd $name" >> "$FAKE_DOCKER_LOG"
    awk -F= -v n="$name" -v value="$value" '$1 == n {$2 = value} {print $1 "=" $2}' "$FAKE_DOCKER_STATE" > "$FAKE_DOCKER_STATE.tmp"
    mv "$FAKE_DOCKER_STATE.tmp" "$FAKE_DOCKER_STATE"
    ;;
  rm) echo "rm $*" >> "$FAKE_DOCKER_LOG"; exit 99 ;;
  *) exit 99 ;;
esac
""",
                encoding="utf-8",
            )
            docker.chmod(0o755)
            jq = bin_path / "jq"
            jq.write_text(
                '#!/usr/bin/env bash\n'
                'set -euo pipefail\n'
                '[[ "$#" -eq 3 && "$1" == "-er" && "$2" == ".previous.imageId // empty" && -f "$3" ]]\n'
                'printf "%s\\n" "$FAKE_PREVIOUS_IMAGE_ID"\n',
                encoding="utf-8",
            )
            jq.chmod(0o755)
            command = (
                f'source "{bash_path(ROLLBACK)}"; '
                "sleep() { :; }; curl() { return 0; }; "
                "update_nginx() { return 0; }; external_health_check() { return 0; }; "
                "register_rollback() { return 0; }; "
                "main --force"
            )
            environment = os.environ.copy()
            environment.update(
                {
                    "HOME": bash_path(temp_path),
                    "PATH": f"{bash_path(bin_path)}:/usr/bin:/bin",
                    "FAKE_DOCKER_STATE": bash_path(state_file),
                    "FAKE_DOCKER_LOG": bash_path(docker_log),
                    "FAKE_DOCKER_IMAGE_ID": started_image_id,
                    "FAKE_PREVIOUS_IMAGE_ID": expected_image_id,
                    "INTERNAL_ALERTS_SECRET": "",
                }
            )
            result = subprocess.run(
                [bash, "-c", command],
                env=environment,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                check=False,
            )
            return {
                "returncode": result.returncode,
                "output": result.stdout + result.stderr,
                "active_color": active_color_file.read_text(encoding="utf-8").strip(),
                "docker_state": state_file.read_text(encoding="utf-8"),
                "docker_log": docker_log.read_text(encoding="utf-8") if docker_log.exists() else "",
                "releases": json.loads(releases_file.read_text(encoding="utf-8")),
            }

    def test_rollback_accepts_previous_image_id_when_started_candidate_matches(self) -> None:
        result = self.run_rollback_with_image_ids(IMAGE_ID_MATCH, IMAGE_ID_MATCH)
        self.assertEqual(result["returncode"], 0, result["output"])
        self.assertEqual(result["active_color"], "green")
        self.assertEqual(result["docker_state"], "pub-backend-blue=exited\npub-backend-green=running\n")
        self.assertEqual(result["docker_log"].splitlines(), ["start pub-backend-green", "stop pub-backend-blue"])
        self.assertEqual(result["releases"]["previous"]["imageId"], IMAGE_ID_MATCH)

    def test_rollback_rejects_previous_image_id_when_started_candidate_differs(self) -> None:
        result = self.run_rollback_with_image_ids(IMAGE_ID_MATCH, IMAGE_ID_OTHER)
        self.assertNotEqual(result["returncode"], 0)
        self.assertIn("rollback candidate image ID differs from releases.json previous.imageId", result["output"])
        self.assertEqual(result["active_color"], "blue")
        self.assertEqual(result["docker_state"], "pub-backend-blue=running\npub-backend-green=exited\n")
        self.assertEqual(result["docker_log"], "")
        self.assertEqual(result["releases"]["previous"]["imageId"], IMAGE_ID_MATCH)

    def test_rollback_absent_candidate_fails_before_any_switch(self) -> None:
        bash = bash_executable()
        if bash is None:
            self.skipTest("bash unavailable")
        with tempfile.TemporaryDirectory() as temp:
            temp_path = Path(temp)
            bin_path = temp_path / "bin"
            bin_path.mkdir()
            (temp_path / "pub-system" / "deploy").mkdir(parents=True)
            state_file = temp_path / "docker-state"
            state_file.write_text("pub-backend-blue=running\n", encoding="utf-8")
            docker = bin_path / "docker"
            docker.write_text(
                "#!/usr/bin/env bash\n"
                "if [[ \"$1\" == inspect ]]; then exit 1; fi\n"
                "echo unexpected-docker-operation >&2; exit 99\n",
                encoding="utf-8",
            )
            docker.chmod(0o755)
            environment = os.environ.copy()
            environment.update({"HOME": bash_path(temp_path), "PATH": f"{bash_path(bin_path)}:/usr/bin:/bin"})
            result = subprocess.run(
                [bash, "-c", f'source "{bash_path(ROLLBACK)}"; start_previous_container green'],
                env=environment,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("rollback candidate unavailable", result.stdout + result.stderr)


    def test_blue_green_requires_candidate_c3_archive_before_migrations(self) -> None:
        preflight = self.deploy.index("Arquivo runtime não habilita um archive privado")
        c3_gate = self.deploy.index("Executando o C3 da imagem candidata")
        migration = self.deploy.index('"pub-backend:${IMAGE_TAG}" migrate')
        switch = self.deploy.index('if ! update_nginx "${INACTIVE_COLOR}"', migration)
        self.assertLess(preflight, c3_gate)
        self.assertLess(c3_gate, migration)
        self.assertLess(migration, switch)
        gate_block = self.deploy[c3_gate:migration]
        for contract in (
            '"pub-backend:${IMAGE_TAG}" backup-c3',
            '--env-file "${DOCKER_ENV_FILE}"',
            '-v "${GCS_CREDENTIALS_HOST_PATH}:/app/gcs-credentials.json:ro"',
            '-v "${HOME}/pub-system/backups:/backups"',
            '--network pub-network',
            'C3_BACKUP_RESULT=',
            "archive.get('status') != 'VERIFIED'",
            "archive.get('kmsProtected') is not True",
            'digest.hexdigest() != checksum',
        ):
            self.assertIn(contract, gate_block)
        cli = (ROOT / "backend" / "src" / "scripts" / "backup-coverage-c3.ts").read_text(encoding="utf-8")
        self.assertIn("C3_PREDEPLOY_SCHEMA_MISSING", cli)
        self.assertIn('health_check "${active_port}" 3', self.deploy)
        self.assertIn('readiness_check "${active_port}" 3', self.deploy)
        self.assertIn("printf 'true\\n' > \"${PREVIOUS_CODE_HEALTH_READINESS_FILE}\"", self.deploy)
        rollback = section(
            self.workflow,
            "      - name: Rollback on failure (rollback-global.sh --force)",
            "      - name: Deploy report",
        )
        self.assertIn("steps.bg.outputs.previous_code_health_readiness_after_migrations == 'true'", rollback)


if __name__ == "__main__":
    unittest.main()
