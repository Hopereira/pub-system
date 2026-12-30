from pathlib import Path
import unittest


WORKFLOW = Path(__file__).parents[2] / '.github' / 'workflows' / 'gcs-recovery-readonly.yml'


class GcsRecoveryReadonlyWorkflowTests(unittest.TestCase):
    def test_uses_only_read_methods_and_effective_permission_probe(self):
        source = WORKFLOW.read_text(encoding='utf-8')
        self.assertIn('storage.getBuckets(', source)
        self.assertIn('bucket.getMetadata()', source)
        self.assertIn('bucket.iam.getPolicy(', source)
        self.assertIn('bucket.iam.testPermissions(', source)
        for forbidden in ('.save(', '.delete(', '.setMetadata(', '.createWriteStream(', '.createBucket('):
            self.assertNotIn(forbidden, source)

    def test_output_does_not_include_bucket_key_or_principal_values(self):
        source = WORKFLOW.read_text(encoding='utf-8')
        self.assertIn('JSON.stringify(out)', source)
        self.assertNotIn('console.log(bucketName', source)
        self.assertNotIn('console.log(kmsKey', source)
        self.assertNotIn('console.log(process.env', source)


if __name__ == '__main__':
    unittest.main()
