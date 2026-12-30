#!/usr/bin/env python3
"""Prepare and apply a fail-closed, atomic patch for the deploy .env file.

The patch is transport-safe base64url JSON.  Base64url is used only to avoid
shell/sed interpretation during transport; it is not encryption.
"""

from __future__ import annotations

import argparse
import base64
import binascii
import json
import os
import re
import stat
import sys
import tempfile
from pathlib import Path
from typing import Iterable


PATCH_VERSION = 1
PATCH_ENCODING = "base64url"
WHITELIST = (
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
)
WHITELIST_SET = frozenset(WHITELIST)
ASSIGNMENT_RE = re.compile(
    r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*="
)
BASE64URL_RE = re.compile(r"^[A-Za-z0-9_-]+$")


class SafeEnvError(ValueError):
    """An expected, non-secret-safe updater failure."""


def _reject_unsafe_value(key: str, value: str) -> None:
    if "\x00" in value:
        raise SafeEnvError(f"value for {key} contains NUL")
    if "\r" in value or "\n" in value:
        raise SafeEnvError(f"value for {key} contains CR/LF")


def encode_value(key: str, value: str) -> str:
    _reject_unsafe_value(key, value)
    encoded = base64.urlsafe_b64encode(value.encode("utf-8")).decode("ascii")
    return encoded.rstrip("=")


def decode_value(key: str, encoded: object) -> str:
    if not isinstance(encoded, str) or not encoded:
        raise SafeEnvError(f"invalid base64url for {key}")
    if not BASE64URL_RE.fullmatch(encoded):
        raise SafeEnvError(f"invalid base64url for {key}")

    padded = encoded + "=" * ((4 - len(encoded) % 4) % 4)
    try:
        raw = base64.b64decode(padded, altchars=b"-_", validate=True)
        value = raw.decode("utf-8")
    except (ValueError, UnicodeDecodeError, binascii.Error) as exc:
        raise SafeEnvError(f"invalid base64url for {key}") from exc

    if encode_value(key, value) != encoded:
        raise SafeEnvError(f"non-canonical base64url for {key}")
    return value


def _dotenv_quote(value: str) -> str:
    """Serialize using a dotenv quote delimiter absent from the value.

    The backend uses ``dotenv``. Its parser strips matching single, double or
    backtick delimiters, but deliberately retains backslashes inside quoted
    values (and expands ``\\n``/``\\r`` in double quotes). Selecting a delimiter
    that does not occur in the value therefore preserves the runtime value
    without relying on shell-style escaping.
    """

    for delimiter in ("'", "`", '"'):
        if delimiter not in value:
            if delimiter == '"' and ("\\n" in value or "\\r" in value):
                continue
            return delimiter + value + delimiter
    raise SafeEnvError("value cannot be represented safely in dotenv")


def _parse_serialized_value(line: str) -> str:
    """Parse the exact double-quoted form emitted by _dotenv_quote."""

    match = re.match(r"^[A-Za-z_][A-Za-z0-9_]*=(.*?)(?:\r?\n)?$", line)
    if not match:
        raise SafeEnvError("generated dotenv assignment is invalid")
    raw = match.group(1)
    if len(raw) < 2 or raw[0] not in ("'", '"', "`") or raw[-1] != raw[0]:
        raise SafeEnvError("generated dotenv value is not quoted")
    return raw[1:-1]


def _parse_canonical_assignment(line: str) -> tuple[str, str] | None:
    """Parse one canonical dotenv assignment without invoking a shell."""

    if "\x00" in line:
        raise SafeEnvError(".env contains NUL")
    content = line[:-2] if line.endswith("\r\n") else line.rstrip("\r\n")
    if not content.strip() or content.lstrip().startswith("#"):
        return None

    match = re.fullmatch(r"\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)", content)
    if not match:
        raise SafeEnvError("invalid .env assignment")

    key = match.group(1)
    raw = match.group(2).strip()
    if raw.startswith(("'", "`", '"')):
        delimiter = raw[0]
        if len(raw) < 2 or raw[-1] != delimiter:
            raise SafeEnvError(f"unclosed dotenv quote for {key}")
        value = raw[1:-1]
        if delimiter in value:
            raise SafeEnvError(f"ambiguous dotenv quote for {key}")
        if delimiter == '"':
            value = value.replace("\\n", "\n").replace("\\r", "\r")
    else:
        value = raw.strip()

    _reject_unsafe_value(key, value)
    return key, value


def _line_key(line: str) -> str | None:
    match = ASSIGNMENT_RE.match(line)
    if not match:
        return None
    key = match.group(1)
    return key if key in WHITELIST_SET else None


def _newline_for(lines: Iterable[str]) -> str:
    for line in lines:
        if line.endswith("\r\n"):
            return "\r\n"
    return "\n"


def _patch_values(patch_path: Path) -> dict[str, str]:
    try:
        with patch_path.open("r", encoding="utf-8") as patch_file:
            patch = json.load(patch_file)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise SafeEnvError("cannot read patch") from exc

    if not isinstance(patch, dict):
        raise SafeEnvError("patch must be an object")
    if patch.get("version") != PATCH_VERSION:
        raise SafeEnvError("unsupported patch version")
    if patch.get("encoding") != PATCH_ENCODING:
        raise SafeEnvError("unsupported patch encoding")
    values = patch.get("values")
    if not isinstance(values, dict):
        raise SafeEnvError("patch values must be an object")
    unknown = set(values) - WHITELIST_SET
    if unknown:
        raise SafeEnvError("patch contains an unknown key")

    decoded: dict[str, str] = {}
    for key in WHITELIST:
        if key in values:
            decoded[key] = decode_value(key, values[key])
    return decoded


def _read_env(env_path: Path) -> tuple[str, int]:
    try:
        mode = stat.S_IMODE(env_path.stat().st_mode)
        with env_path.open("r", encoding="utf-8", newline="") as env_file:
            text = env_file.read()
    except FileNotFoundError as exc:
        raise SafeEnvError(".env file is missing") from exc
    except (OSError, UnicodeDecodeError) as exc:
        raise SafeEnvError("cannot read .env file") from exc
    return text, mode


def _updated_env_text(text: str, values: dict[str, str]) -> str:
    lines = text.splitlines(keepends=True)
    indexes: dict[str, list[int]] = {key: [] for key in values}
    for index, line in enumerate(lines):
        key = _line_key(line)
        if key in indexes:
            indexes[key].append(index)

    duplicates = [key for key, matches in indexes.items() if len(matches) > 1]
    if duplicates:
        raise SafeEnvError("duplicate targeted key in .env")

    newline = _newline_for(lines)
    output = list(lines)
    for key, value in values.items():
        serialized = f"{key}={_dotenv_quote(value)}"
        matches = indexes[key]
        if matches:
            old_line = output[matches[0]]
            line_ending = "\r\n" if old_line.endswith("\r\n") else "\n" if old_line.endswith("\n") else ""
            output[matches[0]] = serialized + line_ending
        else:
            if output and not (output[-1].endswith("\n") or output[-1].endswith("\r")):
                output[-1] += newline
            output.append(serialized + newline)

    return "".join(output)


def _validate_generated_text(text: str, values: dict[str, str]) -> None:
    found: dict[str, list[str]] = {key: [] for key in values}
    for line in text.splitlines(keepends=True):
        key = _line_key(line)
        if key in found:
            found[key].append(_parse_serialized_value(line))
    for key, expected in values.items():
        if found[key] != [expected]:
            raise SafeEnvError(f"post-update validation failed for {key}")


def _atomic_write(path: Path, data: bytes, mode: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True) if path.name != ".env" else None
    fd, temp_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
    temp_path = Path(temp_name)
    try:
        try:
            if hasattr(os, "fchmod"):
                os.fchmod(fd, mode)
            else:
                os.chmod(temp_path, mode)
        finally:
            os.close(fd)
        with temp_path.open("wb") as output:
            output.write(data)
            output.flush()
            os.fsync(output.fileno())
        os.replace(temp_path, path)
        try:
            directory_fd = os.open(path.parent, os.O_RDONLY)
        except OSError:
            directory_fd = None
        if directory_fd is not None:
            try:
                os.fsync(directory_fd)
            finally:
                os.close(directory_fd)
    finally:
        try:
            temp_path.unlink()
        except FileNotFoundError:
            pass


def prepare(output_path: Path) -> None:
    bucket = os.environ.get("TENANT_RECOVERY_GCS_BUCKET_NAME", "").strip()
    kms_key = os.environ.get("TENANT_RECOVERY_GCS_KMS_KEY", "").strip()
    archive_enabled = os.environ.get("GLOBAL_BACKUP_GCS_WRITE_ENABLED", "").strip().lower()
    if bool(bucket) != bool(kms_key):
        raise SafeEnvError("tenant recovery bucket and KMS key must be configured together")
    if archive_enabled not in ("", "true", "false"):
        raise SafeEnvError("global backup GCS write gate must be true or false")
    if archive_enabled == "true" and not bucket:
        raise SafeEnvError("global backup GCS writes require the recovery bucket and KMS key")
    values = {
        key: encode_value(key, os.environ[key])
        for key in WHITELIST
        if os.environ.get(key, "") != ""
    }
    payload = {
        "version": PATCH_VERSION,
        "encoding": PATCH_ENCODING,
        "values": values,
    }
    data = (json.dumps(payload, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")
    _atomic_write(output_path, data, 0o600)
    print(f"prepared version={PATCH_VERSION} keys={len(values)}")


def apply_patch(patch_path: Path, env_path: Path) -> None:
    values = _patch_values(patch_path)
    original_text, mode = _read_env(env_path)
    updated_text = _updated_env_text(original_text, values)
    _validate_generated_text(updated_text, values)
    data = updated_text.encode("utf-8")
    _atomic_write(env_path, data, mode)
    final_text, final_mode = _read_env(env_path)
    if final_text != updated_text or final_mode != mode:
        raise SafeEnvError("final .env validation failed")
    print(f"applied version={PATCH_VERSION} keys={len(values)}")


def _docker_env_values(env_path: Path) -> dict[str, str]:
    text, _ = _read_env(env_path)
    values: dict[str, str] = {}
    for line in text.splitlines(keepends=True):
        parsed = _parse_canonical_assignment(line)
        if parsed is None:
            continue
        key, value = parsed
        if key in values:
            raise SafeEnvError(f"duplicate key in .env: {key}")
        values[key] = value
    return values


def render_docker_env(
    env_path: Path,
    output_path: Path,
    role: str = "all",
    runtime_env_path: Path | None = None,
) -> None:
    """Render a raw Docker env-file, optionally scoped to migration or app role."""

    values = _docker_env_values(env_path)

    migration_keys = {
        "DB_MIGRATION_USER",
        "DB_MIGRATION_PASSWORD",
        "DB_RUNTIME_PRIVILEGES_APPLY",
    }
    if role == "runtime":
        if runtime_env_path is not None:
            raise SafeEnvError("runtime projection does not accept another env file")
        values = {
            key: value
            for key, value in values.items()
            if key not in migration_keys
            and key != "DB_RUNTIME_USER"
            and not key.startswith("POSTGRES_")
        }
    elif role == "migration":
        required = (
            "DB_HOST",
            "DB_DATABASE",
            "DB_MIGRATION_USER",
            "DB_MIGRATION_PASSWORD",
            "DB_RUNTIME_PRIVILEGES_APPLY",
        )
        missing = sorted(key for key in required if not values.get(key, "").strip())
        if missing:
            raise SafeEnvError("migration env is missing required database role settings")
        if values["DB_RUNTIME_PRIVILEGES_APPLY"] != "true":
            raise SafeEnvError("migration env must explicitly enable the runtime privilege gate")
        runtime_values = _docker_env_values(runtime_env_path) if runtime_env_path else values
        runtime_user = runtime_values.get("DB_USER", "").strip()
        runtime_password = runtime_values.get("DB_PASSWORD", "")
        if not runtime_user or not runtime_password:
            raise SafeEnvError("runtime database credentials are required to verify migration role separation")
        if values.get("DB_MIGRATION_USER") == runtime_user:
            raise SafeEnvError("migration and runtime database roles must be distinct")
        if values.get("DB_MIGRATION_PASSWORD") == runtime_password:
            raise SafeEnvError("migration and runtime database passwords must be distinct")
        recovery_role = values.get("TENANT_RECOVERY_APP_ROLE", "").strip()
        if recovery_role and recovery_role != runtime_user:
            raise SafeEnvError("tenant recovery application role must match the runtime database role")
        selected = {key: values[key] for key in required}
        selected["DB_RUNTIME_USER"] = runtime_user
        selected["TENANT_RECOVERY_APP_ROLE"] = runtime_user
        for key in ("DB_PORT", "DB_SSL"):
            if key in values:
                selected[key] = values[key]
        values = selected
    elif role != "all":
        raise SafeEnvError("unsupported Docker env role")
    elif runtime_env_path is not None:
        raise SafeEnvError("role comparison is supported only for migration projection")

    rendered = "".join(f"{key}={value}\n" for key, value in values.items()).encode("utf-8")
    _atomic_write(output_path, rendered, 0o600)
    print(f"rendered docker-env version=1 keys={len(values)}")


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Safe versioned dotenv patch updater")
    subparsers = parser.add_subparsers(dest="command", required=True)

    prepare_parser = subparsers.add_parser("prepare", help="encode non-empty whitelisted environment values")
    prepare_parser.add_argument("--output", required=True, type=Path)

    apply_parser = subparsers.add_parser("apply", help="atomically apply a prepared patch")
    apply_parser.add_argument("--patch", required=True, type=Path)
    apply_parser.add_argument("--env-file", required=True, type=Path)

    render_parser = subparsers.add_parser(
        "render-docker-env",
        help="render canonical dotenv values for Docker --env-file",
    )
    render_parser.add_argument("--env-file", required=True, type=Path)
    render_parser.add_argument("--output", required=True, type=Path)
    render_parser.add_argument("--role", choices=("all", "runtime", "migration"), default="all")
    render_parser.add_argument("--runtime-env-file", type=Path)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    try:
        if args.command == "prepare":
            prepare(args.output)
        elif args.command == "apply":
            apply_patch(args.patch, args.env_file)
        else:
            render_docker_env(args.env_file, args.output, args.role, args.runtime_env_file)
    except (SafeEnvError, OSError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
