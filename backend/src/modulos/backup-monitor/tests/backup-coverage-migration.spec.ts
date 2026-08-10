import { CreateBackupCoverageEvidence1752500000000 } from '../../../database/migrations/1752500000000-CreateBackupCoverageEvidence';

describe('CreateBackupCoverageEvidence1752500000000 migration', () => {
  it('is additive and creates C3 batch/membership schema with explicit completeness constraints', async () => {
    const migration = new CreateBackupCoverageEvidence1752500000000();
    const queries: string[] = [];
    const queryRunner = {
      query: jest.fn(async (sql: string) => {
        queries.push(sql);
      }),
    };

    await migration.up(queryRunner as any);
    const sql = queries.join('\n');

    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "backup_run_id" uuid');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "backup_coverage_batches"');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "backup_coverage_memberships"');
    expect(sql).toContain('PRIMARY KEY ("coverage_batch_id", "tenant_id_snapshot")');
    expect(sql).toContain('ON DELETE SET NULL');
    expect(sql).toContain('ON DELETE RESTRICT');
    expect(sql).not.toContain('REFERENCES "tenants"');
    expect(sql).toContain('"persisted_membership_count"');
    expect(sql).toContain('"manifest_hash_sha256" ~');
    expect(sql).toContain('idx_backup_records_backup_run_id');
  });
});
