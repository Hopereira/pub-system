import { Injectable, Scope } from '@nestjs/common';
import { GcsStorageService } from '../../shared/storage/gcs-storage.service';

export const TENANT_RECOVERY_POINT_OBJECT_STORAGE = Symbol('TENANT_RECOVERY_POINT_OBJECT_STORAGE');

export interface TenantRecoveryPointObjectStorage {
  prepare(): Promise<void>;
  writeObject(objectKey: string, contents: Buffer, checksumSha256: string): Promise<void>;
  readObject(objectKey: string): Promise<Buffer>;
  listPrefix(prefix: string): Promise<string[]>;
  deletePrefix(prefix: string): Promise<void>;
}

/** Uses the existing GCS bucket and identity; it adds no bucket or credential configuration. */
@Injectable({ scope: Scope.REQUEST })
export class GcsTenantRecoveryPointObjectStorage implements TenantRecoveryPointObjectStorage {
  constructor(private readonly storage: GcsStorageService) {}

  prepare(): Promise<void> {
    return this.storage.assertRecoveryStorageProtected();
  }

  writeObject(objectKey: string, contents: Buffer, checksumSha256: string): Promise<void> {
    return this.storage.writeTenantRecoveryObject(objectKey, contents, checksumSha256);
  }

  readObject(objectKey: string): Promise<Buffer> {
    return this.storage.readTenantRecoveryObject(objectKey);
  }

  listPrefix(prefix: string): Promise<string[]> {
    return this.storage.listTenantRecoveryPrefix(prefix);
  }

  deletePrefix(prefix: string): Promise<void> {
    return this.storage.deleteTenantRecoveryPrefix(prefix);
  }
}
