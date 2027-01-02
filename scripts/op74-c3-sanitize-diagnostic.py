#!/usr/bin/env python3
"""Allowlist C3 bootstrap diagnostics before the remote temporary stderr is removed."""
import json
import re
import sys
from pathlib import Path

ENV_KEYS = {
    "NODE_ENV", "DB_HOST", "DB_PORT", "DB_USER", "DB_PASSWORD", "DB_DATABASE", "DB_SSL",
    "BACKUP_DIR", "BACKUP_REQUIRE_GLOBAL_ARCHIVE", "BACKUP_CLI_DIAGNOSTICS", "GCS_BUCKET_NAME",
    "TENANT_RECOVERY_GCS_BUCKET_NAME", "TENANT_RECOVERY_GCS_KMS_KEY",
    "GLOBAL_BACKUP_GCS_WRITE_ENABLED", "GOOGLE_APPLICATION_CREDENTIALS",
}
CATEGORIES = {"ENV_VALIDATION", "DEPENDENCY_INJECTION", "DATABASE", "CONNECTION", "BOOTSTRAP", "C3_OPERATION", "UNAVAILABLE"}
PHASES = {"BOOTSTRAP", "PRE_BACKUP", "POST_BACKUP"}
OPERATIONAL_CODES = {
    "BACKUP_DIR_NOT_WRITABLE", "BACKUP_DIR_NOT_FOUND", "BACKUP_DIR_NOT_CONFIGURED",
    "PG_DUMP_NOT_FOUND", "DUMP_FAILED", "BACKUP_FAILED", "BACKUP_EMPTY_FILE",
    "BACKUP_INVALID_GZIP", "BACKUP_CHECKSUM_FAILED",
    "DATABASE_CONFIGURATION_FAILED", "PG_DUMP_VERSION_CHECK_FAILED", "PG_DUMP_VERSION_INCOMPATIBLE",
    "COVERAGE_BATCH_CREATE_FAILED", "BATCH_IMMUTABLE", "TENANT_MEMBERSHIP_CAPTURE_FAILED",
    "MEMBERSHIP_LIMIT_EXCEEDED", "PG_DUMP_EXECUTION_FAILED",
    "GZIP_PIPELINE_FAILED", "ARTIFACT_VALIDATION_FAILED", "ARTIFACT_CHECKSUM_FAILED",
    "ARTIFACT_CHECKSUM_MISMATCH", "MANIFEST_COUNT_MISMATCH", "MANIFEST_HASH_MISMATCH",
    "EXPORTER_DISCONNECTED", "ARTIFACT_HASH_FAILED",
    "ARTIFACT_PUBLICATION_FAILED", "BACKUP_RECORD_PERSISTENCE_FAILED", "MEMBERSHIP_PERSISTENCE_FAILED",
    "GCS_PUBLICATION_FAILED", "GCS_READBACK_FAILED", "FINAL_VERIFICATION_FAILED",
    "SNAPSHOT_EXPORT_FAILED", "MEMBERSHIP_CAPTURE_FAILED", "MEMBERSHIP_PERSIST_FAILED",
    "BACKUP_RECORD_BIND_FAILED", "C3_GLOBAL_ARCHIVE_REQUIRED", "UNAVAILABLE",
}
IDENT = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]{0,63}\Z")
FRAME_FUNCTION = re.compile(r"[A-Za-z_$][A-Za-z0-9_.$<>-]{0,127}\Z")
CODE = re.compile(r"[A-Za-z0-9_-]{1,64}\Z")
FRAME_FILE = re.compile(r"(?:dist/src|node_modules/@nestjs/(?:core|common|config|typeorm))/[A-Za-z0-9_./-]+\.js\Z")


def sanitize_diagnostic(value):
    if not isinstance(value, dict) or set(value) != {"version", "phase", "category", "exceptionName", "code", "environmentKeys", "provider", "module", "frames"}:
        raise ValueError("invalid diagnostic shape")
    if value["version"] != 1 or value["phase"] not in PHASES or value["category"] not in CATEGORIES:
        raise ValueError("invalid diagnostic category")
    exception_name, code = value["exceptionName"], value["code"]
    if not isinstance(exception_name, str) or not IDENT.fullmatch(exception_name):
        raise ValueError("invalid exception name")
    if code is not None and (not isinstance(code, str) or not CODE.fullmatch(code) or code not in OPERATIONAL_CODES):
        raise ValueError("invalid exception code")
    env_keys = value["environmentKeys"]
    if not isinstance(env_keys, list) or len(env_keys) > len(ENV_KEYS) or any(k not in ENV_KEYS for k in env_keys):
        raise ValueError("invalid environment keys")
    for field in ("provider", "module"):
        if value[field] is not None and (not isinstance(value[field], str) or not IDENT.fullmatch(value[field])):
            raise ValueError("invalid framework identifier")
    frames = value["frames"]
    if not isinstance(frames, list) or len(frames) > 6:
        raise ValueError("invalid frame count")
    safe_frames = []
    for frame in frames:
        if not isinstance(frame, dict) or set(frame) != {"function", "file", "line"}:
            raise ValueError("invalid frame")
        if (not isinstance(frame["function"], str) or not FRAME_FUNCTION.fullmatch(frame["function"])
                or not isinstance(frame["file"], str) or not FRAME_FILE.fullmatch(frame["file"])
                or ".." in frame["file"].split("/")
                or not isinstance(frame["line"], int) or not 1 <= frame["line"] <= 999999):
            raise ValueError("invalid frame fields")
        safe_frames.append({"function": frame["function"], "file": frame["file"], "line": frame["line"]})
    return {"version": 1, "phase": value["phase"], "category": value["category"], "exceptionName": exception_name,
            "code": code, "environmentKeys": sorted(set(env_keys)), "provider": value["provider"],
            "module": value["module"], "frames": safe_frames}


def parse_marker(path):
    source = Path(path)
    if source.stat().st_size > 262144:
        return None
    with source.open("rb") as stream:
        lines = stream.read(262145).decode("utf-8", errors="replace").splitlines()
    markers = [line[len("C3_DIAGNOSTIC="):] for line in lines if line.startswith("C3_DIAGNOSTIC=")]
    if len(markers) != 1 or len(markers[0].encode("utf-8")) > 3072:
        return None
    try:
        return sanitize_diagnostic(json.loads(markers[0]))
    except (ValueError, TypeError, json.JSONDecodeError):
        return None


def main():
    if len(sys.argv) != 3 or sys.argv[1] != "parse-marker":
        return 2
    print(json.dumps(parse_marker(sys.argv[2]), sort_keys=True, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
