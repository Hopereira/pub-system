#!/usr/bin/env python3
"""Stdlib regression tests for update-env-safe.py."""

from __future__ import annotations

import base64
import importlib.util
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "update-env-safe.py"
SPEC = importlib.util.spec_from_file_location("update_env_safe", SCRIPT)
assert SPEC and SPEC.loader
UPDATER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(UPDATER)


class SafeEnvUpdaterTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.env_file = self.root / ".env"
        self.patch_file = self.root / "patch.json"
        self.original_env = os.environ.copy()

    def tearDown(self) -> None:
        os.environ.clear()
        os.environ.update(self.original_env)
        self.temp_dir.cleanup()

    def run_cli(self, *args: str, extra_env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
        environment = os.environ.copy()
        for key in UPDATER.WHITELIST:
            environment.pop(key, None)
        if extra_env:
            environment.update(extra_env)
        return subprocess.run(
            [sys.executable, str(SCRIPT), *args],
            cwd=ROOT,
            env=environment,
            text=True,
            capture_output=True,
            check=False,
        )

    def test_whitelist_is_exactly_the_control_plane_contract(self) -> None:
        self.assertEqual(
            set(UPDATER.WHITELIST),
            {
                "EMAIL_ENABLED",
                "SMTP_HOST",
                "SMTP_PORT",
                "SMTP_USER",
                "SMTP_PASS",
                "SMTP_FROM",
                "FRONTEND_URL",
                "CLOUDFLARE_API_TOKEN",
                "CLOUDFLARE_ZONE_ID",
                "SENTRY_DSN",
                "SENTRY_ENABLED",
                "SENTRY_ENVIRONMENT",
                "SENTRY_TRACES_SAMPLE_RATE",
                "BACKUP_DIR",
                "PUBLIC_COMANDA_TOKEN_SECRET",
                "PAYMENT_WEBHOOK_REQUIRE_SIGNATURE",
                "SUPER_ADMIN_HARD_DELETE_ENABLED",
            },
        )

    def write_patch(self, values: dict[str, str]) -> None:
        encoded = {
            key: base64.urlsafe_b64encode(value.encode()).decode().rstrip("=")
            for key, value in values.items()
        }
        self.patch_file.write_text(
            json.dumps({"version": 1, "encoding": "base64url", "values": encoded}),
            encoding="utf-8",
        )

    def test_existing_and_missing_keys_round_trip_special_characters(self) -> None:
        value = "pipe|amp&slash\\/equals=hash#dollar$ spaces 'single' \"double\" colon:"
        self.env_file.write_text("SMTP_PASS=old\nOTHER=value\n", encoding="utf-8")
        result = self.run_cli("prepare", "--output", str(self.patch_file), extra_env={"SMTP_PASS": value})
        self.assertEqual(result.returncode, 0, result.stderr)
        result = self.run_cli("apply", "--patch", str(self.patch_file), "--env-file", str(self.env_file))
        self.assertEqual(result.returncode, 0, result.stderr)
        updated = self.env_file.read_text(encoding="utf-8")
        self.assertIn("SMTP_PASS=", updated)
        self.assertEqual(UPDATER._parse_serialized_value(updated.splitlines(keepends=True)[0]), value)
        self.assertIn("OTHER=value\n", updated)

    def test_round_trip_through_backend_dotenv_parser_when_installed(self) -> None:
        dotenv_entry = ROOT / "backend" / "node_modules" / "dotenv"
        node = shutil.which("node")
        if node is None or not dotenv_entry.exists():
            self.skipTest("backend dotenv dependency is installed by the CI job before this test")
        value = "pipe|amp&slash\\/equals=hash#dollar$ spaces 'single' \"double\" colon:"
        self.env_file.write_text("SMTP_PASS=old\n", encoding="utf-8")
        result = self.run_cli("prepare", "--output", str(self.patch_file), extra_env={"SMTP_PASS": value})
        self.assertEqual(result.returncode, 0, result.stderr)
        result = self.run_cli("apply", "--patch", str(self.patch_file), "--env-file", str(self.env_file))
        self.assertEqual(result.returncode, 0, result.stderr)
        node_script = (
            "const dotenv=require(process.argv[1]);"
            "const fs=require('fs');"
            "process.stdout.write(JSON.stringify(dotenv.parse(fs.readFileSync(process.argv[2])).SMTP_PASS));"
        )
        parsed = subprocess.run(
            [node, "-e", node_script, str(dotenv_entry), str(self.env_file)],
            cwd=ROOT,
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertEqual(parsed.returncode, 0, parsed.stderr)
        self.assertEqual(json.loads(parsed.stdout), value)

    def test_optional_absent_does_not_replace_existing_value(self) -> None:
        original = "SMTP_PASS=keep-me\n"
        self.env_file.write_text(original, encoding="utf-8")
        inherited = os.environ.get("FRONTEND_URL")
        os.environ["FRONTEND_URL"] = "http://ci-parent.example"
        try:
            result = self.run_cli("prepare", "--output", str(self.patch_file), extra_env={"SMTP_PASS": ""})
            self.assertEqual(result.returncode, 0, result.stderr)
            result = self.run_cli("apply", "--patch", str(self.patch_file), "--env-file", str(self.env_file))
            self.assertEqual(result.returncode, 0, result.stderr)
        finally:
            if inherited is None:
                os.environ.pop("FRONTEND_URL", None)
            else:
                os.environ["FRONTEND_URL"] = inherited
        self.assertEqual(self.env_file.read_text(encoding="utf-8"), original)

    def test_cli_harness_does_not_inherit_parent_whitelisted_env(self) -> None:
        inherited = os.environ.get("FRONTEND_URL")
        os.environ["FRONTEND_URL"] = "http://ci-parent.example"
        try:
            result = self.run_cli(
                "prepare",
                "--output",
                str(self.patch_file),
                extra_env={"SMTP_PASS": "controlled"},
            )
        finally:
            if inherited is None:
                os.environ.pop("FRONTEND_URL", None)
            else:
                os.environ["FRONTEND_URL"] = inherited
        self.assertEqual(result.returncode, 0, result.stderr)
        payload = json.loads(self.patch_file.read_text(encoding="utf-8"))
        self.assertEqual(set(payload["values"]), {"SMTP_PASS"})

    def test_prepare_includes_multiple_explicit_whitelisted_keys(self) -> None:
        result = self.run_cli(
            "prepare",
            "--output",
            str(self.patch_file),
            extra_env={"SMTP_PASS": "secret", "FRONTEND_URL": "https://example.test"},
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        payload = json.loads(self.patch_file.read_text(encoding="utf-8"))
        self.assertEqual(set(payload["values"]), {"SMTP_PASS", "FRONTEND_URL"})
        self.assertEqual(
            payload["values"]["SMTP_PASS"],
            base64.urlsafe_b64encode(b"secret").decode().rstrip("="),
        )
        self.assertEqual(
            payload["values"]["FRONTEND_URL"],
            base64.urlsafe_b64encode(b"https://example.test").decode().rstrip("="),
        )

    def test_duplicate_target_fails_and_original_is_byte_identical(self) -> None:
        original = b"SMTP_PASS=one\nSMTP_PASS=two\n"
        self.env_file.write_bytes(original)
        self.write_patch({"SMTP_PASS": "replacement"})
        result = self.run_cli("apply", "--patch", str(self.patch_file), "--env-file", str(self.env_file))
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.env_file.read_bytes(), original)
        self.assertNotIn("replacement", result.stdout + result.stderr)

    def test_unknown_key_and_invalid_base64_fail_closed(self) -> None:
        self.env_file.write_text("SMTP_HOST=old\n", encoding="utf-8")
        self.patch_file.write_text(
            json.dumps({"version": 1, "encoding": "base64url", "values": {"NOT_ALLOWED": "eA"}}),
            encoding="utf-8",
        )
        result = self.run_cli("apply", "--patch", str(self.patch_file), "--env-file", str(self.env_file))
        self.assertNotEqual(result.returncode, 0)

        self.write_patch({"SMTP_HOST": "valid"})
        payload = json.loads(self.patch_file.read_text(encoding="utf-8"))
        payload["values"]["SMTP_HOST"] = "not base64!"
        self.patch_file.write_text(json.dumps(payload), encoding="utf-8")
        result = self.run_cli("apply", "--patch", str(self.patch_file), "--env-file", str(self.env_file))
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.env_file.read_text(encoding="utf-8"), "SMTP_HOST=old\n")

    def test_newline_and_nul_are_rejected_without_secret_logging(self) -> None:
        self.env_file.write_text("SMTP_HOST=old\n", encoding="utf-8")
        result = self.run_cli("prepare", "--output", str(self.patch_file), extra_env={"SMTP_HOST": "line1\nline2"})
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.env_file.read_text(encoding="utf-8"), "SMTP_HOST=old\n")
        with self.assertRaises(UPDATER.SafeEnvError):
            UPDATER.encode_value("SMTP_HOST", "nul\x00value")
        for unsafe in ("line1\nline2",):
            secret = "UNSAFE-SECRET-" + str(len(unsafe))
            result = self.run_cli("prepare", "--output", str(self.patch_file), extra_env={"SMTP_HOST": unsafe})
            self.assertNotEqual(result.returncode, 0)
            self.assertNotIn(secret, result.stdout + result.stderr)
            self.assertEqual(self.env_file.read_text(encoding="utf-8"), "SMTP_HOST=old\n")

    def test_missing_env_fails(self) -> None:
        self.write_patch({"SMTP_HOST": "value"})
        result = self.run_cli("apply", "--patch", str(self.patch_file), "--env-file", str(self.env_file))
        self.assertNotEqual(result.returncode, 0)

    def test_file_mode_is_preserved(self) -> None:
        if os.name == "nt":
            self.skipTest("Windows does not expose POSIX file modes")
        self.env_file.write_text("SMTP_HOST=old\n", encoding="utf-8")
        os.chmod(self.env_file, 0o640)
        self.write_patch({"SMTP_HOST": "new"})
        result = self.run_cli("apply", "--patch", str(self.patch_file), "--env-file", str(self.env_file))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(stat.S_IMODE(self.env_file.stat().st_mode), 0o640)

    def test_prepare_uses_whitelist_and_logs_only_counts(self) -> None:
        if os.name == "nt":
            self.skipTest("Windows does not expose POSIX file modes")
        secret = "SECRET-DO-NOT-LOG"
        result = self.run_cli(
            "prepare",
            "--output",
            str(self.patch_file),
            extra_env={"SMTP_PASS": secret, "NOT_ALLOWED": "ignored"},
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn(secret, result.stdout + result.stderr)
        payload = json.loads(self.patch_file.read_text(encoding="utf-8"))
        self.assertEqual(set(payload["values"]), {"SMTP_PASS"})
        self.assertEqual(stat.S_IMODE(self.patch_file.stat().st_mode), 0o600)


if __name__ == "__main__":
    unittest.main()
