import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Storage } from '@google-cloud/storage';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { Readable, Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { GcsClientProvider } from '../../shared/storage/gcs-client.provider';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[a-f0-9]{64}$/;

type ArchiveObject = Readonly<{ key: string; sizeBytes: number; sha256: string }>;
type ArchiveManifest = Readonly<{
  version: 1;
  backupRunId: string;
  fileName: string;
  capturedAt: string;
  database: ArchiveObject;
  mediaObjectCount: number;
  tenantCount: number;
  tenantManifestSha256: string;
  checksumsKey: string;
  checksumsSha256: string;
}>;

export type GlobalBackupArchiveResult = Readonly<{
  status: 'PUBLISHED' | 'DISABLED';
  objectPrefix: string | null;
  manifestSha256: string | null;
  mediaObjectCount: number;
}>;

export type GlobalBackupArchiveVerification = Readonly<{
  status: 'VERIFIED';
  objectPrefix: string;
  manifestSha256: string;
  checksumsSha256: string;
  verifiedObjectCount: number;
  mediaObjectCount: number;
  kmsProtected: true;
}>;

export type GlobalBackupArchivePublishInput = Readonly<{
  backupRunId: string;
  fileName: string;
  databasePath: string;
  databaseSizeBytes: number;
  databaseSha256: string;
  tenantCount: number;
  tenantManifestSha256: string;
}>;

/** Durable offsite adapter for the existing C3 global backup. Writes are opt-in and fail closed. */
@Injectable()
export class GlobalBackupArchiveStore {
  private readonly storage: Storage;

  constructor(private readonly config: ConfigService, client: GcsClientProvider) {
    this.storage = client.storage;
  }

  isWriteEnabled(): boolean {
    return this.config.get<string>('GLOBAL_BACKUP_GCS_WRITE_ENABLED') === 'true';
  }

  private getConfiguration(): { archiveBucket: string; mediaBucket: string; kmsKey: string } {
    const archiveBucket = this.config.get<string>('TENANT_RECOVERY_GCS_BUCKET_NAME') ?? '';
    const mediaBucket = this.config.get<string>('GCS_BUCKET_NAME') ?? '';
    const kmsKey = this.config.get<string>('TENANT_RECOVERY_GCS_KMS_KEY') ?? '';
    if (!archiveBucket || !mediaBucket || !kmsKey || archiveBucket === mediaBucket) {
      throw new Error('Global backup archive storage is not safely configured');
    }
    return { archiveBucket, mediaBucket, kmsKey };
  }

  private prefix(backupRunId: string): string {
    if (!UUID.test(backupRunId)) throw new Error('Invalid global backup run id');
    return `global-recovery/backups/${backupRunId.toLowerCase()}/`;
  }

  private assertArchiveKey(prefix: string, key: string): void {
    if (!key.startsWith(prefix) || key.includes('\\') || key.includes('\0')) throw new Error('Invalid global backup archive object key');
    const relative = key.slice(prefix.length);
    if (!relative || relative.split('/').some((part) => !part || part === '.' || part === '..')) {
      throw new Error('Invalid global backup archive object key');
    }
  }

  private archiveFile(bucketName: string, prefix: string, key: string, generation?: string) {
    this.assertArchiveKey(prefix, key);
    return generation
      ? this.storage.bucket(bucketName).file(key, { generation })
      : this.storage.bucket(bucketName).file(key);
  }

  private async pinArchiveFile(bucketName: string, prefix: string, key: string): Promise<{
    file: ReturnType<ReturnType<Storage['bucket']>['file']>;
    generation: string;
    metadata: Record<string, unknown>;
  }> {
    const current = this.archiveFile(bucketName, prefix, key);
    const [metadata] = await current.getMetadata();
    const generation = String(metadata.generation ?? '');
    if (!/^[1-9][0-9]*$/.test(generation)) {
      throw new Error('Global backup archive object generation is invalid');
    }
    return {
      file: this.archiveFile(bucketName, prefix, key, generation),
      generation,
      metadata: metadata as unknown as Record<string, unknown>,
    };
  }

  private async assertProtectedBucket(bucketName: string, kmsKey: string): Promise<void> {
    const bucket = this.storage.bucket(bucketName);
    const [metadata] = await bucket.getMetadata();
    if (metadata.iamConfiguration?.uniformBucketLevelAccess?.enabled !== true
      || metadata.iamConfiguration?.publicAccessPrevention !== 'enforced'
      || metadata.encryption?.defaultKmsKeyName !== kmsKey) {
      throw new Error('Global backup archive protection could not be verified');
    }
    const [policy] = await bucket.iam.getPolicy({ requestedPolicyVersion: 3 });
    if (policy.bindings.some((binding) => binding.members.some((member) => member === 'allUsers' || member === 'allAuthenticatedUsers'))) {
      throw new Error('Global backup archive protection could not be verified');
    }
    const [permissions] = await bucket.iam.testPermissions([
      'storage.objects.create', 'storage.objects.get', 'storage.objects.list',
      'storage.objects.update', 'storage.objects.delete',
    ]);
    if (!permissions['storage.objects.create'] || !permissions['storage.objects.get'] || !permissions['storage.objects.list']
      || !permissions['storage.objects.update'] || !permissions['storage.objects.delete']) {
      throw new Error('Global backup archive runtime permissions could not be verified');
    }
  }

  private async uploadStream(
    bucketName: string,
    kmsKey: string,
    prefix: string,
    key: string,
    source: NodeJS.ReadableStream,
    expected: { sizeBytes?: number; sha256?: string } = {},
  ): Promise<ArchiveObject> {
    // Keep create-only preconditions on the upload operation. A File-level
    // precondition is reused by later metadata and read requests on that handle.
    const target = this.storage.bucket(bucketName).file(key, { kmsKeyName: kmsKey });
    const hash = createHash('sha256');
    let sizeBytes = 0;
    const digestStream = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        sizeBytes += chunk.length;
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    await pipeline(source, digestStream, target.createWriteStream({
      resumable: true,
      contentType: 'application/octet-stream',
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: { cacheControl: 'private, no-store', metadata: { purpose: 'global-backup-archive' } },
    }));
    const sha256 = hash.digest('hex');
    if ((expected.sizeBytes !== undefined && sizeBytes !== expected.sizeBytes)
      || (expected.sha256 !== undefined && sha256 !== expected.sha256)) {
      throw new Error('Global backup archive source integrity mismatch');
    }
    await target.setMetadata({ metadata: { purpose: 'global-backup-archive', sha256 } });
    const [metadata] = await target.getMetadata();
    if (Number(metadata.size) !== sizeBytes || (metadata.crc32c && typeof metadata.crc32c !== 'string')) {
      throw new Error('Global backup archive publication integrity check failed');
    }
    this.assertArchiveKey(prefix, key);
    return { key, sizeBytes, sha256 };
  }

  private async *listMediaFiles(mediaBucketName: string): AsyncGenerator<{ name: string }> {
    const bucket = this.storage.bucket(mediaBucketName);
    let query: Record<string, unknown> | undefined = { autoPaginate: false, maxResults: 500 };
    while (query) {
      const [page, nextQuery] = await bucket.getFiles(query as never) as unknown as [Array<{ name: string }>, Record<string, unknown> | null, unknown];
      for (const file of page) if (!file.name.endsWith('/')) yield file;
      query = nextQuery ?? undefined;
    }
  }

  private async verifyAndReadManifest(bucketName: string, backupRunId: string): Promise<{
    prefix: string;
    manifest: ArchiveManifest;
    manifestSha256: string;
    manifestGeneration: string;
    checksumsGeneration: string;
    checksums: ArchiveObject[];
  }> {
    const prefix = this.prefix(backupRunId);
    const manifestKey = `${prefix}manifest.json`;
    const manifestPinned = await this.pinArchiveFile(bucketName, prefix, manifestKey);
    const manifestFile = manifestPinned.file;
    const [manifestBytes] = await manifestFile.download();
    const manifestSha256 = createHash('sha256').update(manifestBytes).digest('hex');
    if ((manifestPinned.metadata.metadata as Record<string, unknown> | undefined)?.sha256 !== manifestSha256) {
      throw new Error('Global backup manifest integrity verification failed');
    }
    const manifest = JSON.parse(manifestBytes.toString('utf8')) as ArchiveManifest;
    if (manifest.version !== 1 || manifest.backupRunId !== backupRunId || manifest.checksumsKey !== `${prefix}checksums.json`
      || !SHA256.test(manifest.tenantManifestSha256) || !SHA256.test(manifest.checksumsSha256)) {
      throw new Error('Global backup manifest is incompatible');
    }
    const checksumsPinned = await this.pinArchiveFile(bucketName, prefix, manifest.checksumsKey);
    const checksumsFile = checksumsPinned.file;
    const [checksumsBytes] = await checksumsFile.download();
    const checksumsSha256 = createHash('sha256').update(checksumsBytes).digest('hex');
    if (checksumsSha256 !== manifest.checksumsSha256
      || (checksumsPinned.metadata.metadata as Record<string, unknown> | undefined)?.sha256 !== checksumsSha256) {
      throw new Error('Global backup checksums manifest integrity verification failed');
    }
    const checksums = JSON.parse(checksumsBytes.toString('utf8')) as ArchiveObject[];
    if (!Array.isArray(checksums) || checksums.length !== manifest.mediaObjectCount + 1
      || checksums.some((entry) => !SHA256.test(entry.sha256) || !Number.isSafeInteger(entry.sizeBytes) || entry.sizeBytes < 0)) {
      throw new Error('Global backup checksums manifest is incompatible');
    }
    const databaseEntry = checksums.find((entry) => entry.key === manifest.database.key);
    if (!databaseEntry || databaseEntry.sha256 !== manifest.database.sha256 || databaseEntry.sizeBytes !== manifest.database.sizeBytes) {
      throw new Error('Global backup database metadata differs from its manifest');
    }
    for (const entry of checksums) this.assertArchiveKey(prefix, entry.key);
    return {
      prefix,
      manifest,
      manifestSha256,
      manifestGeneration: manifestPinned.generation,
      checksumsGeneration: checksumsPinned.generation,
      checksums,
    };
  }

  async verifyPublishedArchive(backupRunId: string, expectedManifestSha256: string): Promise<GlobalBackupArchiveVerification> {
    const { archiveBucket, kmsKey } = this.getConfiguration();
    await this.assertProtectedBucket(archiveBucket, kmsKey);
    const verified = await this.verifyAndReadManifest(archiveBucket, backupRunId);
    if (verified.manifestSha256 !== expectedManifestSha256) {
      throw new Error('Global backup archive manifest changed after publication');
    }

    for (const [key, generation] of [
      [`${verified.prefix}manifest.json`, verified.manifestGeneration],
      [`${verified.prefix}checksums.json`, verified.checksumsGeneration],
    ]) {
      const [metadata] = await this.archiveFile(archiveBucket, verified.prefix, key, generation).getMetadata();
      if (metadata.kmsKeyName !== kmsKey) {
        throw new Error('Global backup archive object CMEK verification failed');
      }
    }
    for (const entry of verified.checksums) {
      const pinned = await this.pinArchiveFile(archiveBucket, verified.prefix, entry.key);
      if (pinned.metadata.kmsKeyName !== kmsKey) {
        throw new Error('Global backup archive object CMEK verification failed');
      }
      await this.verifyStream(archiveBucket, verified.prefix, entry, undefined, pinned.generation);
    }

    return {
      status: 'VERIFIED',
      objectPrefix: verified.prefix,
      manifestSha256: verified.manifestSha256,
      checksumsSha256: verified.manifest.checksumsSha256,
      verifiedObjectCount: verified.checksums.length,
      mediaObjectCount: verified.manifest.mediaObjectCount,
      kmsProtected: true,
    };
  }

  async discardUnverifiedBackup(backupRunId: string): Promise<void> {
    const { archiveBucket, kmsKey } = this.getConfiguration();
    await this.assertProtectedBucket(archiveBucket, kmsKey);
    const prefix = this.prefix(backupRunId);
    let query: Record<string, unknown> | undefined = { prefix, autoPaginate: false, maxResults: 500 };
    while (query) {
      const [files, nextQuery] = await this.storage.bucket(archiveBucket).getFiles(query as never) as unknown as [Array<{ name: string; delete(options: { ignoreNotFound: boolean }): Promise<unknown> }>, Record<string, unknown> | null, unknown];
      for (const file of files) {
        this.assertArchiveKey(prefix, file.name);
        await file.delete({ ignoreNotFound: true });
      }
      query = nextQuery ?? undefined;
    }
  }

  private async verifyStream(
    bucketName: string,
    prefix: string,
    entry: ArchiveObject,
    destination?: string,
    generation?: string,
  ): Promise<void> {
    const hash = createHash('sha256');
    let sizeBytes = 0;
    const digestStream = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        sizeBytes += chunk.length;
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    const source = this.archiveFile(bucketName, prefix, entry.key, generation).createReadStream();
    const sink = destination ? createWriteStream(destination, { flags: 'wx' }) : new Writable({ write(_chunk, _encoding, callback) { callback(); } });
    await pipeline(source, digestStream, sink);
    if (sizeBytes !== entry.sizeBytes || hash.digest('hex') !== entry.sha256) {
      throw new Error('Global backup archive object integrity verification failed');
    }
  }

  async publish(input: GlobalBackupArchivePublishInput): Promise<GlobalBackupArchiveResult> {
    if (!this.isWriteEnabled()) return { status: 'DISABLED', objectPrefix: null, manifestSha256: null, mediaObjectCount: 0 };
    const { archiveBucket, mediaBucket, kmsKey } = this.getConfiguration();
    await this.assertProtectedBucket(archiveBucket, kmsKey);
    const prefix = this.prefix(input.backupRunId);
    if (!/^[a-zA-Z0-9_.-]{1,255}\.sql\.gz$/.test(input.fileName) || !SHA256.test(input.databaseSha256)
      || !SHA256.test(input.tenantManifestSha256) || !Number.isSafeInteger(input.databaseSizeBytes) || input.databaseSizeBytes <= 0) {
      throw new Error('Global backup archive input is invalid');
    }
    const uploadedKeys = new Set<string>();
    try {
      const mediaObjects: ArchiveObject[] = [];
      for await (const sourceObject of this.listMediaFiles(mediaBucket)) {
        const mediaKey = `${prefix}media/${sourceObject.name}`;
        this.assertArchiveKey(prefix, mediaKey);
        const source = this.storage.bucket(mediaBucket).file(sourceObject.name);
        const [sourceMetadata] = await source.getMetadata();
        const expectedSize = Number(sourceMetadata.size);
        const sourceGeneration = String(sourceMetadata.generation ?? '');
        if (!Number.isSafeInteger(expectedSize) || expectedSize < 0
          || !/^[1-9][0-9]*$/.test(sourceGeneration)) {
          throw new Error('Media object generation or size is invalid');
        }
        // Read the exact generation that was inventoried. A replacement during
        // the capture must not silently change the archived bytes.
        const pinnedSource = this.storage.bucket(mediaBucket).file(sourceObject.name, { generation: sourceGeneration });
        uploadedKeys.add(mediaKey);
        mediaObjects.push(await this.uploadStream(archiveBucket, kmsKey, prefix, mediaKey, pinnedSource.createReadStream(), { sizeBytes: expectedSize }));
      }
      const databaseKey = `${prefix}database/${input.fileName}`;
      uploadedKeys.add(databaseKey);
      const database = await this.uploadStream(archiveBucket, kmsKey, prefix, databaseKey, createReadStream(input.databasePath), {
        sizeBytes: input.databaseSizeBytes,
        sha256: input.databaseSha256,
      });
      const checksums = [database, ...mediaObjects].sort((left, right) => left.key.localeCompare(right.key));
      const checksumsBytes = Buffer.from(`${JSON.stringify(checksums)}\n`, 'utf8');
      const checksumsSha256 = createHash('sha256').update(checksumsBytes).digest('hex');
      const checksumsKey = `${prefix}checksums.json`;
      uploadedKeys.add(checksumsKey);
      await this.uploadStream(archiveBucket, kmsKey, prefix, checksumsKey, Readable.from(checksumsBytes), {
        sizeBytes: checksumsBytes.length,
        sha256: checksumsSha256,
      });
      const manifest: ArchiveManifest = {
        version: 1,
        backupRunId: input.backupRunId,
        fileName: input.fileName,
        capturedAt: new Date().toISOString(),
        database,
        mediaObjectCount: mediaObjects.length,
        tenantCount: input.tenantCount,
        tenantManifestSha256: input.tenantManifestSha256,
        checksumsKey,
        checksumsSha256,
      };
      const manifestBytes = Buffer.from(`${JSON.stringify(manifest)}\n`, 'utf8');
      const manifestSha256 = createHash('sha256').update(manifestBytes).digest('hex');
      const manifestKey = `${prefix}manifest.json`;
      uploadedKeys.add(manifestKey);
      await this.uploadStream(archiveBucket, kmsKey, prefix, manifestKey, Readable.from(manifestBytes), {
        sizeBytes: manifestBytes.length,
        sha256: manifestSha256,
      });
      return { status: 'PUBLISHED', objectPrefix: prefix, manifestSha256, mediaObjectCount: mediaObjects.length };
    } catch (error) {
      const cleanup = await Promise.allSettled([...uploadedKeys].map((key) => this.storage.bucket(archiveBucket).file(key).delete({ ignoreNotFound: true })));
      if (cleanup.some((result) => result.status === 'rejected')) throw new Error('Global backup archive failed and unpublished cleanup was incomplete');
      throw error;
    }
  }

  async materializeDatabaseBackup(backupRunId: string, fileName: string, expectedSha256: string): Promise<{ filePath: string; temporaryDirectory: string }> {
    const { archiveBucket, kmsKey } = this.getConfiguration();
    await this.assertProtectedBucket(archiveBucket, kmsKey);
    const verified = await this.verifyAndReadManifest(archiveBucket, backupRunId);
    if (verified.manifest.fileName !== fileName || verified.manifest.database.sha256 !== expectedSha256) {
      throw new Error('Global backup manifest does not match the persisted backup record');
    }
    const temporaryDirectory = await mkdtemp(join(tmpdir(), 'pubsystem-global-restore-'));
    const filePath = resolve(temporaryDirectory, basename(fileName));
    if (!filePath.startsWith(`${temporaryDirectory}${sep}`)) {
      await rm(temporaryDirectory, { recursive: true, force: true });
      throw new Error('Global backup restore path is invalid');
    }
    const temporaryFilePath = `${filePath}.tmp`;
    try {
      for (const entry of verified.checksums) {
        const pinned = await this.pinArchiveFile(archiveBucket, verified.prefix, entry.key);
        if (entry.key === verified.manifest.database.key) {
          await this.verifyStream(archiveBucket, verified.prefix, entry, temporaryFilePath, pinned.generation);
        } else {
          await this.verifyStream(archiveBucket, verified.prefix, entry, undefined, pinned.generation);
        }
      }
      await rename(temporaryFilePath, filePath);
      return { filePath, temporaryDirectory };
    } catch (error) {
      await rm(temporaryDirectory, { recursive: true, force: true });
      throw error;
    }
  }
}
