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

    def _is_ci(self) -> bool:
        return os.environ.get("CI", "").lower() == "true"

    def _docker_image_or_skip(self) -> tuple[str, str]:
        docker = shutil.which("docker")
        if docker is None:
            if self._is_ci():
                self.fail("Docker contract probe requires Docker on the GitHub-hosted runner")
            self.skipTest("Docker is not available locally")

        version = subprocess.run(
            [docker, "--version"],
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertEqual(version.returncode, 0, version.stderr)
        for image in ("redis:7-alpine", "postgres:17-alpine"):
            inspected = subprocess.run(
                [docker, "image", "inspect", image],
                text=True,
                capture_output=True,
                check=False,
            )
            if inspected.returncode == 0:
                return docker, image

        message = "No approved local Docker image is available; refusing an implicit pull"
        if self._is_ci():
            self.fail(message)
        self.skipTest(message)

    def _run_docker_env_file(
        self,
        docker: str,
        env_file: Path,
        image: str,
        keys: tuple[str, ...],
    ) -> dict[str, str]:
        result = subprocess.run(
            [
                docker,
                "run",
                "--rm",
                "--network",
                "none",
                "--env-file",
                str(env_file),
                "--entrypoint",
                "env",
                image,
            ],
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        wanted = set(keys)
        observed: dict[str, str] = {}
        for line in result.stdout.splitlines():
            key, separator, value = line.partition("=")
            if separator and key in wanted:
                observed[key] = value
        self.assertEqual(set(observed), wanted, result.stdout)
        return observed

    def _render_docker_env(self, env_file: Path | None = None) -> Path:
        source = env_file or self.env_file
        output = self.root / "docker-runtime.env"
        result = subprocess.run(
            [
                sys.executable,
                str(SCRIPT),
                "render-docker-env",
                "--env-file",
                str(source),
                "--output",
                str(output),
            ],
            cwd=ROOT,
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        return output

    def _render_result(
        self,
        source: Path,
        output: Path | None = None,
        role: str = "all",
        runtime_env_file: Path | None = None,
    ) -> subprocess.CompletedProcess[str]:
        destination = output or (self.root / "rendered.env")
        command = [
            sys.executable,
            str(SCRIPT),
            "render-docker-env",
            "--env-file",
            str(source),
            "--output",
            str(destination),
            "--role",
            role,
        ]
        if runtime_env_file is not None:
            command.extend(["--runtime-env-file", str(runtime_env_file)])
        return subprocess.run(
            command,
            cwd=ROOT,
            text=True,
            capture_output=True,
            check=False,
        )

    def test_migration_and_runtime_docker_projections_are_disjoint(self) -> None:
        runtime_marker = "runtime-secret-marker"
        migration_marker = "migration-secret-marker"
        source = self.root / "combined.env"
        source.write_text(
            "DB_HOST=postgres\nDB_PORT=5432\nDB_DATABASE=pubsystem\n"
            f"DB_USER=app_role\nDB_PASSWORD={runtime_marker}\n"
            f"DB_MIGRATION_USER=migration_role\nDB_MIGRATION_PASSWORD={migration_marker}\n"
            "DB_RUNTIME_USER=app_role\n"
            "POSTGRES_USER=bootstrap_role\nPOSTGRES_DB=bootstrap_db\n"
            "POSTGRES_PASSWORD=bootstrap-secret-marker\n"
            "DB_RUNTIME_PRIVILEGES_APPLY=true\n"
            "JWT_SECRET=application-secret-marker\n",
            encoding="utf-8",
        )

        runtime_path = self.root / "runtime.env"
        runtime_result = self._render_result(source, runtime_path, "runtime")
        self.assertEqual(runtime_result.returncode, 0, runtime_result.stderr)
        runtime = runtime_path.read_text(encoding="utf-8")
        self.assertIn("DB_USER=app_role", runtime)
        self.assertIn(f"DB_PASSWORD={runtime_marker}", runtime)
        self.assertNotIn("DB_MIGRATION_USER", runtime)
        self.assertNotIn("DB_RUNTIME_PRIVILEGES_APPLY", runtime)
        self.assertNotIn("DB_RUNTIME_USER", runtime)
        self.assertNotIn("POSTGRES_USER", runtime)
        self.assertNotIn("POSTGRES_PASSWORD", runtime)
        self.assertNotIn("bootstrap-secret-marker", runtime)
        self.assertNotIn(migration_marker, runtime)

        migration_path = self.root / "migration.env"
        migration_result = self._render_result(source, migration_path, "migration")
        self.assertEqual(migration_result.returncode, 0, migration_result.stderr)
        migration = migration_path.read_text(encoding="utf-8")
        self.assertIn("DB_MIGRATION_USER=migration_role", migration)
        self.assertIn(f"DB_MIGRATION_PASSWORD={migration_marker}", migration)
        self.assertIn("DB_RUNTIME_USER=app_role", migration)
        self.assertIn("TENANT_RECOVERY_APP_ROLE=app_role", migration)
        self.assertIn("DB_RUNTIME_PRIVILEGES_APPLY=true", migration)
        self.assertIn("DB_HOST=postgres", migration)
        self.assertNotIn("DB_USER=app_role", migration)
        self.assertNotIn(runtime_marker, migration)
        self.assertNotIn("JWT_SECRET", migration)

    def test_migration_projection_fails_closed_without_migration_credentials(self) -> None:
        marker = "must-not-be-logged"
        source = self.root / "incomplete-migration.env"
        source.write_text(
            f"DB_HOST=postgres\nDB_DATABASE=pubsystem\nDB_PASSWORD={marker}\n",
            encoding="utf-8",
        )
        result = self._render_result(source, role="migration")
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn(marker, result.stdout + result.stderr)

    def test_migration_projection_checks_separate_runtime_role_name(self) -> None:
        migration = self.root / "migration-only.env"
        migration.write_text(
            "DB_HOST=postgres\nDB_DATABASE=pubsystem\n"
            "DB_MIGRATION_USER=migration_role\n"
            "DB_MIGRATION_PASSWORD=migration-secret-marker\n"
            "DB_RUNTIME_PRIVILEGES_APPLY=true\n",
            encoding="utf-8",
        )
        runtime = self.root / "runtime-role.env"
        runtime.write_text("DB_USER=app_role\nDB_PASSWORD=runtime-secret-marker\n", encoding="utf-8")
        output = self.root / "migration-projection.env"
        result = self._render_result(migration, output, "migration", runtime)
        self.assertEqual(result.returncode, 0, result.stderr)
        projected = output.read_text(encoding="utf-8")
        self.assertIn("DB_RUNTIME_USER=app_role", projected)
        self.assertIn("DB_RUNTIME_PRIVILEGES_APPLY=true", projected)
        self.assertNotIn("DB_USER=app_role", projected)
        self.assertNotIn("runtime-secret-marker", projected)

        migration.write_text(
            "DB_HOST=postgres\nDB_DATABASE=pubsystem\n"
            "DB_MIGRATION_USER=migration_role\n"
            "DB_MIGRATION_PASSWORD=migration-secret-marker\n"
            "DB_RUNTIME_PRIVILEGES_APPLY=true\n"
            "TENANT_RECOVERY_APP_ROLE=wrong_role\n",
            encoding="utf-8",
        )
        runtime.write_text("DB_USER=app_role\nDB_PASSWORD=runtime-secret-marker\n", encoding="utf-8")
        mismatch = self._render_result(migration, output, "migration", runtime)
        self.assertNotEqual(mismatch.returncode, 0)

        migration.write_text(
            "DB_HOST=postgres\nDB_DATABASE=pubsystem\n"
            "DB_MIGRATION_USER=migration_role\n"
            "DB_MIGRATION_PASSWORD=migration-secret-marker\n"
            "DB_RUNTIME_PRIVILEGES_APPLY=true\n"
            "TENANT_RECOVERY_APP_ROLE=app_role\n",
            encoding="utf-8",
        )
        runtime.write_text("DB_USER=migration_role\nDB_PASSWORD=runtime-secret-marker\n", encoding="utf-8")
        failed = self._render_result(migration, output, "migration", runtime)
        self.assertNotEqual(failed.returncode, 0)
        self.assertNotIn("migration-secret-marker", failed.stdout + failed.stderr)

        migration.write_text(
            "DB_HOST=postgres\nDB_DATABASE=pubsystem\n"
            "DB_MIGRATION_USER=migration_role\n"
            "DB_MIGRATION_PASSWORD=migration-secret-marker\n"
            "DB_RUNTIME_PRIVILEGES_APPLY=false\n",
            encoding="utf-8",
        )
        failed_gate = self._render_result(migration, output, "migration", runtime)
        self.assertNotEqual(failed_gate.returncode, 0)
        self.assertNotIn("migration-secret-marker", failed_gate.stdout + failed_gate.stderr)

        runtime.write_text("DB_USER=app_role\nDB_PASSWORD=same-password\n", encoding="utf-8")
        migration.write_text(
            "DB_HOST=postgres\nDB_DATABASE=pubsystem\n"
            "DB_MIGRATION_USER=migration_role\n"
            "DB_MIGRATION_PASSWORD=same-password\n"
            "DB_RUNTIME_PRIVILEGES_APPLY=true\n",
            encoding="utf-8",
        )
        failed_password = self._render_result(migration, output, "migration", runtime)
        self.assertNotEqual(failed_password.returncode, 0)
        self.assertNotIn("same-password", failed_password.stdout + failed_password.stderr)

    def _apply_dummy_values(self, values: dict[str, str]) -> None:
        self.env_file.write_text(
            "".join(f"{key}=old\n" for key in values),
            encoding="utf-8",
        )
        result = self.run_cli("prepare", "--output", str(self.patch_file), extra_env=values)
        self.assertEqual(result.returncode, 0, result.stderr)
        result = self.run_cli(
            "apply",
            "--patch",
            str(self.patch_file),
            "--env-file",
            str(self.env_file),
        )
        self.assertEqual(result.returncode, 0, result.stderr)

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
                "TENANT_RECOVERY_GCS_BUCKET_NAME",
                "TENANT_RECOVERY_GCS_KMS_KEY",
                "GLOBAL_BACKUP_GCS_WRITE_ENABLED",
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

    def test_render_docker_env_preserves_canonical_dotenv_semantics_as_raw_values(self) -> None:
        values = {
            "FRONTEND_URL": "https://example.test",
            "SENTRY_ENABLED": "true",
            "EMAIL_ENABLED": "false",
            "SMTP_PORT": "587",
            "SENTRY_TRACES_SAMPLE_RATE": "0",
            "PAYMENT_WEBHOOK_REQUIRE_SIGNATURE": "true",
            "SPECIAL_EQUALS": "a=b",
            "SPECIAL_HASH": "value#fragment",
            "SPECIAL_DOLLAR": "$VALUE",
            "SPECIAL_BACKSLASH": r"a\b",
            "SPECIAL_SINGLE": "a'b",
            "SPECIAL_DOUBLE": 'a"b',
            "SPECIAL_SPACES": "a b c",
        }
        canonical = self.root / "canonical.env"
        canonical.write_text(
            "\n".join(
                f"{key}={UPDATER._dotenv_quote(value)}" for key, value in values.items()
            )
            + "\n",
            encoding="utf-8",
        )

        output = self._render_docker_env(canonical)
        rendered = {}
        for line in output.read_text(encoding="utf-8").splitlines():
            key, separator, value = line.partition("=")
            self.assertTrue(separator)
            rendered[key] = value

        self.assertEqual(rendered, values)
        self.assertNotIn("FRONTEND_URL='", output.read_text(encoding="utf-8"))
        if os.name != "nt":
            self.assertEqual(stat.S_IMODE(output.stat().st_mode), 0o600)

    def test_render_docker_env_rejects_unsafe_malformed_and_duplicate_input(self) -> None:
        for invalid in (
            "KEY=value\x00marker\n",
            "KEY=value\nKEY=other\n",
            "KEY='unclosed\n",
            "KEY='ambiguous'junk\n",
            "KEY=value\nnot an assignment\n",
            "INVALID-KEY=value\n",
        ):
            source = self.root / "invalid.env"
            source.write_text(invalid, encoding="utf-8")
            result = self._render_result(source)
            self.assertNotEqual(result.returncode, 0, invalid)
            self.assertNotIn("marker", result.stdout + result.stderr)

        for unsafe in ("KEY=line\nvalue\n", "KEY=line\rvalue\n"):
            source = self.root / "unsafe.env"
            source.write_bytes(unsafe.encode("utf-8"))
            result = self._render_result(source)
            self.assertNotEqual(result.returncode, 0, unsafe.encode("unicode_escape"))

    def test_render_docker_env_round_trip_in_container(self) -> None:
        docker, image = self._docker_image_or_skip()
        values = {
            "FRONTEND_URL": "https://example.test",
            "SENTRY_ENABLED": "true",
            "EMAIL_ENABLED": "false",
            "SMTP_PORT": "587",
            "SENTRY_TRACES_SAMPLE_RATE": "0",
            "PAYMENT_WEBHOOK_REQUIRE_SIGNATURE": "true",
            "SPECIAL_EQUALS": "a=b",
            "SPECIAL_HASH": "value#fragment",
            "SPECIAL_DOLLAR": "$VALUE",
            "SPECIAL_BACKSLASH": r"a\b",
            "SPECIAL_SINGLE": "a'b",
            "SPECIAL_DOUBLE": 'a"b',
            "SPECIAL_SPACES": "a b c",
        }
        canonical = self.root / "canonical.env"
        canonical.write_text(
            "\n".join(
                f"{key}={UPDATER._dotenv_quote(value)}" for key, value in values.items()
            )
            + "\n",
            encoding="utf-8",
        )
        output = self._render_docker_env(canonical)
        observed = self._run_docker_env_file(docker, output, image, tuple(values))
        self.assertEqual(observed, values)

    def test_render_docker_env_round_trip_in_compose_when_available(self) -> None:
        docker, image = self._docker_image_or_skip()
        version = subprocess.run(
            [docker, "compose", "version"],
            text=True,
            capture_output=True,
            check=False,
        )
        if version.returncode != 0:
            self.skipTest("Docker Compose is not available without installing a dependency")

        values = {
            "FRONTEND_URL": "https://example.test",
            "SENTRY_ENABLED": "true",
            "SMTP_PORT": "587",
            "SPECIAL": "a=b#c $VALUE a\\b 'quote' \"double\" space",
        }
        canonical = self.root / "canonical.env"
        canonical.write_text(
            "\n".join(
                f"{key}={UPDATER._dotenv_quote(value)}" for key, value in values.items()
            )
            + "\n",
            encoding="utf-8",
        )
        output = self._render_docker_env(canonical)
        compose_file = self.root / "compose.yml"
        compose_file.write_text(
            "services:\n"
            "  probe:\n"
            f"    image: {image}\n"
            "    env_file:\n"
            "      - path: docker-runtime.env\n"
            "        format: raw\n"
            "    command:\n"
            "      - sh\n"
            "      - -c\n"
            "      - |\n"
            "        printf 'FRONTEND_URL=%s\\nSENTRY_ENABLED=%s\\nSMTP_PORT=%s\\nSPECIAL=%s\\n' \"$$FRONTEND_URL\" \"$$SENTRY_ENABLED\" \"$$SMTP_PORT\" \"$$SPECIAL\"\n",
            encoding="utf-8",
        )
        result = subprocess.run(
            [
                docker,
                "compose",
                "--ansi",
                "never",
                "--project-directory",
                str(self.root),
                "-f",
                str(compose_file),
                "run",
                "--rm",
                "--no-deps",
                "--pull",
                "never",
                "probe",
            ],
            cwd=self.root,
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        observed = {}
        for line in result.stdout.splitlines():
            key, separator, value = line.partition("=")
            if separator and key in values:
                observed[key] = value
        self.assertEqual(observed, values)

    def test_render_docker_env_never_logs_synthetic_secret_values(self) -> None:
        marker = "SECRET-DO-NOT-LOG-123"
        source = self.root / "secret.env"
        source.write_text(
            f"SMTP_PASS='{marker}'\nBROKEN='unclosed\n",
            encoding="utf-8",
        )
        result = self._render_result(source)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn(marker, result.stdout + result.stderr)

    def test_deploy_and_rollback_use_docker_projection_not_canonical_env(self) -> None:
        deploy = (ROOT / "scripts" / "deploy-blue-green.sh").read_text(encoding="utf-8")
        rollback = (ROOT / "scripts" / "rollback.sh").read_text(encoding="utf-8")
        self.assertIn("render-docker-env", deploy)
        self.assertIn('--env-file "${DOCKER_ENV_FILE}"', deploy)
        deploy_run = deploy[deploy.index("docker run -d") :]
        self.assertNotIn('--env-file "${ENV_FILE}"', deploy_run)
        self.assertIn("render-docker-env", rollback)
        self.assertIn('--env-file "${DOCKER_ENV_FILE}"', rollback)
        rollback_run = rollback[rollback.index("docker run -d") :]
        self.assertNotIn('--env-file "${PROJECT_DIR}/.env"', rollback_run)

    def test_shell_source_round_trip_for_safe_writer_values(self) -> None:
        if os.name == "nt":
            self.skipTest("shell source contract runs on the GitHub Ubuntu runner")
        bash = shutil.which("bash")
        if bash is None:
            if self._is_ci():
                self.fail("Shell source contract probe requires bash on CI")
            self.skipTest("bash is not available locally")
        values = {
            "FRONTEND_URL": "https://example.test",
            "SENTRY_ENABLED": "true",
            "SMTP_PORT": "587",
        }
        self._apply_dummy_values(values)
        script = (
            "set -a; . \"$1\"; set +a; "
            "printf 'FRONTEND_URL=%s\\nSENTRY_ENABLED=%s\\nSMTP_PORT=%s\\n' "
            "\"$FRONTEND_URL\" \"$SENTRY_ENABLED\" \"$SMTP_PORT\""
        )
        result = subprocess.run(
            [bash, "-c", script, "shell-contract", str(self.env_file)],
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            result.stdout,
            "FRONTEND_URL=https://example.test\nSENTRY_ENABLED=true\nSMTP_PORT=587\n",
        )

    def test_backtick_delimiter_is_detected_without_shell_execution(self) -> None:
        marker = "dummy'$(printf SHOULD_NOT_EXECUTE)"
        self._apply_dummy_values({"SMTP_PASS": marker})
        assignment = next(
            line for line in self.env_file.read_text(encoding="utf-8").splitlines() if line.startswith("SMTP_PASS=")
        )
        self.assertTrue(assignment.startswith("SMTP_PASS=`"))
        self.assertTrue(assignment.endswith("`"))
        self.assertIn("SHOULD_NOT_EXECUTE", assignment)

    def test_rendered_values_match_the_backend_joi_contract_when_installed(self) -> None:
        node = shutil.which("node")
        joi_entry = ROOT / "backend" / "node_modules" / "joi"
        if node is None or not joi_entry.exists():
            if self._is_ci():
                self.fail("Joi contract probe requires backend dependencies on CI")
            self.skipTest("backend Joi dependency is installed by the CI job before this test")

        values = {
            "FRONTEND_URL": "https://example.test",
            "SENTRY_ENABLED": "true",
            "SENTRY_DSN": "https://public.example.test/1",
            "SENTRY_TRACES_SAMPLE_RATE": "0",
            "EMAIL_ENABLED": "false",
            "SMTP_PORT": "587",
            "PAYMENT_WEBHOOK_REQUIRE_SIGNATURE": "true",
        }
        quoted = {key: f"'{value}'" for key, value in values.items()}
        node_script = (
            "const Joi=require(process.argv[1]);"
            "const schema=Joi.object({"
            "FRONTEND_URL:Joi.string().uri().required(),"
            "SENTRY_ENABLED:Joi.string().valid('true','false').default('false'),"
            "SENTRY_DSN:Joi.string().uri().optional(),"
            "SENTRY_TRACES_SAMPLE_RATE:Joi.number().min(0).max(1).default(0),"
            "EMAIL_ENABLED:Joi.string().valid('true','false').default('false'),"
            "SMTP_PORT:Joi.number().default(587),"
            "PAYMENT_WEBHOOK_REQUIRE_SIGNATURE:Joi.string().valid('true','false').default('true')"
            "});"
            "const raw=JSON.parse(process.argv[2]);"
            "const quoted=JSON.parse(process.argv[3]);"
            "process.stdout.write(JSON.stringify({raw:schema.validate(raw).error===undefined,quoted:schema.validate(quoted).error!==undefined}));"
        )
        result = subprocess.run(
            [node, "-e", node_script, str(joi_entry), json.dumps(values), json.dumps(quoted)],
            cwd=ROOT,
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), {"raw": True, "quoted": True})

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

    def test_recovery_gcs_values_are_paired_and_global_gate_fails_closed(self) -> None:
        bucket_only = self.run_cli(
            "prepare", "--output", str(self.patch_file),
            extra_env={"TENANT_RECOVERY_GCS_BUCKET_NAME": "pub-system-recovery-backups"},
        )
        self.assertNotEqual(bucket_only.returncode, 0)
        self.assertIn("configured together", bucket_only.stderr)

        gate_without_storage = self.run_cli(
            "prepare", "--output", str(self.patch_file),
            extra_env={"GLOBAL_BACKUP_GCS_WRITE_ENABLED": "true"},
        )
        self.assertNotEqual(gate_without_storage.returncode, 0)
        self.assertIn("require the recovery bucket", gate_without_storage.stderr)

        invalid_gate = self.run_cli(
            "prepare", "--output", str(self.patch_file),
            extra_env={"GLOBAL_BACKUP_GCS_WRITE_ENABLED": "yes"},
        )
        self.assertNotEqual(invalid_gate.returncode, 0)
        self.assertIn("exactly true or false", invalid_gate.stderr)

        noncanonical_gate = self.run_cli(
            "prepare", "--output", str(self.patch_file),
            extra_env={"GLOBAL_BACKUP_GCS_WRITE_ENABLED": "TRUE "},
        )
        self.assertNotEqual(noncanonical_gate.returncode, 0)
        self.assertIn("exactly true or false", noncanonical_gate.stderr)

    def test_recovery_gcs_settings_round_trip_in_safe_runtime_patch(self) -> None:
        values = {
            "TENANT_RECOVERY_GCS_BUCKET_NAME": "pub-system-recovery-backups",
            "TENANT_RECOVERY_GCS_KMS_KEY": "projects/p/locations/us-central1/keyRings/r/cryptoKeys/k",
            "GLOBAL_BACKUP_GCS_WRITE_ENABLED": "false",
        }
        self.env_file.write_text("DB_HOST=postgres\n", encoding="utf-8")
        result = self.run_cli("prepare", "--output", str(self.patch_file), extra_env=values)
        self.assertEqual(result.returncode, 0, result.stderr)
        result = self.run_cli("apply", "--patch", str(self.patch_file), "--env-file", str(self.env_file))
        self.assertEqual(result.returncode, 0, result.stderr)
        rendered_path = self.root / "runtime.env"
        result = self._render_result(self.env_file, rendered_path, "runtime")
        self.assertEqual(result.returncode, 0, result.stderr)
        rendered = rendered_path.read_text(encoding="utf-8")
        for key, value in values.items():
            self.assertIn(f"{key}={value}\n", rendered)


if __name__ == "__main__":
    unittest.main()
