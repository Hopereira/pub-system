import {
  buildBackupCoverageFileName,
  canonicalizeTenantManifest,
  computeTenantManifestSha256,
  BackupCoverageCoordinatorService,
  resolvePositiveIntegerSetting,
} from '../backup-coverage-coordinator.service';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const idA = '11111111-1111-4111-8111-111111111111';
const idB = '22222222-2222-4222-8222-222222222222';

function makeService(batchRepo: any, membershipRepo: any): BackupCoverageCoordinatorService {
  return new BackupCoverageCoordinatorService(
    batchRepo as any,
    membershipRepo as any,
    { findOne: jest.fn(), create: jest.fn((v) => v), save: jest.fn() } as any,
    { create: jest.fn((v) => v), save: jest.fn() } as any,
    { createQueryRunner: jest.fn() } as any,
  );
}

function makeCreateBackupService(overrides: Partial<{
  batchRepo: any;
  membershipRepo: any;
  recordRepo: any;
  eventRepo: any;
  dataSource: any;
  globalArchiveStore: any;
}> = {}): BackupCoverageCoordinatorService {
  const batch = { id: '66666666-6666-4666-8666-666666666666' };
  const batchRepo = overrides.batchRepo ?? {
    create: jest.fn((v) => v),
    save: jest.fn(async () => batch),
    findOne: jest.fn(async () => null),
    update: jest.fn(async () => ({ affected: 1 })),
  };
  const membershipRepo = overrides.membershipRepo ?? {
    createQueryBuilder: jest.fn(() => ({
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      execute: jest.fn(async () => undefined),
    })),
    find: jest.fn(async () => [idA, idB].map((tenantIdSnapshot) => ({ tenantIdSnapshot }))),
  };
  const recordRepo = overrides.recordRepo ?? {
    findOne: jest.fn(async () => null),
    create: jest.fn((v) => v),
    save: jest.fn(async (v) => ({ id: '77777777-7777-4777-8777-777777777777', ...v })),
    update: jest.fn(async () => ({ affected: 1 })),
  };
  const eventRepo = overrides.eventRepo ?? {
    create: jest.fn((v) => v),
    save: jest.fn(async (v) => v),
  };
  const runner = {
    isTransactionActive: true,
    connect: jest.fn(async () => undefined),
    startTransaction: jest.fn(async () => undefined),
    query: jest.fn(async (sql: string) => {
      if (sql.includes('pg_export_snapshot')) return [{ snapshot_id: '00000003-0000000A-1' }];
      return [{ id: idA }, { id: idB }];
    }),
    rollbackTransaction: jest.fn(async () => { runner.isTransactionActive = false; }),
    release: jest.fn(async () => undefined),
  };
  const dataSource = overrides.dataSource ?? { createQueryRunner: jest.fn(() => runner) };
  const service = new BackupCoverageCoordinatorService(
    batchRepo as any,
    membershipRepo as any,
    recordRepo as any,
    eventRepo as any,
    dataSource as any,
    overrides.globalArchiveStore,
  );
  (service as any).assertPgDumpVersionCompatible = jest.fn(async () => undefined);
  (service as any).getDbConfig = jest.fn(() => ({
    host: 'localhost',
    port: '5432',
    user: 'pubuser',
    password: 'pw',
    database: 'pubsystem',
  }));
  (service as any).runPgDumpWithSnapshot = jest.fn(async (_db: unknown, _snapshot: string, tempPath: string) => {
    fs.writeFileSync(tempPath, 'not-a-real-gzip');
  });
  (service as any).validateArtifact = jest.fn(async () => 123);
  (service as any).computeSha256 = jest.fn(async () => 'b'.repeat(64));
  return service;
}

function verifiedBatch(overrides: Record<string, unknown> = {}) {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    backupRunId: '44444444-4444-4444-8444-444444444444',
    backupRecordId: '55555555-5555-4555-8555-555555555555',
    status: 'verified',
    source: 'backup_snapshot',
    tenantCount: 1,
    persistedMembershipCount: 1,
    manifestHashVersion: 1,
    manifestHashSha256: computeTenantManifestSha256([idA]),
    artifactChecksumSha256: 'a'.repeat(64),
    membershipCapturedAt: new Date('2026-08-09T10:00:00Z'),
    verifiedAt: new Date('2026-08-09T10:05:00Z'),
    ...overrides,
  };
}

describe('BackupCoverageCoordinatorService manifest', () => {
  it('canonicalizes UUIDs lower-case in deterministic lexical order with trailing LF', () => {
    expect(canonicalizeTenantManifest([idB.toUpperCase(), idA])).toBe(
      `pubsystem.backupCoverageManifest.v1\n${idA}\n${idB}\n`,
    );
  });

  it('hashes the same set identically independent of input order', () => {
    expect(computeTenantManifestSha256([idB, idA])).toBe(computeTenantManifestSha256([idA, idB]));
  });

  it('changes SHA-256 when membership changes', () => {
    expect(computeTenantManifestSha256([idA])).not.toBe(computeTenantManifestSha256([idA, idB]));
  });

  it('rejects duplicate tenant membership in a manifest', () => {
    expect(() => canonicalizeTenantManifest([idA, idA.toUpperCase()])).toThrow('Duplicate tenant UUID');
  });
});

describe('BackupCoverageCoordinatorService settings and filenames', () => {
  it.each([
    [undefined, 1000],
    ['500', 500],
    ['1', 1],
    ['0', 1000],
    ['-1', 1000],
    ['abc', 1000],
    ['1.5', 1000],
  ])('resolves positive integer setting from %p to %p', (value, expected) => {
    expect(resolvePositiveIntegerSetting(value, 1000)).toBe(expected);
  });

  it('uses rollback-compatible pub_system prefixes with origin encoded', () => {
    const automatic = buildBackupCoverageFileName('automatic', '2026-08-09T10-00-00-000Z', idA);
    const manual = buildBackupCoverageFileName('manual', '2026-08-09T10-00-00-000Z', idA);

    expect(automatic).toMatch(/^pub_system_auto_.*\.sql\.gz$/);
    expect(manual).toMatch(/^pub_system_manual_.*\.sql\.gz$/);
  });
});

describe('BackupCoverageCoordinatorService coverage query', () => {
  it('returns PROVEN only for a membership row in a verified complete batch', async () => {
    const batchRepo = { findOne: jest.fn().mockResolvedValue(verifiedBatch()) };
    const membershipRepo = { findOne: jest.fn().mockResolvedValue({ coverageBatchId: 'batch-1', tenantIdSnapshot: idA }) };
    const service = makeService(batchRepo, membershipRepo);

    const result = await service.getCoverageSnapshot(idA, '55555555-5555-4555-8555-555555555555');

    expect(result.status).toBe('PROVEN');
    expect(result.blockingReasons).toEqual([]);
  });

  it('returns NOT_COVERED only when a verified complete batch has no membership row', async () => {
    const batchRepo = { findOne: jest.fn().mockResolvedValue(verifiedBatch()) };
    const membershipRepo = { findOne: jest.fn().mockResolvedValue(null) };
    const service = makeService(batchRepo, membershipRepo);

    const result = await service.getCoverageSnapshot(idB, '55555555-5555-4555-8555-555555555555');

    expect(result.status).toBe('NOT_COVERED');
  });

  it('does not derive NOT_COVERED from a missing row when batch completeness is invalid', async () => {
    const batchRepo = { findOne: jest.fn().mockResolvedValue(verifiedBatch({ persistedMembershipCount: 0 })) };
    const membershipRepo = { findOne: jest.fn().mockResolvedValue(null) };
    const service = makeService(batchRepo, membershipRepo);

    const result = await service.getCoverageSnapshot(idB, '55555555-5555-4555-8555-555555555555');

    expect(result.status).toBe('INCONSISTENT');
    expect(result.blockingReasons).toContain('BATCH_COMPLETENESS_INVALID');
  });

  it('keeps historical backups without C3 evidence UNKNOWN', async () => {
    const batchRepo = { findOne: jest.fn().mockResolvedValue(null) };
    const membershipRepo = { findOne: jest.fn() };
    const service = makeService(batchRepo, membershipRepo);

    const result = await service.getCoverageSnapshot(idA, '55555555-5555-4555-8555-555555555555');

    expect(result.status).toBe('UNKNOWN');
    expect(membershipRepo.findOne).not.toHaveBeenCalled();
  });

  it('returns UNAVAILABLE on repository/source failure', async () => {
    const batchRepo = { findOne: jest.fn().mockRejectedValue(new Error('db unavailable')) };
    const service = makeService(batchRepo, { findOne: jest.fn() });

    const result = await service.getCoverageSnapshot(idA, '55555555-5555-4555-8555-555555555555');

    expect(result.status).toBe('UNAVAILABLE');
  });

  it('blocks mutation of verified batch material fields through service guard', async () => {
    const batchRepo = { findOne: jest.fn().mockResolvedValue(verifiedBatch()) };
    const service = makeService(batchRepo, { findOne: jest.fn() });

    await expect(service.assertCanMutateVerifiedBatch('33333333-3333-4333-8333-333333333333')).rejects.toThrow(
      'Verified coverage batch is immutable',
    );
  });
});

describe('BackupCoverageCoordinatorService artifact lifecycle', () => {
  let backupDir: string;

  beforeEach(() => {
    backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'c3-artifact-'));
  });

  afterEach(() => {
    fs.rmSync(backupDir, { recursive: true, force: true });
  });

  async function expectFailureWithoutEligibleArtifact(
    service: BackupCoverageCoordinatorService,
    recordRepo?: { update: jest.Mock },
    expectedCode?: string,
  ): Promise<void> {
    const failure = await service.createBackupWithCoverage({
      backupDir,
      minSizeBytes: 1,
      origin: 'automatic',
    }).catch((error) => error);
    expect(failure.message).toContain('Backup falhou');
    if (expectedCode) expect(failure.getResponse()).toMatchObject({ code: expectedCode });

    const publishedArtifacts = fs.readdirSync(backupDir).filter((name) => !name.endsWith('.tmp'));
    expect(publishedArtifacts).toEqual([]);
    if (recordRepo) {
      expect(recordRepo.update).toHaveBeenCalledWith(
        { id: '77777777-7777-4777-8777-777777777777' },
        expect.objectContaining({
          status: 'missing',
          existsPhysically: false,
          isReadable: false,
        }),
      );
    }
  }

  it('cleans temporary artifact when pg_dump fails', async () => {
    const service = makeCreateBackupService();
    (service as any).runPgDumpWithSnapshot = jest.fn(async () => {
      throw new Error('private dump failure sentinel');
    });

    await expect(service.createBackupWithCoverage({ backupDir, minSizeBytes: 1, origin: 'automatic' }))
      .rejects.toMatchObject({ response: expect.objectContaining({ code: 'PG_DUMP_EXECUTION_FAILED' }) });
    expect(fs.readdirSync(backupDir)).toEqual([]);
  });

  it('cleans temporary artifact when checksum fails before publication', async () => {
    const service = makeCreateBackupService();
    (service as any).computeSha256 = jest.fn(async () => {
      throw new Error('checksum failed');
    });

    await expectFailureWithoutEligibleArtifact(service, undefined, 'ARTIFACT_CHECKSUM_FAILED');
  });

  it('classifies an invalid gzip artifact as artifact validation', async () => {
    const service = makeCreateBackupService();
    (service as any).validateArtifact = (Object.getPrototypeOf(service) as any).validateArtifact.bind(service);

    await expectFailureWithoutEligibleArtifact(service, undefined, 'ARTIFACT_VALIDATION_FAILED');
  });

  it('keeps a stage-specific primary failure when terminal persistence and cleanup both fail', async () => {
    const batchRepo = {
      create: jest.fn((value) => value),
      save: jest.fn(async () => ({ id: '66666666-6666-4666-8666-666666666666' })),
      findOne: jest.fn(async () => null),
      update: jest.fn()
        .mockResolvedValueOnce({ affected: 1 })
        .mockResolvedValueOnce({ affected: 1 })
        .mockResolvedValueOnce({ affected: 1 })
        .mockRejectedValueOnce(new Error('terminal persistence sentinel')),
    };
    const eventRepo = {
      create: jest.fn((value) => value),
      save: jest.fn(async () => { throw new Error('event persistence sentinel'); }),
    };
    const service = makeCreateBackupService({ batchRepo, eventRepo });
    (service as any).runPgDumpWithSnapshot = jest.fn(async () => { throw new Error('private pg_dump sentinel'); });

    const failure = await service.createBackupWithCoverage({ backupDir, minSizeBytes: 1, origin: 'automatic' }).catch((error) => error);

    expect(failure.getResponse()).toMatchObject({ code: 'PG_DUMP_EXECUTION_FAILED' });
    expect(failure.message).not.toContain('sentinel');
    expect(eventRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      details: expect.objectContaining({ safeErrorCode: 'PG_DUMP_EXECUTION_FAILED', failureStage: 'PG_DUMP_EXECUTION' }),
    }));
    expect(JSON.stringify(eventRepo.create.mock.calls[0][0].details)).not.toContain('private pg_dump sentinel');
    expect(fs.readdirSync(backupDir)).toEqual([]);
  });

  it('classifies a failed GCS publication at the GCS boundary', async () => {
    const globalArchiveStore = {
      publish: jest.fn(async () => { throw new Error('private GCS sentinel'); }),
      discardUnverifiedBackup: jest.fn(),
    };
    const service = makeCreateBackupService({ globalArchiveStore });

    const failure = await service.createBackupWithCoverage({ backupDir, minSizeBytes: 1, origin: 'automatic' }).catch((error) => error);

    expect(failure.getResponse()).toMatchObject({ code: 'GCS_PUBLICATION_FAILED' });
    expect(failure.message).not.toContain('sentinel');
    expect(fs.readdirSync(backupDir)).toEqual([]);
  });

  it('classifies a failed GCS readback separately from publication', async () => {
    const globalArchiveStore = {
      publish: jest.fn(async () => ({
        status: 'PUBLISHED' as const,
        objectPrefix: 'global-recovery/backups/44444444-4444-4444-8444-444444444444/',
        manifestSha256: 'c'.repeat(64),
        mediaObjectCount: 0,
      })),
      verifyPublishedArchive: jest.fn(async () => { throw new Error('private GCS readback sentinel'); }),
      discardUnverifiedBackup: jest.fn(),
    };
    const service = makeCreateBackupService({ globalArchiveStore });

    const failure = await service.createBackupWithCoverage({
      backupDir,
      minSizeBytes: 1,
      origin: 'automatic',
      requireGlobalArchiveVerification: true,
    }).catch((error) => error);

    expect(failure.getResponse()).toMatchObject({ code: 'GCS_READBACK_FAILED' });
    expect(failure.message).not.toContain('sentinel');
  });

  it('keeps final verification failures distinct after all archive stages succeed', async () => {
    const eventRepo = {
      create: jest.fn((value) => value),
      save: jest.fn(async () => { throw new Error('private final verification sentinel'); }),
    };
    const service = makeCreateBackupService({ eventRepo });

    const failure = await service.createBackupWithCoverage({ backupDir, minSizeBytes: 1, origin: 'automatic' }).catch((error) => error);

    expect(failure.getResponse()).toMatchObject({ code: 'FINAL_VERIFICATION_FAILED' });
    expect(failure.message).not.toContain('sentinel');
    expect(fs.readdirSync(backupDir)).toEqual([]);
  });

  it('does not leave an eligible artifact when publication rename fails', async () => {
    const service = makeCreateBackupService();
    const rename = jest.spyOn(fs, 'renameSync').mockImplementationOnce(() => {
      throw new Error('rename failed');
    });

    try {
      await expectFailureWithoutEligibleArtifact(service, undefined, 'ARTIFACT_PUBLICATION_FAILED');
    } finally {
      rename.mockRestore();
    }
  });

  it('removes published artifact and sidecar when BackupRecord persistence fails', async () => {
    const recordRepo = {
      findOne: jest.fn(async () => null),
      create: jest.fn((v) => v),
      save: jest.fn(async () => {
        throw new Error('record failed');
      }),
      update: jest.fn(async () => ({ affected: 1 })),
    };
    const service = makeCreateBackupService({ recordRepo });

    await expectFailureWithoutEligibleArtifact(service, undefined, 'BACKUP_RECORD_PERSISTENCE_FAILED');
  });

  it('removes published artifact, sidecar, and marks record missing when membership persistence fails', async () => {
    const recordRepo = {
      findOne: jest.fn(async () => null),
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => ({ id: '77777777-7777-4777-8777-777777777777', ...v })),
      update: jest.fn(async () => ({ affected: 1 })),
    };
    const membershipRepo = {
      createQueryBuilder: jest.fn(() => ({
        insert: jest.fn().mockReturnThis(),
        into: jest.fn().mockReturnThis(),
        values: jest.fn().mockReturnThis(),
        execute: jest.fn(async () => {
          throw new Error('membership failed');
        }),
      })),
      find: jest.fn(async () => []),
    };
    const service = makeCreateBackupService({ membershipRepo, recordRepo });

    await expectFailureWithoutEligibleArtifact(service, recordRepo, 'MEMBERSHIP_PERSISTENCE_FAILED');
  });

  it('removes published artifact, sidecar, and marks record missing when completeness verification fails', async () => {
    const recordRepo = {
      findOne: jest.fn(async () => null),
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => ({ id: '77777777-7777-4777-8777-777777777777', ...v })),
      update: jest.fn(async () => ({ affected: 1 })),
    };
    const membershipRepo = {
      createQueryBuilder: jest.fn(() => ({
        insert: jest.fn().mockReturnThis(),
        into: jest.fn().mockReturnThis(),
        values: jest.fn().mockReturnThis(),
        execute: jest.fn(async () => undefined),
      })),
      find: jest.fn(async () => [{ tenantIdSnapshot: idA }]),
    };
    const service = makeCreateBackupService({ membershipRepo, recordRepo });

    await expectFailureWithoutEligibleArtifact(service, recordRepo);
  });

  it('publishes the verified C3 database and tenant inventory through the configured archive adapter', async () => {
    const archiveResult = {
      status: 'PUBLISHED' as const,
      objectPrefix: 'global-recovery/backups/44444444-4444-4444-8444-444444444444/',
      manifestSha256: 'c'.repeat(64),
      mediaObjectCount: 3,
    };
    const globalArchiveStore = { publish: jest.fn(async () => archiveResult), discardUnverifiedBackup: jest.fn() };
    const recordRepo = {
      findOne: jest.fn(async () => null),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => ({ id: '77777777-7777-4777-8777-777777777777', ...value })),
      update: jest.fn(async () => ({ affected: 1 })),
    };
    const service = makeCreateBackupService({ globalArchiveStore, recordRepo });

    const result = await service.createBackupWithCoverage({ backupDir, minSizeBytes: 1, origin: 'automatic' });

    expect(globalArchiveStore.publish).toHaveBeenCalledWith(expect.objectContaining({
      backupRunId: expect.any(String),
      fileName: result.fileName,
      databasePath: path.join(backupDir, result.fileName),
      databaseSizeBytes: 123,
      databaseSha256: 'b'.repeat(64),
      tenantCount: 2,
      tenantManifestSha256: computeTenantManifestSha256([idA, idB]),
    }));
    expect(result.globalArchive).toEqual(archiveResult);
    expect(recordRepo.save).toHaveBeenLastCalledWith(expect.objectContaining({
      metadata: { globalBackupArchive: archiveResult },
    }));
  });

  it('requires a read-verified GCS manifest and object checksums for the pre-update gate', async () => {
    const archiveResult = {
      status: 'PUBLISHED' as const,
      objectPrefix: 'global-recovery/backups/44444444-4444-4444-8444-444444444444/',
      manifestSha256: 'c'.repeat(64),
      mediaObjectCount: 3,
    };
    const archiveVerification = {
      status: 'VERIFIED' as const,
      objectPrefix: archiveResult.objectPrefix,
      manifestSha256: archiveResult.manifestSha256,
      checksumsSha256: 'd'.repeat(64),
      verifiedObjectCount: 4,
      mediaObjectCount: 3,
      kmsProtected: true as const,
    };
    const globalArchiveStore = {
      publish: jest.fn(async () => archiveResult),
      verifyPublishedArchive: jest.fn(async () => archiveVerification),
      discardUnverifiedBackup: jest.fn(),
    };
    const recordRepo = {
      findOne: jest.fn(async () => null),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => ({ id: '77777777-7777-4777-8777-777777777777', ...value })),
      update: jest.fn(async () => ({ affected: 1 })),
    };
    const service = makeCreateBackupService({ globalArchiveStore, recordRepo });

    const result = await service.createBackupWithCoverage({
      backupDir,
      minSizeBytes: 1,
      origin: 'manual',
      requireGlobalArchiveVerification: true,
    });

    expect(globalArchiveStore.verifyPublishedArchive).toHaveBeenCalledWith(result.backupRunId, archiveResult.manifestSha256);
    expect(result.globalArchiveVerification).toEqual(archiveVerification);
  });
});
