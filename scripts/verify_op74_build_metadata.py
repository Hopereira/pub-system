#!/usr/bin/env python3
"""Read BuildKit's image config digest without confusing it with a manifest digest."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any


DIGEST = re.compile(r"^sha256:[0-9a-f]{64}$")


def image_config_identity(metadata_path: Path) -> str:
    metadata: Any = json.loads(metadata_path.read_text(encoding="utf-8"))
    if not isinstance(metadata, dict):
        raise ValueError("invalid BuildKit metadata")

    config_digest = metadata.get("containerimage.config.digest")
    manifest_digest = metadata.get("containerimage.digest")
    if not isinstance(config_digest, str) or not DIGEST.fullmatch(config_digest):
        raise ValueError("invalid image config digest")
    if not isinstance(manifest_digest, str) or not DIGEST.fullmatch(manifest_digest):
        raise ValueError("invalid image manifest digest")

    descriptor = metadata.get("containerimage.descriptor")
    if descriptor is not None:
        if not isinstance(descriptor, dict):
            raise ValueError("invalid image descriptor")
        descriptor_digest = descriptor.get("digest")
        if not isinstance(descriptor_digest, str) or not DIGEST.fullmatch(descriptor_digest):
            raise ValueError("invalid image descriptor digest")
        annotations = descriptor.get("annotations", {})
        if not isinstance(annotations, dict):
            raise ValueError("invalid image descriptor annotations")
        annotated_config = annotations.get("config.digest")
        if annotated_config is not None and annotated_config != config_digest:
            raise ValueError("image config descriptor mismatch")

    return config_digest


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--metadata", required=True, type=Path)
    args = parser.parse_args()
    try:
        print(image_config_identity(args.metadata))
        return 0
    except ValueError as error:
        # Validation messages are fixed field labels; do not echo metadata values.
        print(f"OP74_BUILDKIT_METADATA_INVALID:{error}", file=sys.stderr)
        return 1
    except Exception:
        print("OP74_BUILDKIT_METADATA_INVALID:unreadable_metadata", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
