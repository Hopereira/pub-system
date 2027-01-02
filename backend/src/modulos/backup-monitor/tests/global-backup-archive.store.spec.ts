import { Readable, Writable } from 'node:stream';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GlobalBackupArchiveStore } from '../global-backup-archive.store';

const RUN_ID = '44444444-4444-4444-8444-444444444444';
const FILE_NAME = 'pub_system_auto_2026-12-30_123456_44444444-4444-4444-8444-444444444444.sql.gz';
const DATABASE = Buffer.from('synthetic database dump');
const KMS_KEY = 'projects/demo/locations/us/keyRings/backup/cryptoKeys/recovery';
const MEDIA = new Map([
  ['tenants/11111111-1111-4111-8111-111111111111/produtos/a.png', Buffer.from('tenant-image')],
  ['global/geral/logo.svg', Buffer.from('global-image')],
]);

function createFakeArchiveStore(enabled = true, failures: { failMediaRead?: boolean; failCleanup?: boolean } = {}) {
  const uploaded = new Map<string, Buffer>();
  const customMetadata = new Map<string, Record<string, string>>();
  const publishOrder: string[] = [];
  const fileOptions: Array<{ bucketName: string; name: string; options: Record<string, unknown> | undefined }> = [];
  const writeStreamOptions: Array<{ name: string; options: Record<string, unknown> | undefined }> = [];
  const storage = {
    bucket: jest.fn((bucketName: string) => ({
      getMetadata: async () => [{
        iamConfiguration: { uniformBucketLevelAccess: { enabled: true }, publicAccessPrevention: 'enforced' },
        encryption: { defaultKmsKeyName: KMS_KEY },
      }],
      iam: {
        getPolicy: async () => [{ bindings: [] }],
        testPermissions: async () => [{
          'storage.objects.create': true,
          'storage.objects.get': true,
          'storage.objects.list': true,
          'storage.objects.update': true,
          'storage.objects.delete': true,
        }],
      },
      getFiles: async (query: Record<string, unknown>) => {
        if (bucketName !== 'media') return [[...uploaded.keys()].map((name) => ({ name, delete: async () => {
          if (failures.failCleanup) throw new Error('secondary cleanup sentinel');
          uploaded.delete(name);
        } })), null, {}];
        const all = [...MEDIA.keys()].map((name) => ({ name }));
        if (query.pageToken === 'next') return [[all[1]], null, {}];
        return [[all[0]], { autoPaginate: false, maxResults: 500, pageToken: 'next' }, {}];
      },
      file: (name: string, options?: Record<string, unknown>) => {
        fileOptions.push({ bucketName, name, options });
        if (bucketName === 'media') {
          const contents = MEDIA.get(name);
          if (!contents) throw new Error(`Missing fixture media ${name}`);
          return {
            getMetadata: async () => [{ size: String(contents.length), generation: '9007199254740993', crc32c: 'source-crc' }],
            createReadStream: () => {
              if (failures.failMediaRead) throw new Error('original media read failure');
              return Readable.from([contents]);
            },
          };
        }
        return {
          createWriteStream: (options?: Record<string, unknown>) => {
            writeStreamOptions.push({ name, options });
            const chunks: Buffer[] = [];
            return new Writable({
              write(chunk, _encoding, callback) { chunks.push(Buffer.from(chunk)); callback(); },
              final(callback) { uploaded.set(name, Buffer.concat(chunks)); publishOrder.push(name); callback(); },
            });
          },
          setMetadata: async (value: { metadata: Record<string, string> }) => { customMetadata.set(name, value.metadata); },
          getMetadata: async () => [{ size: String(uploaded.get(name)?.length ?? 0), generation: '9007199254740994', crc32c: 'destination-crc', kmsKeyName: KMS_KEY, metadata: customMetadata.get(name) ?? {} }],
          download: async () => [Buffer.from(uploaded.get(name) ?? Buffer.alloc(0))],
          createReadStream: () => Readable.from([Buffer.from(uploaded.get(name) ?? Buffer.alloc(0))]),
          delete: async () => {
            if (failures.failCleanup) throw new Error('secondary cleanup sentinel');
            uploaded.delete(name);
          },
        };
      },
    })),
  };
  const config = { get: (key: string) => ({
    GLOBAL_BACKUP_GCS_WRITE_ENABLED: enabled ? 'true' : 'false',
    TENANT_RECOVERY_GCS_BUCKET_NAME: 'private-archive',
    TENANT_RECOVERY_GCS_KMS_KEY: KMS_KEY,
    GCS_BUCKET_NAME: 'media',
  } as Record<string, string>)[key] };
  return {
    store: new GlobalBackupArchiveStore(config as any, { storage } as any),
    uploaded,
    publishOrder,
    fileOptions,
    writeStreamOptions,
    storage,
  };
}

describe('GlobalBackupArchiveStore', () => {
  it('keeps existing local C3 behavior when archive writes are disabled', async () => {
    const fake = createFakeArchiveStore(false);

    await expect(fake.store.publish({
      backupRunId: RUN_ID,
      fileName: FILE_NAME,
      databasePath: 'unused',
      databaseSizeBytes: DATABASE.length,
      databaseSha256: createDatabaseChecksum(),
      tenantCount: 1,
      tenantManifestSha256: 'b'.repeat(64),
    })).resolves.toEqual({ status: 'DISABLED', objectPrefix: null, manifestSha256: null, mediaObjectCount: 0 });
    expect(fake.storage.bucket).not.toHaveBeenCalled();
  });

  it('preserves the primary archive publication failure when partial cleanup also fails', async () => {
    const fake = createFakeArchiveStore(true, { failMediaRead: true, failCleanup: true });

    await expect(fake.store.publish({
      backupRunId: RUN_ID,
      fileName: FILE_NAME,
      databasePath: 'unused-in-media-read-failure-case',
      databaseSizeBytes: DATABASE.length,
      databaseSha256: createHash('sha256').update(DATABASE).digest('hex'),
      tenantCount: 2,
      tenantManifestSha256: createHash('sha256').update('synthetic tenants').digest('hex'),
    })).rejects.toThrow('original media read failure');
  });

  it('archives database and inventoried media with checksums, then publishes manifest last and materializes a verified DB restore', async () => {
    const fake = createFakeArchiveStore();
    const tempDir = await mkdtemp(join(tmpdir(), 'global-backup-archive-test-'));
    const sourcePath = join(tempDir, 'source.sql.gz');
    await writeFile(sourcePath, DATABASE);

    try {
      const result = await fake.store.publish({
        backupRunId: RUN_ID,
        fileName: FILE_NAME,
        databasePath: sourcePath,
        databaseSizeBytes: DATABASE.length,
        databaseSha256: createDatabaseChecksum(),
        tenantCount: 2,
        tenantManifestSha256: 'b'.repeat(64),
      });

      expect(result.status).toBe('PUBLISHED');
      expect(result.mediaObjectCount).toBe(2);
      expect(fake.publishOrder.at(-1)).toBe(`global-recovery/backups/${RUN_ID}/manifest.json`);
      expect(fake.uploaded.has(`global-recovery/backups/${RUN_ID}/checksums.json`)).toBe(true);
      const manifestBytes = fake.uploaded.get(`global-recovery/backups/${RUN_ID}/manifest.json`)!;
      const manifestDigest = createHash('sha256').update(manifestBytes).digest('hex');
      const manifest = JSON.parse(manifestBytes.toString('utf8')) as {
        mediaObjectCount: number; tenantCount: number; tenantManifestSha256: string; checksumsSha256: string;
      };
      const checksumsBytes = fake.uploaded.get(`global-recovery/backups/${RUN_ID}/checksums.json`)!;
      expect(result.manifestSha256).toBe(manifestDigest);
      expect(manifest).toMatchObject({ mediaObjectCount: 2, tenantCount: 2, tenantManifestSha256: 'b'.repeat(64) });
      expect(manifest.checksumsSha256).toBe(createHash('sha256').update(checksumsBytes).digest('hex'));
      expect(JSON.parse(checksumsBytes.toString('utf8')).map((entry: { key: string }) => entry.key).sort()).toEqual([
        `global-recovery/backups/${RUN_ID}/database/${FILE_NAME}`,
        `global-recovery/backups/${RUN_ID}/media/global/geral/logo.svg`,
        `global-recovery/backups/${RUN_ID}/media/tenants/11111111-1111-4111-8111-111111111111/produtos/a.png`,
      ].sort());
      expect(fake.fileOptions.filter((entry) => entry.bucketName === 'private-archive' && entry.options).every((entry) =>
        entry.options?.kmsKeyName === 'projects/demo/locations/us/keyRings/backup/cryptoKeys/recovery'
        && entry.options?.preconditionOpts === undefined)).toBe(true);
      expect(fake.writeStreamOptions.every((entry) =>
        (entry.options?.preconditionOpts as { ifGenerationMatch: number }).ifGenerationMatch === 0)).toBe(true);
      const pinnedMediaReads = fake.fileOptions.filter((entry) => entry.options?.generation === '9007199254740993');
      expect(pinnedMediaReads.map((entry) => entry.name).sort()).toEqual([
        'global/geral/logo.svg',
        'tenants/11111111-1111-4111-8111-111111111111/produtos/a.png',
      ]);

      await expect(fake.store.verifyPublishedArchive(RUN_ID, manifestDigest)).resolves.toMatchObject({
        status: 'VERIFIED',
        objectPrefix: `global-recovery/backups/${RUN_ID}/`,
        manifestSha256: manifestDigest,
        verifiedObjectCount: 3,
        mediaObjectCount: 2,
        kmsProtected: true,
      });
      const pinnedArchiveReadNames = new Set(fake.fileOptions
        .filter((entry) => entry.bucketName === 'private-archive' && entry.options?.generation === '9007199254740994')
        .map((entry) => entry.name));
      expect([...pinnedArchiveReadNames].sort()).toEqual([
        `global-recovery/backups/${RUN_ID}/checksums.json`,
        `global-recovery/backups/${RUN_ID}/database/${FILE_NAME}`,
        `global-recovery/backups/${RUN_ID}/manifest.json`,
        `global-recovery/backups/${RUN_ID}/media/global/geral/logo.svg`,
        `global-recovery/backups/${RUN_ID}/media/tenants/11111111-1111-4111-8111-111111111111/produtos/a.png`,
      ].sort());

      const restored = await fake.store.materializeDatabaseBackup(RUN_ID, FILE_NAME, createDatabaseChecksum());
      expect(await readFile(restored.filePath)).toEqual(DATABASE);
      await rm(restored.temporaryDirectory, { recursive: true, force: true });
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('rejects altered inventoried media instead of reporting a readable archive', async () => {
    const fake = createFakeArchiveStore();
    const tempDir = await mkdtemp(join(tmpdir(), 'global-backup-archive-integrity-'));
    const sourcePath = join(tempDir, 'source.sql.gz');
    await writeFile(sourcePath, DATABASE);

    try {
      await fake.store.publish({
        backupRunId: RUN_ID,
        fileName: FILE_NAME,
        databasePath: sourcePath,
        databaseSizeBytes: DATABASE.length,
        databaseSha256: createDatabaseChecksum(),
        tenantCount: 2,
        tenantManifestSha256: 'b'.repeat(64),
      });
      fake.uploaded.set(`global-recovery/backups/${RUN_ID}/media/global/geral/logo.svg`, Buffer.from('changed'));

      await expect(fake.store.materializeDatabaseBackup(RUN_ID, FILE_NAME, createDatabaseChecksum()))
        .rejects.toThrow('Global backup archive object integrity verification failed');
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});

function createDatabaseChecksum(): string {
  return createHash('sha256').update(DATABASE).digest('hex');
}
