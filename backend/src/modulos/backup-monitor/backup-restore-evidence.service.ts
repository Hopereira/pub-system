import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  BackupRestoreEvidence,
  RestoreByteIdentityStatus,
  RestoreEvidenceSafeErrorCode,
  RestoreEvidenceVerificationStatus,
} from './entities/backup-restore-evidence.entity';

export class BackupRestoreEvidencePersistenceError extends Error {
  readonly safeErrorCode: RestoreEvidenceSafeErrorCode = 'EVIDENCE_PERSIST_FAILED';
  readonly verificationStatus: RestoreEvidenceVerificationStatus = 'unavailable';
  readonly byteIdentityStatus: RestoreByteIdentityStatus = 'unavailable';

  constructor(operation: string) {
    super(`Restore evidence persistence failed: ${operation}`);
  }
}

export interface CreateRestoreEvidenceAttemptInput {
  backupRecordId: string;
  restoreRunId: string;
  expectedArtifactChecksumSha256: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface RestoreEvidenceSnapshot {
  evidenceId: string;
  restoreRunId: string;
  backupRecordId: string | null;
  expectedArtifactChecksumSha256: string | null;
  preRestoreArtifactChecksumSha256: string | null;
  consumedArtifactChecksumSha256: string | null;
  artifactSizeBytes: number | null;
  preRestoreArtifactVerifiedAt: Date | null;
  consumedArtifactVerifiedAt: Date | null;
  restoreStatus: string;
  restoreFinishedAt: Date | null;
  verificationStatus: RestoreEvidenceVerificationStatus;
  byteIdentityStatus: RestoreByteIdentityStatus;
  safeErrorCode: RestoreEvidenceSafeErrorCode | null;
}

@Injectable()
export class BackupRestoreEvidenceService {
  constructor(
    @InjectRepository(BackupRestoreEvidence)
    private readonly evidenceRepo: Repository<BackupRestoreEvidence>,
  ) {}

  async createAttempt(input: CreateRestoreEvidenceAttemptInput): Promise<BackupRestoreEvidence> {
    const evidence = this.evidenceRepo.create({
      backupRecordId: input.backupRecordId,
      restoreRunId: input.restoreRunId,
      expectedArtifactChecksumSha256: input.expectedArtifactChecksumSha256,
      verificationStatus: 'unknown',
      restoreStatus: 'running',
      byteIdentityStatus: 'unknown',
      metadata: input.metadata ?? null,
    });
    return this.evidenceRepo.save(evidence);
  }

  async markPreVerified(
    restoreRunId: string,
    values: {
      checksumSha256: string;
      artifactSizeBytes: number;
      artifactMtime: Date;
      verifiedAt: Date;
      restoreStartedAt: Date;
    },
  ): Promise<void> {
    const result = await this.evidenceRepo.update(
      { restoreRunId },
      {
        preRestoreArtifactChecksumSha256: values.checksumSha256,
        artifactSizeBytes: values.artifactSizeBytes,
        artifactMtime: values.artifactMtime,
        preRestoreArtifactVerifiedAt: values.verifiedAt,
        restoreStartedAt: values.restoreStartedAt,
        verificationStatus: 'pre_verified',
      },
    );
    this.assertSingleRowUpdated(result, 'mark_pre_verified');
  }

  async markConsumedVerified(
    restoreRunId: string,
    values: { checksumSha256: string; verifiedAt: Date },
  ): Promise<void> {
    const result = await this.evidenceRepo.update(
      { restoreRunId },
      {
        consumedArtifactChecksumSha256: values.checksumSha256,
        consumedArtifactVerifiedAt: values.verifiedAt,
        verificationStatus: 'consumed_verified',
      },
    );
    this.assertSingleRowUpdated(result, 'mark_consumed_verified');
  }

  async markTerminal(
    restoreRunId: string,
    values: {
      restoreStatus: string;
      byteIdentityStatus: RestoreByteIdentityStatus;
      restoreFinishedAt: Date;
      safeErrorCode?: RestoreEvidenceSafeErrorCode | null;
      metadata?: Record<string, unknown> | null;
    },
  ): Promise<void> {
    const result = await this.evidenceRepo.update(
      { restoreRunId },
      {
        restoreStatus: values.restoreStatus,
        byteIdentityStatus: values.byteIdentityStatus,
        restoreFinishedAt: values.restoreFinishedAt,
        safeErrorCode: values.safeErrorCode ?? null,
        ...(values.metadata === undefined ? {} : { metadata: values.metadata }),
      },
    );
    this.assertSingleRowUpdated(result, 'mark_terminal');
  }

  async getLatestSnapshotForBackup(backupRecordId: string): Promise<RestoreEvidenceSnapshot | null> {
    const evidence = await this.evidenceRepo.findOne({
      where: { backupRecordId },
      order: { createdAt: 'DESC', restoreFinishedAt: 'DESC', id: 'DESC' },
    });

    if (!evidence) return null;

    return {
      evidenceId: evidence.id,
      restoreRunId: evidence.restoreRunId,
      backupRecordId: evidence.backupRecordId,
      expectedArtifactChecksumSha256: evidence.expectedArtifactChecksumSha256,
      preRestoreArtifactChecksumSha256: evidence.preRestoreArtifactChecksumSha256,
      consumedArtifactChecksumSha256: evidence.consumedArtifactChecksumSha256,
      artifactSizeBytes: evidence.artifactSizeBytes,
      preRestoreArtifactVerifiedAt: evidence.preRestoreArtifactVerifiedAt,
      consumedArtifactVerifiedAt: evidence.consumedArtifactVerifiedAt,
      restoreStatus: evidence.restoreStatus,
      restoreFinishedAt: evidence.restoreFinishedAt,
      verificationStatus: evidence.verificationStatus,
      byteIdentityStatus: evidence.byteIdentityStatus,
      safeErrorCode: evidence.safeErrorCode,
    };
  }

  private assertSingleRowUpdated(result: { affected?: number | null }, operation: string): void {
    if (result.affected !== 1) {
      throw new BackupRestoreEvidencePersistenceError(operation);
    }
  }
}
