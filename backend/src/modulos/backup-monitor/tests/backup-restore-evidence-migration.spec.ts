import { QueryRunner } from 'typeorm';
import { CreateBackupRestoreEvidences1752400000000 } from '../../../database/migrations/1752400000000-CreateBackupRestoreEvidences';

describe('CreateBackupRestoreEvidences1752400000000', () => {
  const makeQueryRunner = () => ({
    query: jest.fn().mockResolvedValue(undefined),
  } as unknown as jest.Mocked<QueryRunner>);

  it('cria migration additive para backup_restore_evidences', async () => {
    const migration = new CreateBackupRestoreEvidences1752400000000();
    const queryRunner = makeQueryRunner();

    await migration.up(queryRunner);

    const sql = queryRunner.query.mock.calls.map(([statement]) => statement).join('\n');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "backup_restore_evidences"');
    expect(sql).toContain('"restore_run_id" uuid NOT NULL');
    expect(sql).toContain('UNIQUE ("restore_run_id")');
    expect(sql).toContain('REFERENCES "backup_records"("id")');
    expect(sql).toContain('ON DELETE SET NULL');
    expect(sql).toContain('"expected_artifact_checksum_sha256"');
    expect(sql).toContain('"pre_restore_artifact_checksum_sha256"');
    expect(sql).toContain('"consumed_artifact_checksum_sha256"');
    expect(sql).not.toMatch(/\bUPDATE\b/i);
    expect(sql).not.toMatch(/backfill/i);
  });

  it('down remove somente a nova tabela', async () => {
    const migration = new CreateBackupRestoreEvidences1752400000000();
    const queryRunner = makeQueryRunner();

    await migration.down(queryRunner);

    expect(queryRunner.query).toHaveBeenCalledWith('DROP TABLE IF EXISTS "backup_restore_evidences"');
  });
});
