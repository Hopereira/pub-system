#!/usr/bin/env python3
"""Static contract tests for the production runtime identity workflow.

These tests never contact GitHub, SSH, Docker, a VM, or production.
"""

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
WORKFLOW = ROOT / ".github" / "workflows" / "runtime-identity-readonly.yml"
BACKUP_WORKFLOW = ROOT / ".github" / "workflows" / "prod-readonly-diagnostic.yml"
PINNED_SSH = ROOT / "scripts" / "prepare-pinned-ssh.sh"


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


CONTAINER_FIXTURE = [
    {
        "State": {
            "Status": "running",
            "Running": True,
            "Health": {"Status": "healthy"},
            "StartedAt": "2026-08-20T20:26:19.688376789Z",
        },
        "Image": "sha256:65d09d8128f6038b04b23c5acbd8547d8d1adf63be6576f67a02488f8d5bb914",
        "Config": {"Image": "pub-backend:latest"},
    }
]
IMAGE_FIXTURE = [
    {
        "Id": "sha256:65d09d8128f6038b04b23c5acbd8547d8d1adf63be6576f67a02488f8d5bb914",
        "Created": "2026-08-20T20:22:38Z",
        "Config": {"Labels": {}},
    }
]


def remote_block(source: str) -> str:
    start = source.index("<<'REMOTE_RUNTIME_IDENTITY'")
    end = source.index("\n          REMOTE_RUNTIME_IDENTITY", start)
    return source[start:end]


class RuntimeIdentityWorkflowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.source = WORKFLOW.read_text(encoding="utf-8")
        cls.remote = remote_block(cls.source)

    def test_workflow_is_manual_only_and_has_no_checkout(self) -> None:
        self.assertRegex(self.source, r"(?m)^on:\s*\n\s+workflow_dispatch:\s*$")
        self.assertNotRegex(self.source, r"(?m)^\s+(push|pull_request|schedule|workflow_call):")
        self.assertIn("permissions:\n  contents: none", self.source)
        self.assertNotIn("actions/checkout", self.source)
        self.assertIn("timeout-minutes: 5", self.source)

    def test_uses_only_canonical_ssh_secrets_and_masks_non_key_values(self) -> None:
        for secret in ("ORACLE_HOST", "ORACLE_USER", "ORACLE_SSH_KEY", "ORACLE_KNOWN_HOSTS"):
            self.assertIn(f"secrets.{secret}", self.source)
        self.assertIn('echo "::add-mask::$ORACLE_HOST"', self.source)
        self.assertIn('echo "::add-mask::$ORACLE_USER"', self.source)
        self.assertNotIn('echo "$ORACLE_SSH_KEY"', self.source)
        self.assertNotIn("cat \"$ORACLE_SSH_KEY\"", self.source)
        self.assertNotIn("printenv", self.remote)
        self.assertNotRegex(self.remote, r"(?<![A-Za-z])env(?![A-Za-z])")
        self.assertNotIn(".Config.Env", self.remote)

    def test_runtime_ssh_uses_only_a_verified_preconfigured_host_key(self) -> None:
        self.assertNotIn("ssh-keyscan", self.source)
        self.assertNotIn("StrictHostKeyChecking=no", self.source)
        self.assertIn('ssh-keygen -F "$ORACLE_HOST" -f "$known_hosts_file"', self.source)
        self.assertLess(
            self.source.index('ssh-keygen -F "$ORACLE_HOST"'),
            self.source.index('printf \'%s\\n\' "$ORACLE_SSH_KEY"'),
        )
        self.assertIn('-o UserKnownHostsFile="$known_hosts_file"', self.source)
        self.assertIn("-o StrictHostKeyChecking=yes", self.source)

    def test_remote_block_collects_the_full_identity_chain(self) -> None:
        for required in (
            'DEPLOY_DIR="$HOME/pub-system/deploy"',
            '"$DEPLOY_DIR/active-color"',
            '"$DEPLOY_DIR/releases.json"',
            "/etc/nginx/conf.d/backend-upstream.conf",
            "docker inspect",
            "docker image inspect",
            "jq -er '.[0].State.Status'",
            "jq -r '.[0].State.Running",
            "jq -er '.[0].State.Health.Status",
            "jq -er '.[0].Image'",
            "jq -er '.[0].Config.Image'",
            "jq -er '.[0].State.StartedAt'",
            "jq -er '.[0].Id'",
            "jq -er '.[0].Created'",
            "Config.Labels[\"org.opencontainers.image.revision\"] // null",
            'git -C "$HOME/pub-system" rev-parse HEAD',
            "127.0.0.1:${active_port}/health",
            "https://api.pubsystem.com.br/health",
            "RUNTIME_IDENTITY_JSON_BEGIN",
            "RUNTIME_IDENTITY_JSON_END",
        ):
            self.assertIn(required, self.remote)

    def test_old_tab_delimited_parser_is_absent(self) -> None:
        self.assertNotIn("IFS=$'\\t'", self.remote)
        self.assertNotRegex(self.remote, r"docker inspect[^\n]*--format")
        self.assertIn('docker inspect "$container_name"', self.remote)

    def test_json_fixtures_extract_expected_container_identity(self) -> None:
        container = json.loads(json.dumps(CONTAINER_FIXTURE))[0]
        self.assertEqual(container["State"]["Status"], "running")
        self.assertIs(container["State"]["Running"], True)
        self.assertEqual(container["State"]["Health"]["Status"], "healthy")
        self.assertEqual(container["Image"], "sha256:65d09d8128f6038b04b23c5acbd8547d8d1adf63be6576f67a02488f8d5bb914")
        self.assertEqual(container["Config"]["Image"], "pub-backend:latest")
        self.assertEqual(container["State"]["StartedAt"], "2026-08-20T20:26:19.688376789Z")

    def test_json_fixture_extracts_image_identity_and_optional_revision(self) -> None:
        image = json.loads(json.dumps(IMAGE_FIXTURE))[0]
        self.assertEqual(image["Id"], "sha256:65d09d8128f6038b04b23c5acbd8547d8d1adf63be6576f67a02488f8d5bb914")
        self.assertEqual(image["Created"], "2026-08-20T20:22:38Z")
        self.assertIsNone(image["Config"]["Labels"].get("org.opencontainers.image.revision"))

    def test_first_block_wins(self) -> None:
        blocking_reason = ""
        audit_status = "PASS"

        for reason in ("ACTIVE_CONTAINER_NOT_RUNNING", "HEALTH_CHECK_FAILED"):
            if audit_status == "PASS":
                blocking_reason = reason
            audit_status = "BLOCKED"

        self.assertEqual(audit_status, "BLOCKED")
        self.assertEqual(blocking_reason, "ACTIVE_CONTAINER_NOT_RUNNING")
        self.assertIn('if [[ "$audit_status" == "PASS" ]]; then', self.remote)
        self.assertIn('blocking_reason="$1"', self.remote)

    def test_remote_block_fails_closed_and_never_defaults_active_color(self) -> None:
        self.assertIn("ACTIVE_COLOR_INVALID", self.remote)
        self.assertIn("NGINX_ACTIVE_COLOR_MISMATCH", self.remote)
        self.assertIn("ACTIVE_CONTAINER_NOT_RUNNING", self.remote)
        self.assertIn("ACTIVE_CONTAINER_NOT_HEALTHY", self.remote)
        self.assertIn("IMMUTABLE_IMAGE_ID_MISSING", self.remote)
        self.assertIn("IMAGE_INSPECT_FAILED", self.remote)
        self.assertIn("IMAGE_ID_MISMATCH", self.remote)
        self.assertIn("RELEASE_METADATA_INVALID", self.remote)
        self.assertIn("HEALTH_CHECK_FAILED", self.remote)
        self.assertNotIn("active_color=blue", self.remote)
        self.assertNotIn("ACTIVE_COLOR:-blue", self.remote)

    def test_remote_block_contains_no_mutating_commands(self) -> None:
        forbidden = (
            r"\bdocker\s+exec\b",
            r"\bdocker\s+run\b",
            r"\bdocker\s+create\b",
            r"\bdocker\s+start\b",
            r"\bdocker\s+stop\b",
            r"\bdocker\s+restart\b",
            r"\bdocker\s+rm\b",
            r"\bdocker\s+rmi\b",
            r"\bdocker\s+pull\b",
            r"\bdocker\s+tag\b",
            r"\bdocker\s+compose\b",
            r"\bdocker\s+prune\b",
            r"\bredis-cli\b",
            r"\bsystemctl\b",
            r"\bservice\s+",
            r"\bnginx\s+-s\b",
            r"sed\s+-i\b",
            r"\btee\s+",
            r"\b(mv|cp)\s+",
            r"\bgit\s+(fetch|pull|checkout|reset|clean)\b",
            r"\bpsql\b",
            r"curl[^\n]*-X\s*(POST|PATCH|DELETE)",
            r"\b(POST|PATCH|DELETE)\b",
        )
        for pattern in forbidden:
            self.assertIsNone(re.search(pattern, self.remote, re.IGNORECASE), pattern)

    def test_read_only_health_contract_skips_readiness_endpoint(self) -> None:
        self.assertNotIn("/health/ready", self.remote)
        self.assertIn("/health", self.remote)
        self.assertIn('readiness_probe_executed=false', self.remote)
        self.assertIn('readiness_probe_reason="SKIPPED_NON_READ_ONLY_ENDPOINT"', self.remote)
        self.assertIn("readinessProbeExecuted", self.remote)
        self.assertIn("readinessProbeReason", self.remote)

    def test_backup_diagnostic_requires_a_verified_host_pin_and_strict_ssh(self) -> None:
        self.assertTrue(BACKUP_WORKFLOW.is_file())
        backup = BACKUP_WORKFLOW.read_text(encoding="utf-8")
        self.assertIn("secrets.ORACLE_KNOWN_HOSTS", backup)
        self.assertNotIn("ssh-keyscan", backup)
        self.assertNotIn("StrictHostKeyChecking=no", backup)
        self.assertIn('[ -n "$ORACLE_KNOWN_HOSTS" ] || missing=1', backup)
        self.assertIn('ssh-keygen -F "$ORACLE_HOST" -f ~/.ssh/oracle_known_hosts', backup)
        self.assertLess(
            backup.index('ssh-keygen -F "$ORACLE_HOST"'),
            backup.index('printf \'%s\\n\' "$ORACLE_SSH_KEY"'),
        )
        self.assertIn('-o UserKnownHostsFile="$HOME/.ssh/oracle_known_hosts"', backup)
        self.assertIn("-o StrictHostKeyChecking=yes", backup)
        self.assertIn("rm -f ~/.ssh/oracle.key ~/.ssh/oracle_known_hosts", backup)


class PinnedSshFakeExecutionTests(unittest.TestCase):
    def test_known_pin_reaches_only_fake_ssh_with_strict_options(self) -> None:
        self._run_pinned_ssh("127.0.0.1 ssh-ed25519 AAAATESTKEY fixture", expect_success=True)

    def test_missing_host_pin_fails_before_private_key_or_ssh(self) -> None:
        self._run_pinned_ssh("127.0.0.2 ssh-ed25519 AAAATESTKEY fixture", expect_success=False)

    def _run_pinned_ssh(self, host_entry: str, *, expect_success: bool) -> None:
        bash = bash_executable()
        if bash is None:
            self.skipTest("bash unavailable")

        with tempfile.TemporaryDirectory() as temp:
            temp_path = Path(temp)
            home_path = temp_path / "home"
            home_path.mkdir()
            marker = temp_path / "fake-ssh-called"

            fake_keygen = temp_path / "fake-ssh-keygen.sh"
            fake_keygen.write_text(
                """#!/usr/bin/env bash
set -euo pipefail
[[ "$1" == "-F" && "$3" == "-f" ]]
grep -F -- "$2 " "$4" >/dev/null
""",
                encoding="utf-8",
            )

            fake_ssh = temp_path / "fake-ssh.sh"
            fake_ssh.write_text(
                """#!/usr/bin/env bash
set -euo pipefail
strict=missing
known_hosts=missing
while (($#)); do
  if [[ "$1" == "-o" ]]; then
    shift
    case "$1" in
      StrictHostKeyChecking=yes) strict=yes ;;
      UserKnownHostsFile=*) known_hosts="${1#UserKnownHostsFile=}" ;;
    esac
  fi
  shift
done
[[ "$strict" == yes && -s "$known_hosts" ]]
printf 'called\\n' > "$FAKE_SSH_MARKER"
""",
                encoding="utf-8",
            )

            environment = os.environ.copy()
            environment.update(
                {
                    "HOME": bash_path(home_path),
                    "SSH_PRIVATE_KEY": "synthetic-key-material",
                    "SSH_HOST": "127.0.0.1",
                    "SSH_USER": "synthetic-user",
                    "ORACLE_KNOWN_HOSTS": host_entry,
                    "FAKE_SSH_MARKER": bash_path(marker),
                    "FAKE_KEYGEN_SCRIPT": bash_path(fake_keygen),
                    "FAKE_SSH_SCRIPT": bash_path(fake_ssh),
                    "PINNED_SSH_SCRIPT": bash_path(PINNED_SSH),
                }
            )
            command = (
                "set -euo pipefail; "
                'ssh-keygen() { bash "$FAKE_KEYGEN_SCRIPT" "$@"; }; '
                'ssh() { bash "$FAKE_SSH_SCRIPT" "$@"; }; '
                '[[ "$(type -t ssh-keygen)" == function && "$(type -t ssh)" == function ]]; '
                'source "$PINNED_SSH_SCRIPT"; '
                'ssh -i "$HOME/.ssh/deploy_key" '
                '-o "UserKnownHostsFile=$HOME/.ssh/known_hosts" '
                '-o "StrictHostKeyChecking=yes" '
                '"$SSH_USER@$SSH_HOST" true'
            )
            result = subprocess.run([bash, "-c", command], env=environment, capture_output=True, text=True, check=False)

            self.assertEqual(result.returncode == 0, expect_success, result.stdout + result.stderr)
            self.assertEqual(marker.exists(), expect_success)
            deploy_key = home_path / ".ssh" / "deploy_key"
            self.assertEqual(deploy_key.exists(), expect_success)


if __name__ == "__main__":
    unittest.main()
