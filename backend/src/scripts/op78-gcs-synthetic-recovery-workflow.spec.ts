import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const workflowPath = resolve(__dirname, '../../../.github/workflows/op78-gcs-synthetic-recovery.yml');
const workflow = readFileSync(workflowPath, 'utf8');
const cleanupWorkflowPath = resolve(__dirname, '../../../.github/workflows/op78-gcs-cleanup-failed-synthetic.yml');
const cleanupWorkflow = readFileSync(cleanupWorkflowPath, 'utf8');

describe('OP78 synthetic GCS recovery workflow contract', () => {
  it('is manual-only and keeps the global application gate disabled', () => {
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).not.toMatch(/^\s{2}(push|pull_request|schedule):/m);
    expect(workflow).toContain('contents: none');
    expect(workflow).toContain('environment: production');
    expect(workflow).toContain('vars.TENANT_RECOVERY_GCS_BUCKET_NAME');
    expect(workflow).toContain('vars.TENANT_RECOVERY_GCS_KMS_KEY');
    expect(workflow).toContain('GLOBAL_BACKUP_GCS_WRITE_ENABLED');
    expect(workflow).toContain('"$GLOBAL_BACKUP_GCS_WRITE_ENABLED" != "false"');
  });

  it('uses one private synthetic object and never references the media bucket or production DB', () => {
    expect(workflow).toContain('op78-synthetic/recovery/');
    expect(workflow).toContain('preconditionOpts: { ifGenerationMatch: 0 }');
    expect(workflow).toContain('metadata.kmsKeyName !== kmsKey');
    expect(workflow).toContain('bucket.file(key, { generation: cleanupGeneration }).delete({ ifGenerationMatch: cleanupGeneration })');
    expect(workflow).toContain('generation: String(metadata.generation)');
    expect(workflow).toContain('^[1-9][0-9]*$');
    expect(workflow).toContain('generationFile.setMetadata');
    expect(workflow).toContain('updatedMetadata.metadata?.validatedBy !== "op78-synthetic-recovery-proof"');
    expect(workflow).toContain('"storage.objects.update"');
    expect(workflow).toContain('activeGenerationDeleted: cleanupPassed');
    expect(workflow).toContain('metadata.metadata?.runId !== runId');
    expect(workflow).toContain('previousFailedRunId = "52873936892-1"');
    expect(workflow).toContain('previousSoftDeleteTombstonePresent');
    expect(workflow).toContain('matchGlob: objectKey');
    expect(workflow).toContain('softDeleted: true');
    expect(workflow).toContain('const tombstoneMatches =');
    expect(workflow).toContain('if (!hasCustomOwnership) return Boolean(expectedGeneration)');
    expect(workflow).toContain('previousExpectedGeneration !== null');
    expect(workflow).not.toContain('tombstoneMetadata.metadata?.validatedBy === "op78-synthetic-recovery-proof"');
    expect(workflow).toContain('OP78 cleanup verification flags: live=');
    expect(workflow).toContain('customOwnershipPresent=');
    expect(workflow).toContain('stageLabel + "-soft-deleted-list"');
    expect(workflow).toContain('get({ softDeleted: true })');
    expect(workflow).toContain('typeof metadata?.softDeleteTime === "string"');
    expect(workflow).toContain('error.code === 404');
    expect(workflow).toContain('Number.isSafeInteger(numericGeneration)');
    expect(workflow).toContain('String(numericGeneration) !== expectedGeneration');
    expect(workflow).toContain('(previousLiveFile && !previousSoftDeleteTombstonePresent)');
    expect(workflow).toContain('fetch-current-exact-soft-deleted-generation');
    expect(workflow).toContain('stageLabel + "-live-result-shape"');
    expect(workflow).toContain('stageLabel + "-soft-deleted-match"');
    expect(workflow).toContain('candidate?.name === objectKey');
    expect(workflow).toContain('stage = "evaluate-current-soft-delete-tombstone"');
    expect(workflow).toContain('stage = "emit-current-cleanup-diagnostics"');
    expect(workflow).toContain('exactObjectState(bucket, key, "verify-current-exact-live-and-soft-delete-state")');
    expect(workflow).toContain('getFiles({');
    expect(workflow).toContain('if (previousStateAfter.live || !previousSoftDeleteTombstonePresent)');
    expect(workflow).toContain('if (!Number.isSafeInteger(numericCleanupGeneration)');
    expect(workflow).toContain('bucket.file(previousFailedKey, { generation: previousExpectedGeneration }).delete({ ifGenerationMatch: previousExpectedGeneration })');
    expect(workflow).not.toContain('.exists()');
    expect(workflow).toContain('delete-exact-synthetic-object');
    expect(workflow).toContain('verify-current-exact-live-and-soft-delete-state');
    expect(workflow).toContain('code=" + errorCode');
    expect(workflow).not.toContain('error.message');
    expect(workflow).not.toMatch(/(?:vars|process\.env)\.GCS_BUCKET_NAME\b/);
    expect(workflow).not.toContain('DATABASE_URL');
    expect(workflow).not.toContain('BACKUP_DIR');
  });

  it('creates, round-trips, and restores only a disposable PG17 A/B fixture', () => {
    expect(workflow).toContain('postgres:17-alpine');
    expect(workflow).toContain('pg_dump --format=custom');
    expect(workflow).toContain('pg_restore --exit-on-error');
    expect(workflow).toContain("SET app.tenant_id='tenant-A'");
    expect(workflow).toContain("SET app.tenant_id='tenant-B'");
    expect(workflow).toContain('b_before');
    expect(workflow).toContain('b_after');
    expect(workflow).toContain('synthetic tenant B live-state fingerprint');
    expect(workflow).toContain('Bucket soft-delete retention observed');
    expect(workflow).toContain('synthetic_rpo_ms');
    expect(workflow).toContain('synthetic_rto_ms');
    expect(workflow).toContain('GITHUB_STEP_SUMMARY');
    expect(workflow).toContain('softDeleteRetentionSeconds');
  });

  it('restricts failed-run cleanup to its exact owned GCS key and generation', () => {
    expect(cleanupWorkflow).toContain('environment: production');
    expect(cleanupWorkflow).toContain('contents: none');
    expect(cleanupWorkflow).toContain('op78-synthetic/recovery/52873936892-1/pg17.dump');
    expect(cleanupWorkflow).toContain('metadata.metadata?.runId !== runId');
    expect(cleanupWorkflow).toContain('bucket.file(key, { generation }).delete({ ifGenerationMatch: generation })');
    expect(cleanupWorkflow).toContain('matchGlob: key');
    expect(cleanupWorkflow).toContain('softDeleted: true');
    expect(cleanupWorkflow).toContain('softDeleteTombstonePresent');
    expect(cleanupWorkflow).toContain('versioningEnabled');
    expect(cleanupWorkflow).toContain('verify-exact-key-live-and-soft-delete-state');
    expect(cleanupWorkflow).toContain('if (stateAfter.live || !tombstoneVerified)');
    expect(cleanupWorkflow).toContain('if (!Number.isSafeInteger(numericGeneration)');
    expect(cleanupWorkflow).not.toContain('.exists()');
    expect(cleanupWorkflow).not.toContain('vars.GCS_BUCKET_NAME');
    expect(cleanupWorkflow).not.toContain('DATABASE_URL');
    expect(cleanupWorkflow).not.toContain('pg_restore');
  });
});
