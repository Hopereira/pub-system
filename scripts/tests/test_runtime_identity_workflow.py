#!/usr/bin/env python3
"""Static contract tests for the production runtime identity workflow.

These tests never contact GitHub, SSH, Docker, a VM, or production.
"""

from __future__ import annotations

import re
import subprocess
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github" / "workflows" / "runtime-identity-readonly.yml"
BACKUP_WORKFLOW = ROOT / ".github" / "workflows" / "prod-readonly-diagnostic.yml"
BACKUP_WORKFLOW_RELATIVE = ".github/workflows/prod-readonly-diagnostic.yml"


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
        for secret in ("ORACLE_HOST", "ORACLE_USER", "ORACLE_SSH_KEY"):
            self.assertIn(f"secrets.{secret}", self.source)
        self.assertIn('echo "::add-mask::$ORACLE_HOST"', self.source)
        self.assertIn('echo "::add-mask::$ORACLE_USER"', self.source)
        self.assertNotIn('echo "$ORACLE_SSH_KEY"', self.source)
        self.assertNotIn("cat \"$ORACLE_SSH_KEY\"", self.source)
        self.assertNotIn("printenv", self.remote)
        self.assertNotRegex(self.remote, r"(?<![A-Za-z])env(?![A-Za-z])")
        self.assertNotIn(".Config.Env", self.remote)

    def test_remote_block_collects_the_full_identity_chain(self) -> None:
        for required in (
            'DEPLOY_DIR="$HOME/pub-system/deploy"',
            '"$DEPLOY_DIR/active-color"',
            '"$DEPLOY_DIR/releases.json"',
            "/etc/nginx/conf.d/backend-upstream.conf",
            "docker inspect",
            "docker image inspect",
            "org.opencontainers.image.revision",
            'git -C "$HOME/pub-system" rev-parse HEAD',
            "127.0.0.1:${active_port}/health",
            "127.0.0.1:${active_port}/health/ready",
            "https://api.pubsystem.com.br/health",
            "https://api.pubsystem.com.br/health/ready",
            "RUNTIME_IDENTITY_JSON_BEGIN",
            "RUNTIME_IDENTITY_JSON_END",
        ):
            self.assertIn(required, self.remote)

    def test_remote_block_fails_closed_and_never_defaults_active_color(self) -> None:
        self.assertIn("ACTIVE_COLOR_INVALID", self.remote)
        self.assertIn("NGINX_ACTIVE_COLOR_MISMATCH", self.remote)
        self.assertIn("ACTIVE_CONTAINER_NOT_RUNNING", self.remote)
        self.assertIn("ACTIVE_CONTAINER_NOT_HEALTHY", self.remote)
        self.assertIn("IMMUTABLE_IMAGE_ID_MISSING", self.remote)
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

    def test_backup_diagnostic_is_unchanged_from_head(self) -> None:
        self.assertTrue(BACKUP_WORKFLOW.is_file())
        result = subprocess.run(
            [
                "git",
                "-c",
                f"safe.directory={ROOT.as_posix()}",
                "show",
                f"HEAD:{BACKUP_WORKFLOW_RELATIVE}",
            ],
            check=False,
            capture_output=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr.decode(errors="replace"))
        self.assertEqual(
            BACKUP_WORKFLOW.read_bytes().replace(b"\r\n", b"\n"),
            result.stdout.replace(b"\r\n", b"\n"),
        )


if __name__ == "__main__":
    unittest.main()
