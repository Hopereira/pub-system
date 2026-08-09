import { getRepositoryToken } from '@nestjs/typeorm';
import { Test, TestingModule } from '@nestjs/testing';
import { Repository } from 'typeorm';
import { BackupRestoreEvidencePersistenceError, BackupRestoreEvidenceService } from '../backup-restore-evidence.service';
import { BackupRestoreEvidence } from '../entities/backup-restore-evidence.entity';

const makeRepo = <T>(overrides: Partial<Repository<T>> = {}): jest.Mocked<Repository<T>> =>
  ({
    create: jest.fn().mockImplementation((data) => data),
    save: jest.fn().mockImplementation((e) => Promise.resolve({ ...e, id: 'evidence-1' })),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    findOne: jest.fn(),
    ...overrides,
  } as unknown as jest.Mocked<Repository<T>>);

describe('BackupRestoreEvidenceService', () => {
  let service: BackupRestoreEvidenceService;
  let repo: jest.Mocked<Repository<BackupRestoreEvidence>>;

  beforeEach(async () => {
    repo = makeRepo<BackupRestoreEvidence>();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BackupRestoreEvidenceService,
        { provide: getRepositoryToken(BackupRestoreEvidence), useValue: repo },
      ],
    }).compile();

    service = module.get(BackupRestoreEvidenceService);
  });

  it('cria uma tentativa com restoreRunId único e byte identity unknown', async () => {
    await service.createAttempt({
      backupRecordId: 'backup-1',
      restoreRunId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
      expectedArtifactChecksumSha256: 'a'.repeat(64),
    });

    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({
      backupRecordId: 'backup-1',
      restoreRunId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
      expectedArtifactChecksumSha256: 'a'.repeat(64),
      verificationStatus: 'unknown',
      restoreStatus: 'running',
      byteIdentityStatus: 'unknown',
    }));
  });

  it('preserva histórico retornando a tentativa mais recente real por BackupRecord', async () => {
    repo.findOne.mockResolvedValue({
      id: 'evidence-2',
      restoreRunId: 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',
      backupRecordId: 'backup-2',
      expectedArtifactChecksumSha256: 'b'.repeat(64),
      preRestoreArtifactChecksumSha256: 'b'.repeat(64),
      consumedArtifactChecksumSha256: 'b'.repeat(64),
      artifactSizeBytes: 123,
      preRestoreArtifactVerifiedAt: new Date('2026-08-09T01:00:00Z'),
      consumedArtifactVerifiedAt: new Date('2026-08-09T01:01:00Z'),
      restoreStatus: 'passed',
      restoreFinishedAt: new Date('2026-08-09T01:02:00Z'),
      verificationStatus: 'consumed_verified',
      byteIdentityStatus: 'proven',
      safeErrorCode: null,
    } as BackupRestoreEvidence);

    const snapshot = await service.getLatestSnapshotForBackup('backup-2');

    expect(repo.findOne).toHaveBeenCalledWith({
      where: { backupRecordId: 'backup-2' },
      order: { createdAt: 'DESC', restoreFinishedAt: 'DESC', id: 'DESC' },
    });
    expect(snapshot).toEqual(expect.objectContaining({
      evidenceId: 'evidence-2',
      restoreRunId: 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',
      byteIdentityStatus: 'proven',
    }));
  });

  it.each([
    [
      'markPreVerified',
      () => service.markPreVerified('missing-run', {
        checksumSha256: 'a'.repeat(64),
        artifactSizeBytes: 10,
        artifactMtime: new Date('2026-08-09T01:00:00Z'),
        verifiedAt: new Date('2026-08-09T01:00:01Z'),
        restoreStartedAt: new Date('2026-08-09T01:00:02Z'),
      }),
    ],
    [
      'markConsumedVerified',
      () => service.markConsumedVerified('missing-run', {
        checksumSha256: 'a'.repeat(64),
        verifiedAt: new Date('2026-08-09T01:01:00Z'),
      }),
    ],
    [
      'markTerminal',
      () => service.markTerminal('missing-run', {
        restoreStatus: 'passed',
        byteIdentityStatus: 'proven',
        restoreFinishedAt: new Date('2026-08-09T01:02:00Z'),
      }),
    ],
  ])('%s falha fechado quando update não afeta exatamente uma row', async (_name, action) => {
    repo.update.mockResolvedValueOnce({ affected: 0, raw: [], generatedMaps: [] });

    await expect(action()).rejects.toBeInstanceOf(BackupRestoreEvidencePersistenceError);
  });

  it.each([
    [undefined],
    [2],
  ])('falha fechado quando affected é %s em update crítico', async (affected) => {
    repo.update.mockResolvedValueOnce({ affected, raw: [], generatedMaps: [] });

    await expect(service.markTerminal('bad-run', {
      restoreStatus: 'passed',
      byteIdentityStatus: 'proven',
      restoreFinishedAt: new Date('2026-08-09T01:02:00Z'),
    })).rejects.toBeInstanceOf(BackupRestoreEvidencePersistenceError);
  });

  it.each([
    ['failed', 'unavailable'],
    ['failed', 'mismatch'],
    ['failed', 'inconsistent'],
    ['running', 'unknown'],
  ])('latest raw não oculta tentativa mais recente %s/%s com PROVEN antigo', async (restoreStatus, byteIdentityStatus) => {
    repo.findOne.mockResolvedValue({
      id: 'latest-evidence',
      restoreRunId: 'cccccccc-cccc-4ccc-cccc-cccccccccccc',
      backupRecordId: 'backup-3',
      expectedArtifactChecksumSha256: 'c'.repeat(64),
      preRestoreArtifactChecksumSha256: null,
      consumedArtifactChecksumSha256: null,
      artifactSizeBytes: null,
      preRestoreArtifactVerifiedAt: null,
      consumedArtifactVerifiedAt: null,
      restoreStatus,
      restoreFinishedAt: restoreStatus === 'running' ? null : new Date('2026-08-09T02:00:00Z'),
      verificationStatus: restoreStatus === 'running' ? 'pre_verified' : 'unavailable',
      byteIdentityStatus,
      safeErrorCode: restoreStatus === 'running' ? null : 'RESTORE_PROCESS_FAILED',
    } as BackupRestoreEvidence);

    const snapshot = await service.getLatestSnapshotForBackup('backup-3');

    expect(snapshot).toEqual(expect.objectContaining({
      evidenceId: 'latest-evidence',
      restoreStatus,
      byteIdentityStatus,
    }));
  });

  it('sem evidence retorna null para preservar histórico UNKNOWN', async () => {
    repo.findOne.mockResolvedValue(null);

    await expect(service.getLatestSnapshotForBackup('backup-sem-evidence')).resolves.toBeNull();
  });
});
