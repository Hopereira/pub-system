from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from scripts.verify_op74_build_metadata import image_config_identity


CONFIG_DIGEST = "sha256:" + "1" * 64
MANIFEST_DIGEST = "sha256:" + "2" * 64


def write_metadata(path: Path, *, config_digest: str = CONFIG_DIGEST, manifest_digest: str = MANIFEST_DIGEST) -> None:
    path.write_text(
        json.dumps(
            {
                "containerimage.config.digest": config_digest,
                "containerimage.digest": manifest_digest,
                "containerimage.descriptor": {
                    "digest": manifest_digest,
                    "annotations": {"config.digest": config_digest},
                },
            }
        ),
        encoding="utf-8",
    )


class VerifyOp74BuildMetadataTests(unittest.TestCase):
    def test_returns_config_digest_not_manifest_digest(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            metadata = Path(directory) / "build-metadata.json"
            write_metadata(metadata)
            self.assertEqual(image_config_identity(metadata), CONFIG_DIGEST)

    def test_rejects_invalid_config_digest(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            metadata = Path(directory) / "build-metadata.json"
            write_metadata(metadata, config_digest="sha256:invalid")
            with self.assertRaisesRegex(ValueError, "config digest"):
                image_config_identity(metadata)

    def test_accepts_descriptor_digest_distinct_from_manifest_digest(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            metadata = Path(directory) / "build-metadata.json"
            write_metadata(metadata)
            value = json.loads(metadata.read_text(encoding="utf-8"))
            value["containerimage.descriptor"]["digest"] = "sha256:" + "3" * 64
            metadata.write_text(json.dumps(value), encoding="utf-8")
            self.assertEqual(image_config_identity(metadata), CONFIG_DIGEST)

    def test_rejects_invalid_descriptor_digest(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            metadata = Path(directory) / "build-metadata.json"
            write_metadata(metadata)
            value = json.loads(metadata.read_text(encoding="utf-8"))
            value["containerimage.descriptor"]["digest"] = "sha256:invalid"
            metadata.write_text(json.dumps(value), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "descriptor digest"):
                image_config_identity(metadata)

    def test_rejects_config_annotation_mismatch(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            metadata = Path(directory) / "build-metadata.json"
            write_metadata(metadata)
            value = json.loads(metadata.read_text(encoding="utf-8"))
            value["containerimage.descriptor"]["annotations"]["config.digest"] = "sha256:" + "4" * 64
            metadata.write_text(json.dumps(value), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "config descriptor"):
                image_config_identity(metadata)


if __name__ == "__main__":
    unittest.main()
