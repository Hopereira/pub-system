from __future__ import annotations

import hashlib
import io
import json
import tarfile
import tempfile
import unittest
from pathlib import Path

from scripts.verify_op74_image_archive import image_config_identity


REVISION = "a" * 40
TAG = "pub-backend:op74-c3-53041516021"


def make_archive(path: Path, *, revision: str = REVISION, architecture: str = "amd64", tag: str = TAG) -> str:
    config = json.dumps(
        {
            "architecture": architecture,
            "os": "linux",
            "config": {"Labels": {"org.opencontainers.image.revision": revision}},
        },
        separators=(",", ":"),
    ).encode()
    config_name = f"{hashlib.sha256(config).hexdigest()}.json"
    manifest = json.dumps([{"Config": config_name, "RepoTags": [tag], "Layers": ["layer/layer.tar"]}]).encode()
    with tarfile.open(path, "w:gz") as archive:
        for name, content in (("manifest.json", manifest), (config_name, config), ("layer/layer.tar", b"layer")):
            info = tarfile.TarInfo(name)
            info.size = len(content)
            archive.addfile(info, io.BytesIO(content))
    return f"sha256:{config_name.removesuffix('.json')}"


class VerifyOp74ImageArchiveTests(unittest.TestCase):
    def test_returns_config_digest_for_expected_platform_revision_and_tag(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            archive = Path(directory) / "image.tar.gz"
            expected = make_archive(archive)
            self.assertEqual(image_config_identity(archive, TAG, REVISION), expected)

    def test_rejects_wrong_revision(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            archive = Path(directory) / "image.tar.gz"
            make_archive(archive, revision="b" * 40)
            with self.assertRaisesRegex(ValueError, "revision mismatch"):
                image_config_identity(archive, TAG, REVISION)

    def test_rejects_wrong_platform(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            archive = Path(directory) / "image.tar.gz"
            make_archive(archive, architecture="arm64")
            with self.assertRaisesRegex(ValueError, "platform mismatch"):
                image_config_identity(archive, TAG, REVISION)

    def test_rejects_wrong_tag(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            archive = Path(directory) / "image.tar.gz"
            make_archive(archive, tag="pub-backend:op74-c3-123")
            with self.assertRaisesRegex(ValueError, "tag mismatch"):
                image_config_identity(archive, TAG, REVISION)


if __name__ == "__main__":
    unittest.main()
