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
    expect(workflow).toContain('const kmsKeyMatches = (observed, configured) =>');
    expect(workflow).toContain('const versionPrefix = configured + "/cryptoKeyVersions/"');
    expect(workflow).toContain('cmekMatched: kmsKeyMatches(metadata.kmsKeyName, kmsKey)');
    expect(workflow).toContain('!kmsKeyMatches(updatedMetadata.kmsKeyName, kmsKey)');
    expect(workflow).toContain('bucket.file(key, { generation: deletedGeneration }).delete({ ifGenerationMatch: deletedGeneration })');
    expect(workflow).toContain('generation: String(metadata.generation)');
    expect(workflow).toContain('^[1-9][0-9]*$');
    expect(workflow).toContain('generationFile.setMetadata');
    expect(workflow).toContain('updatedMetadata.metadata?.validatedBy !== "op78-synthetic-recovery-proof"');
    expect(workflow).toContain('"storage.objects.update"');
    expect(workflow).toContain('metadata.metadata?.runId !== runId');
    expect(workflow).not.toContain('previousFailedKey');
    expect(workflow).not.toContain('delete-previous-failed-synthetic-object');
    expect(workflow).toContain('matchGlob: objectKey');
    expect(workflow).toContain('softDeleted: true');
    expect(workflow).toContain('const tombstoneMatches =');
    expect(workflow).toContain('get({ softDeleted: true })');
    expect(workflow).toContain('purposeMatched: metadata.metadata?.purpose === "op78-synthetic-pg17"');
    expect(workflow).toContain('runIdMatched: metadata.metadata?.runId === runId');
    expect(workflow).toContain('checksumMatched: metadata.metadata?.sha256 === expectedSha256');
    expect(workflow).toContain('sizeMatched: Number(metadata.size) === source.length');
    expect(workflow).toContain('generationValid: /^[1-9][0-9]*$/.test(String(metadata.generation ?? ""))');
    expect(workflow).toContain('GCS_OBJECT_METADATA_MISMATCH');
    expect(workflow).not.toContain('tombstoneMetadata.metadata?.validatedBy === "op78-synthetic-recovery-proof"');
    expect(workflow).toContain('typeof metadata?.softDeleteTime === "string"');
    expect(workflow).toContain('Number.isSafeInteger(numericGeneration)');
    expect(workflow).toContain('ifGenerationMatch: deletedGeneration');
    expect(workflow).toContain('OP78 independent GCS cleanup failed');
    expect(workflow).not.toContain('.exists()');
    expect(workflow).toContain('Clean up only this run-owned GCS object and verify soft-delete separately');
    expect(workflow).toContain('code=" + errorCode');
    expect(workflow).not.toContain('error.message');
    expect(workflow).not.toMatch(/(?:vars|process\.env)\.GCS_BUCKET_NAME\b/);
    expect(workflow).not.toContain('DATABASE_URL');
    expect(workflow).not.toContain('BACKUP_DIR');
  });

  it('creates, round-trips, and restores only a disposable PG17 A/B fixture', () => {
    expect(workflow).toContain('postgres:17-alpine');
    expect(workflow).toContain('fixture_stage="launch-postgres17-container"');
    expect(workflow).toContain('containerErrorPresent={{if .State.Error}}true{{else}}false{{end}}');
    expect(workflow).toContain('docker logs --tail 25 "$container"');
    expect(workflow).toContain('pg_dump --format=custom');
    expect(workflow).toContain('pg_restore --exit-on-error');
    expect(workflow).toContain('docker cp "$ROUNDTRIP_PATH" "$PG17_CONTAINER:$container_roundtrip_path"');
    expect(workflow).toContain('--dbname=op78_restored "$container_roundtrip_path"');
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

  it('restores verified GCS bytes before an independent always-run cleanup gate', () => {
    const gcsIndex = workflow.indexOf('- name: Round-trip the synthetic dump through the private recovery bucket');
    const restoreIndex = workflow.indexOf('- name: Restore GCS round-trip bytes into disposable PostgreSQL 17 and check A/B separation');
    const cleanupIndex = workflow.indexOf('- name: Clean up only this run-owned GCS object and verify soft-delete separately');
    const gcsStep = workflow.slice(gcsIndex, restoreIndex);
    const cleanupStep = workflow.slice(cleanupIndex, workflow.indexOf('- name: Remove the disposable PostgreSQL 17 fixture'));
    expect(gcsIndex).toBeGreaterThanOrEqual(0);
    expect(gcsIndex).toBeLessThan(restoreIndex);
    expect(restoreIndex).toBeLessThan(cleanupIndex);
    expect(gcsStep).toContain('cmp --silent "$PG17_DUMP_PATH" "$roundtrip_path"');
    expect(gcsStep).not.toContain('activeGenerationDeleted: cleanupPassed');
    expect(gcsStep).not.toContain('assert-current-cleanup-result');
    expect(cleanupStep).toContain('if: always() && steps.runtime.outputs.container !=');
    expect(cleanupStep).toContain('UPLOADED_GENERATION: ${{ steps.gcs.outputs.uploaded_generation }}');
    expect(cleanupStep).toContain('const ownershipMatches = !hasCustomOwnership ||');
    expect(cleanupStep).toContain('custom?.runId === runId && custom?.sha256 === expectedSha256');
    expect(cleanupStep).toContain('deletedGeneration ? await tombstoneMatches(deletedGeneration) : false');
    expect(cleanupStep).toContain('ifGenerationMatch: deletedGeneration');
    expect(cleanupStep).toContain('get({ softDeleted: true })');
    expect(cleanupStep).toContain('const tombstoneMatches = async (expectedGeneration) =>');
    expect(cleanupStep).toContain('Number.isSafeInteger(numericGeneration)');
    expect(cleanupStep).toContain('typeof metadata?.softDeleteTime === "string"');
    expect(cleanupStep).toContain(".result == \"PASS\" and .active == false and (.notCreated == true or .tombstone == true)");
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
