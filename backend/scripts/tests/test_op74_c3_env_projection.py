import re
import subprocess
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[3]
WRAPPER = ROOT / "scripts" / "op74-c3-backup-only.sh"
SCHEMA = ROOT / "backend" / "src" / "scripts" / "c3-backup-environment.ts"


class Op74C3EnvironmentProjectionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        source = WRAPPER.read_text(encoding="utf-8")
        assignment = source.find("source, destination, write_enabled, private_bucket, kms_key = sys.argv[1:]")
        start = source.rfind("\nimport os", 0, assignment)
        end = source.find("\nPY", start)
        if assignment < 0 or start < 0 or end < 0:
            raise AssertionError("C3 runtime environment projection block was not found")
        start += 1
        cls.projection = source[start:end]

    def c3_schema_keys(self):
        schema = SCHEMA.read_text(encoding="utf-8")
        match = re.search(r"C3_BACKUP_ENV_KEYS\s*=\s*\[(.*?)\]", schema, re.DOTALL)
        self.assertIsNotNone(match, "C3 environment key schema was not found")
        return set(re.findall(r"['\"]([A-Z][A-Z0-9_]*)['\"]", match.group(1)))

    def render(self, values):
        with tempfile.TemporaryDirectory() as directory:
            raw = Path(directory) / "synthetic.env"
            output = Path(directory) / "projected.env"
            raw.write_text("".join(f"{key}={value}\n" for key, value in values.items()), encoding="utf-8")
            result = subprocess.run(
                ["python", "-c", self.projection, str(raw), str(output), "true", "private-bucket", "projects/p/locations/l/keyRings/r/cryptoKeys/k"],
                text=True,
                capture_output=True,
                check=False,
            )
            projected = {}
            if output.exists():
                for line in output.read_text(encoding="utf-8").splitlines():
                    key, value = line.split("=", 1)
                    projected[key] = value
            return result, projected

    def test_projection_matches_dedicated_context_schema_and_omits_application_secrets(self):
        values = {
            "DB_USER": "synthetic-user",
            "DB_PASSWORD": "synthetic-password",
            "DB_DATABASE": "synthetic-database",
            "GCS_BUCKET_NAME": "media-bucket",
            "JWT_SECRET": "never-forward-this-synthetic-secret",
            "FRONTEND_URL": "https://synthetic.example",
            "PUBLIC_COMANDA_TOKEN_SECRET": "never-forward-this-synthetic-secret-too",
            "REDIS_HOST": "synthetic-redis",
            "REDIS_PORT": "6379",
        }
        result, projected = self.render(values)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(set(projected), self.c3_schema_keys())
        self.assertEqual(projected["NODE_ENV"], "production")
        self.assertEqual(projected["DB_HOST"], "postgres")
        self.assertEqual(projected["DB_SSL"], "false")
        self.assertEqual(projected["BACKUP_REQUIRE_GLOBAL_ARCHIVE"], "true")
        self.assertNotIn("JWT_SECRET", projected)
        self.assertNotIn("FRONTEND_URL", projected)
        self.assertNotIn("PUBLIC_COMANDA_TOKEN_SECRET", projected)
        self.assertNotIn("REDIS_HOST", projected)
        self.assertNotIn("synthetic-password", result.stdout + result.stderr)

    def test_missing_bootstrap_database_or_bucket_input_fails_closed(self):
        for missing in ("DB_USER", "DB_PASSWORD", "DB_DATABASE", "GCS_BUCKET_NAME"):
            values = {"DB_USER": "u", "DB_PASSWORD": "p", "DB_DATABASE": "d", "GCS_BUCKET_NAME": "media"}
            values.pop(missing)
            result, projected = self.render(values)
            self.assertNotEqual(result.returncode, 0, missing)
            self.assertEqual(projected, {}, missing)

    def test_invalid_db_ssl_fails_closed_without_printing_value(self):
        values = {"DB_USER": "u", "DB_PASSWORD": "p", "DB_DATABASE": "d", "GCS_BUCKET_NAME": "media", "DB_SSL": "secret-sentinel"}
        result, projected = self.render(values)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(projected, {})
        self.assertNotIn("secret-sentinel", result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
