from pathlib import Path
import unittest


WORKFLOW = Path(__file__).parents[2] / '.github' / 'workflows' / 'gcs-recovery-readonly.yml'


class GcsRecoveryReadonlyWorkflowTests(unittest.TestCase):
    def test_uses_only_read_methods_and_effective_permission_probe(self):
        source = WORKFLOW.read_text(encoding='utf-8')
        self.assertIn("const probeBucketName = 'pub-system-recovery-backups'", source)
        self.assertIn('bucket.getMetadata()', source)
        self.assertIn('bucket.iam.getPolicy(', source)
        self.assertIn('bucket.iam.testPermissions(', source)
        for forbidden in ('.save(', '.delete(', '.setMetadata(', '.createWriteStream(', '.createBucket('):
            self.assertNotIn(forbidden, source)

    def test_output_omits_configured_key_but_reports_runtime_identity_and_cmek_metadata(self):
        source = WORKFLOW.read_text(encoding='utf-8')
        self.assertIn('JSON.stringify(out)', source)
        self.assertNotIn('console.log(process.env', source)
        self.assertIn('credentials.client_email', source)
        self.assertIn('defaultKmsKeyName', source)

    def test_uses_owner_confirmed_bucket_and_reports_config_separately(self):
        source = WORKFLOW.read_text(encoding='utf-8')
        self.assertIn("const probeBucketName = 'pub-system-recovery-backups'", source)
        self.assertIn('defaultKmsKeyName', source)
        self.assertIn('credentials.client_email', source)
        self.assertIn('configuredBucketMatchesTarget', source)
        self.assertIn('infrastructureReady', source)
        self.assertIn("'PERMISSION_DENIED'", source)
        self.assertIn("'BUCKET_NOT_FOUND'", source)


if __name__ == '__main__':
    unittest.main()
