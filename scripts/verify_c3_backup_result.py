#!/usr/bin/env python3
"""Verify the exact local and GCS evidence emitted by the C3 coordinator."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import stat
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


SHA256 = re.compile(r"^[a-f0-9]{64}$")
UUID = re.compile(r"^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$")
BACKUP_NAME = re.compile(r"^pub_system_manual_[0-9TZ_-]+_[0-9a-f-]{36}\.sql\.gz$")


def verify(
    result_text: str,
    backup_dir: Path,
    release_sha: str,
    workflow_run_id: str,
    archive_bucket: str,
    source_media_bucket: str,
) -> dict[str, Any]:
    result = json.loads(result_text)
    name = result["fileName"]
    checksum = result["checksumSha256"]
    archive = result["globalArchiveVerification"]

    if not isinstance(name, str) or not BACKUP_NAME.fullmatch(name):
        raise ValueError("invalid backup filename")
    if not isinstance(checksum, str) or not SHA256.fullmatch(checksum):
        raise ValueError("invalid database checksum")
    if result.get("c3Verified") is not True:
        raise ValueError("C3 was not verified")
    if not UUID.fullmatch(result.get("backupRunId", "")):
        raise ValueError("invalid backup run identifier")
    if not UUID.fullmatch(result.get("coverageBatchId", "")):
        raise ValueError("invalid coverage batch identifier")
    if not isinstance(archive, dict) or archive.get("status") != "VERIFIED" or archive.get("kmsProtected") is not True:
        raise ValueError("private archive was not read-verified under CMEK")
    if not SHA256.fullmatch(archive.get("manifestSha256", "")):
        raise ValueError("invalid archive manifest checksum")
    if not SHA256.fullmatch(archive.get("checksumsSha256", "")):
        raise ValueError("invalid archive checksums checksum")
    expected_prefix = f"global-recovery/backups/{result['backupRunId']}/"
    if archive.get("objectPrefix") != expected_prefix:
        raise ValueError("archive prefix does not match backup run")
    media_count = archive.get("mediaObjectCount")
    verified_count = archive.get("verifiedObjectCount")
    if not isinstance(media_count, int) or media_count < 0 or verified_count != media_count + 1:
        raise ValueError("archive object inventory is incomplete")
    if not archive_bucket or not source_media_bucket or archive_bucket == source_media_bucket:
        raise ValueError("archive bucket is not distinct from source media bucket")

    path = backup_dir / name
    sidecar = backup_dir / f"{name}.sha256"
    if not path.is_file() or not sidecar.is_file():
        raise ValueError("local backup or checksum sidecar is missing")
    expected_size = result.get("fileSizeBytes")
    if not isinstance(expected_size, int) or expected_size <= 0 or path.stat().st_size != expected_size:
        raise ValueError("local backup size mismatch")

    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    if digest.hexdigest() != checksum:
        raise ValueError("local backup checksum mismatch")
    if sidecar.read_text(encoding="utf-8").strip() != f"{checksum}  {name}":
        raise ValueError("local checksum sidecar mismatch")

    return {
        "schemaVersion": 1,
        "verifiedAt": datetime.now(timezone.utc).isoformat(),
        "candidateSha": release_sha,
        "workflowRunId": workflow_run_id,
        "archiveBucket": archive_bucket,
        "sourceMediaBucket": source_media_bucket,
        "backupRunId": result["backupRunId"],
        "coverageBatchId": result["coverageBatchId"],
        "databaseFileName": name,
        "databaseSizeBytes": expected_size,
        "databaseSha256": checksum,
        "tenantCount": result.get("tenantCount"),
        "mediaObjectCount": media_count,
        "verifiedObjectCount": verified_count,
        "manifestSha256": archive["manifestSha256"],
        "checksumsSha256": archive["checksumsSha256"],
        "objectPrefix": archive["objectPrefix"],
        "kmsProtected": True,
        "archiveStatus": "VERIFIED",
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--result-file", required=True)
    parser.add_argument("--backup-dir", required=True)
    parser.add_argument("--release-sha", required=True)
    parser.add_argument("--workflow-run-id", required=True)
    parser.add_argument("--archive-bucket", required=True)
    parser.add_argument("--source-media-bucket", required=True)
    parser.add_argument("--receipt", required=True)
    args = parser.parse_args()

    try:
        if not re.fullmatch(r"[a-f0-9]{40}", args.release_sha) or not re.fullmatch(r"[0-9]+", args.workflow_run_id):
            raise ValueError("invalid workflow identity")
        result_lines = [
            line.removeprefix("C3_BACKUP_RESULT=").strip()
            for line in Path(args.result_file).read_text(encoding="utf-8").splitlines()
            if line.startswith("C3_BACKUP_RESULT=")
        ]
        if len(result_lines) != 1:
            raise ValueError("C3 result marker missing or duplicated")
        receipt = verify(
            result_lines[0],
            Path(args.backup_dir),
            args.release_sha,
            args.workflow_run_id,
            args.archive_bucket,
            args.source_media_bucket,
        )
        receipt_path = Path(args.receipt)
        receipt_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        os.chmod(receipt_path.parent, 0o700)
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
        fd = os.open(receipt_path, flags, stat.S_IRUSR | stat.S_IWUSR)
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            json.dump(receipt, stream, sort_keys=True, separators=(",", ":"))
            stream.write("\n")
        print("C3_RECEIPT_VERIFIED")
        return 0
    except Exception:
        print("C3_RESULT_INVALID", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
