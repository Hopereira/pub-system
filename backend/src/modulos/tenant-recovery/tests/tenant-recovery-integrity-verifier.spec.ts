import { createHash } from 'crypto';
import { TenantRecoveryIntegrityErrorCode as Code, TenantRecoveryIntegrityStage as Stage, TenantRecoveryIntegrityVerifier, validateRecoveryPackagePath } from '../tenant-recovery-integrity-verifier';

type Files = Record<string, Buffer>;
type Failure = { valid: false; code: Code; stage: Stage; message: string };

const sha = (value: Buffer) => createHash('sha256').update(value).digest('hex');
const artifactPath = 'database/tenant.jsonl.gz';

function fixture() {
  const artifact = Buffer.from('compressed-tenant-artifact');
  const checksum = sha(artifact);
  const manifest = {
    formatVersion: '1', packageId: 'package', sourceTenantId: 'tenant', createdAt: '2025-01-01T00:00:00.000Z', registryVersion: '1', redactionPolicyVersion: '1', schemaVersion: null, applicationVersion: null, migrationVersion: null,
    packageArtifactStorage: { stored: false }, tenantBusinessFiles: { included: false }, capabilities: { productionRestore: false, isolatedRestoreTest: false }, checksums: { algorithm: 'sha256' }, dataClassifications: [], exclusions: [],
    entities: [{ entityName: 'Tenant', tableName: 'tenants', classification: 'TENANT_ROOT', path: artifactPath, count: 1, sizeBytes: artifact.length, checksumSha256: checksum, futureCaptureOrder: 0, excludedFields: [], scopeStrategy: 'SOURCE_TENANT', dependencies: [], dataClassification: [], columnPolicies: [] }],
  };
  const files: Files = { 'manifest.json': Buffer.from(JSON.stringify(manifest)), 'checksums.sha256': Buffer.from(`${checksum}  ${artifactPath}\n`), [artifactPath]: artifact };
  const syncManifest = () => { files['manifest.json'] = Buffer.from(JSON.stringify(manifest)); };
  const setChecksums = (value: string) => { files['checksums.sha256'] = Buffer.from(value); };
  const handle = () => ({ read: async (path: string) => { const value = files[path]; if (!value) throw new Error('fixture file missing'); return value; }, list: async () => Object.keys(files).sort() });
  return { artifact, checksum, manifest, files, handle, syncManifest, setChecksums, manifestHash: () => sha(files['manifest.json']) };
}

function expectFailure(result: Awaited<ReturnType<TenantRecoveryIntegrityVerifier['verifyHandle']>>, code: Code, stage: Stage) {
  expect(result.valid).toBe(false);
  if (result.valid !== false) throw new Error('Expected an integrity failure');
  const failure: Failure = result;
  expect(failure).toEqual({ valid: false, code, stage, message: expect.any(String) });
  expect(failure.message).not.toContain('SENSITIVE_ARTIFACT_CONTENT_MARKER');
  expect(failure.message).not.toContain('ABSOLUTE_PATH_MARKER');
  expect('manifest' in failure).toBe(false);
  expect('manifestSha256' in failure).toBe(false);
  expect('verifiedArtifactCount' in failure).toBe(false);
}

describe('TenantRecoveryIntegrityVerifier', () => {
  const verifier = new TenantRecoveryIntegrityVerifier();

  it('accepts a complete valid package', async () => {
    const value = fixture(); const result = await verifier.verifyHandle(value.handle(), value.manifestHash());
    expect(result.valid).toBe(true);
    if (result.valid === true) { expect(result.manifestSha256).toBe(value.manifestHash()); expect(result.verifiedArtifactCount).toBe(1); expect(result.manifest.entities).toHaveLength(1); }
  });

  const cases: Array<[string, (value: ReturnType<typeof fixture>) => void, Code, Stage, boolean?]> = [
    ['manifest.json is missing', (v) => { delete v.files['manifest.json']; }, Code.MANIFEST_MISSING, Stage.MANIFEST],
    ['manifest.json contains invalid JSON', (v) => { v.files['manifest.json'] = Buffer.from('{'); }, Code.MANIFEST_INVALID_JSON, Stage.MANIFEST],
    ['formatVersion is unsupported', (v) => { v.manifest.formatVersion = '2'; v.syncManifest(); }, Code.MANIFEST_FORMAT_UNSUPPORTED, Stage.MANIFEST],
    ['checksums.sha256 is missing', (v) => { delete v.files['checksums.sha256']; }, Code.CHECKSUMS_MISSING, Stage.CHECKSUMS],
    ['an artifact checksum entry is missing', (v) => { v.setChecksums(`${v.checksum}  database/other.jsonl.gz\n`); }, Code.CHECKSUM_ENTRY_MISSING, Stage.CHECKSUMS],
    ['an artifact checksum does not match', (v) => { const replacement = 'a'.repeat(64); v.manifest.entities[0].checksumSha256 = replacement; v.setChecksums(`${replacement}  ${artifactPath}\n`); v.syncManifest(); }, Code.ARTIFACT_HASH_MISMATCH, Stage.INTEGRITY],
    ['a checksum entry is duplicated', (v) => { v.setChecksums(`${v.checksum}  ${artifactPath}\n${v.checksum}  ${artifactPath}\n`); }, Code.CHECKSUM_ENTRY_DUPLICATE, Stage.CHECKSUMS],
    ['checksums contain duplicate canonical paths', (v) => { v.setChecksums(`${v.checksum}  ${artifactPath}\n${'b'.repeat(64)}  ${artifactPath}\n`); }, Code.CHECKSUM_PATH_DUPLICATE, Stage.CHECKSUMS],
    ['an artifact is declared twice in the manifest', (v) => { v.manifest.entities.push({ ...v.manifest.entities[0] }); v.syncManifest(); }, Code.MANIFEST_ARTIFACT_DUPLICATE, Stage.DESCRIPTORS],
    ['a declared artifact file is missing', (v) => { delete v.files[artifactPath]; }, Code.ARTIFACT_MISSING, Stage.FILESYSTEM],
    ['an undeclared artifact file is present', (v) => { v.files['database/extra.jsonl.gz'] = Buffer.from('x'); }, Code.ARTIFACT_UNDECLARED, Stage.FILESYSTEM],
    ['an artifact byte is modified', (v) => { v.files[artifactPath] = Buffer.from('SENSITIVE_ARTIFACT_CONTENT_MARKER'); }, Code.ARTIFACT_SIZE_MISMATCH, Stage.INTEGRITY],
    ['the manifest artifact size is incorrect', (v) => { v.manifest.entities[0].sizeBytes += 1; v.syncManifest(); }, Code.ARTIFACT_SIZE_MISMATCH, Stage.INTEGRITY],
    ['the external manifest hash does not match', () => undefined, Code.MANIFEST_HASH_MISMATCH, Stage.MANIFEST, true],
    ['manifest and checksums disagree', (v) => { v.manifest.entities[0].checksumSha256 = 'c'.repeat(64); v.syncManifest(); }, Code.MANIFEST_CHECKSUM_MISMATCH, Stage.DESCRIPTORS],
    ['an artifact path is absolute', (v) => { v.manifest.entities[0].path = '/ABSOLUTE_PATH_MARKER'; v.syncManifest(); }, Code.ARTIFACT_PATH_ABSOLUTE, Stage.PATHS],
    ['an artifact path contains parent traversal', (v) => { v.manifest.entities[0].path = 'database/../tenant.jsonl.gz'; v.syncManifest(); }, Code.ARTIFACT_PATH_TRAVERSAL, Stage.PATHS],
    ['a normalized artifact path escapes the package root', (v) => { v.manifest.entities[0].path = 'database//tenant.jsonl.gz'; v.syncManifest(); }, Code.ARTIFACT_PATH_NON_CANONICAL, Stage.PATHS],
    ['checksum algorithm is not sha256', (v) => { v.manifest.checksums.algorithm = 'sha1'; v.syncManifest(); }, Code.CHECKSUM_ALGORITHM_UNSUPPORTED, Stage.CHECKSUMS],
    ['an artifact declares an unknown entity', (v) => { v.manifest.entities[0].entityName = 'UnknownEntity'; v.syncManifest(); }, Code.ENTITY_UNKNOWN, Stage.DESCRIPTORS],
    ['an artifact declares an unknown table', (v) => { v.manifest.entities[0].tableName = 'unknown_table'; v.syncManifest(); }, Code.TABLE_UNKNOWN, Stage.DESCRIPTORS],
    ['a database artifact is outside database/', (v) => { v.manifest.entities[0].path = 'outside.jsonl.gz'; v.syncManifest(); }, Code.ARTIFACT_PATH_OUTSIDE_DATABASE, Stage.PATHS],
    ['the manifest attempts to checksum itself', (v) => { v.setChecksums(`${v.checksum}  manifest.json\n`); }, Code.CHECKSUM_SELF_REFERENCE, Stage.CHECKSUMS],
    ['checksums.sha256 contains a malformed entry', (v) => { v.setChecksums('not-a-checksum\n'); }, Code.CHECKSUM_LINE_MALFORMED, Stage.CHECKSUMS],
  ];

  it.each(cases)('fails closed when %s', async (...args) => {
    const [_label, mutate, code, stage, externalHash] = args;
    void _label;
    const value = fixture(); mutate(value);
    const result = await verifier.verifyHandle(value.handle(), externalHash ? '0'.repeat(64) : undefined);
    expectFailure(result, code, stage);
  });

  it('returns the first validation error according to the documented validation order', async () => {
    const value = fixture(); delete value.files['checksums.sha256']; value.files['manifest.json'] = Buffer.from('{');
    const first = await verifier.verifyHandle(value.handle()); const second = await verifier.verifyHandle(value.handle());
    expectFailure(first, Code.MANIFEST_INVALID_JSON, Stage.MANIFEST); expect(second).toEqual(first);
  });

  it.each([
    ['/x', Code.ARTIFACT_PATH_ABSOLUTE], ['C:/x', Code.ARTIFACT_PATH_ABSOLUTE], [String.raw`\\server\x`, Code.ARTIFACT_PATH_ABSOLUTE], [String.raw`database\x`, Code.ARTIFACT_PATH_NON_CANONICAL], ['database/../x', Code.ARTIFACT_PATH_TRAVERSAL], ['database//x', Code.ARTIFACT_PATH_NON_CANONICAL], ['file:x', Code.ARTIFACT_PATH_ABSOLUTE], ['http:x', Code.ARTIFACT_PATH_ABSOLUTE], ['gs:x', Code.ARTIFACT_PATH_ABSOLUTE], ['database/./x', Code.ARTIFACT_PATH_NON_CANONICAL], ['database/\0x', Code.ARTIFACT_PATH_ABSOLUTE],
  ])('validates parser path %s', (path, code) => expect(validateRecoveryPackagePath(path)).toBe(code));
});
