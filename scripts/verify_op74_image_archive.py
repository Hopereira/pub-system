#!/usr/bin/env python3
"""Read the portable image-config identity from a docker-save archive."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import tarfile
from pathlib import Path
from typing import Any


SHA256 = re.compile(r"^[0-9a-f]{64}$")
REVISION = re.compile(r"^[0-9a-f]{40}$")
MAX_MANIFEST_BYTES = 1024 * 1024
MAX_CONFIG_BYTES = 4 * 1024 * 1024


def _read_regular_member(archive: tarfile.TarFile, name: str, limit: int) -> bytes:
    members = [member for member in archive.getmembers() if member.name == name]
    if len(members) != 1 or not members[0].isfile() or members[0].size > limit:
        raise ValueError("invalid image archive member")
    stream = archive.extractfile(members[0])
    if stream is None:
        raise ValueError("missing image archive member")
    content = stream.read(limit + 1)
    if len(content) != members[0].size or len(content) > limit:
        raise ValueError("invalid image archive member size")
    return content


def image_config_identity(archive_path: Path, expected_tag: str, expected_revision: str) -> str:
    if not re.fullmatch(r"pub-backend:op74-c3-[0-9]+", expected_tag):
        raise ValueError("invalid image tag")
    if not REVISION.fullmatch(expected_revision):
        raise ValueError("invalid release revision")

    with tarfile.open(archive_path, mode="r:gz") as archive:
        manifest_bytes = _read_regular_member(archive, "manifest.json", MAX_MANIFEST_BYTES)
        manifest: Any = json.loads(manifest_bytes)
        if not isinstance(manifest, list) or len(manifest) != 1 or not isinstance(manifest[0], dict):
            raise ValueError("invalid image manifest")

        image = manifest[0]
        config_name = image.get("Config")
        if not isinstance(config_name, str) or not re.fullmatch(r"[0-9a-f]{64}\.json", config_name):
            raise ValueError("invalid image config name")
        repo_tags = image.get("RepoTags")
        if not isinstance(repo_tags, list) or expected_tag not in repo_tags:
            raise ValueError("image archive tag mismatch")
        layers = image.get("Layers")
        if not isinstance(layers, list) or not layers:
            raise ValueError("image archive layers are missing")
        for layer_name in layers:
            if not isinstance(layer_name, str) or layer_name.startswith("/") or ".." in Path(layer_name).parts:
                raise ValueError("invalid image layer path")
            layer_members = [member for member in archive.getmembers() if member.name == layer_name]
            if len(layer_members) != 1 or not layer_members[0].isfile():
                raise ValueError("invalid image layer entry")

        config_bytes = _read_regular_member(archive, config_name, MAX_CONFIG_BYTES)
        config_digest = hashlib.sha256(config_bytes).hexdigest()
        if config_digest != config_name.removesuffix(".json"):
            raise ValueError("image config digest mismatch")
        config: Any = json.loads(config_bytes)
        if not isinstance(config, dict) or config.get("os") != "linux" or config.get("architecture") != "amd64":
            raise ValueError("image archive platform mismatch")
        labels = config.get("config", {}).get("Labels", {}) if isinstance(config.get("config"), dict) else {}
        if not isinstance(labels, dict) or labels.get("org.opencontainers.image.revision") != expected_revision:
            raise ValueError("image archive revision mismatch")

    if not SHA256.fullmatch(config_digest):
        raise ValueError("invalid image config digest")
    return f"sha256:{config_digest}"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--archive", required=True, type=Path)
    parser.add_argument("--tag", required=True)
    parser.add_argument("--revision", required=True)
    args = parser.parse_args()
    try:
        print(image_config_identity(args.archive, args.tag, args.revision))
        return 0
    except Exception:
        print("OP74_IMAGE_ARCHIVE_INVALID")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
