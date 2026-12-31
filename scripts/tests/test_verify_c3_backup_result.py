import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from scripts.verify_c3_backup_result import verify


class VerifyC3BackupResultTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.backup_dir = Path(self.temp.name)
        self.name = "pub_system_manual_2026-12-31T19-00-00Z_12345678-1234-1234-1234-123456789abc.sql.gz"
        self.bytes = b"synthetic-backup-bytes"
        (self.backup_dir / self.name).write_bytes(self.bytes)
        digest = hashlib.sha256(self.bytes).hexdigest()
        (self.backup_dir / f"{self.name}.sha256").write_text(f"{digest}  {self.name}\n", encoding="utf-8")
        self.result = {
            "c3Verified": True,
            "fileName": self.name,
            "fileSizeBytes": len(self.bytes),
            "checksumSha256": digest,
            "backupRunId": "12345678-1234-1234-1234-123456789abc",
            "coverageBatchId": "abcdefab-cdef-abcd-efab-cdefabcdefab",
            "globalArchiveVerification": {
                "status": "VERIFIED",
                "kmsProtected": True,
                "manifestSha256": "a" * 64,
                "checksumsSha256": "b" * 64,
                "objectPrefix": "global-recovery/backups/12345678-1234-1234-1234-123456789abc/",
                "mediaObjectCount": 2,
                "verifiedObjectCount": 3,
            },
        }

    def tearDown(self):
        self.temp.cleanup()

    def test_accepts_matching_private_archive_and_local_checksum(self):
        receipt = verify(
            json.dumps(self.result), self.backup_dir, "c" * 40, "1234567890", "private-archive", "media-bucket"
        )
        self.assertEqual(receipt["archiveStatus"], "VERIFIED")
        self.assertEqual(receipt["verifiedObjectCount"], 3)
        self.assertEqual(receipt["archiveBucket"], "private-archive")

    def test_rejects_incomplete_object_inventory(self):
        self.result["globalArchiveVerification"]["verifiedObjectCount"] = 2
        with self.assertRaises(ValueError):
            verify(json.dumps(self.result), self.backup_dir, "c" * 40, "1234567890", "private-archive", "media-bucket")

    def test_rejects_corrupted_local_artifact(self):
        (self.backup_dir / self.name).write_bytes(b"corrupted")
        with self.assertRaises(ValueError):
            verify(json.dumps(self.result), self.backup_dir, "c" * 40, "1234567890", "private-archive", "media-bucket")


if __name__ == "__main__":
    unittest.main()
