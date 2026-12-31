import { Injectable, Logger, BadRequestException, ConflictException, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import * as zlib from 'zlib';
import { execFile } from 'child_process';
import { BackupOrigin, BackupRecord, BackupStatus, IntegrityStatus } from './entities/backup-record.entity';
import { BackupValidationEvent } from './entities/backup-validation-event.entity';
import { BackupCoverageCoordinatorService } from './backup-coverage-coordinator.service';
import { GlobalBackupArchiveVerification } from './global-backup-archive.store';
import { BackupRestoreTestService } from './backup-restore-test.service';
import { ListBackupsQueryDto, ListBackupEventsQueryDto } from './dto/list-backups-query.dto';
import { CleanupPolicyDto } from './dto/backup-actions.dto';
import { sanitizeAuditData } from '../audit/helpers/sanitize-audit-data.helper';

export const ALLOWED_EXTENSIONS = ['.sql', '.sql.gz', '.dump'] as const;

const SQL_MARKERS = ['PostgreSQL database dump', 'CREATE ', 'INSERT ', 'COPY ', 'SET ', '-- '];

export interface BackupCurrentStatus {
  status: BackupStatus;
  checkedAt: string;
  backupDir: string;
  maxAgeHours: number;
  lastBackup: {
    fileName: string;
    fileSizeBytes: number | null;
    lastModifiedAt: string | null;
    ageHours: number | null;
    isEmpty: boolean;
    isRecent: boolean;
    isReadable: boolean;
    integrityStatus: IntegrityStatus;
    restoreTestStatus: string;
    checksumSha256: string | null;
  } | null;
  summary: {
    totalFiles: number;
    validFiles: number;
    oldFiles: number;
    emptyFiles: number;
    unreadableFiles: number;
  };
  warnings: string[];
}

export interface BackupScanResult {
  scanned: number;
  created: number;
  updated: number;
  missing: number;
  skipped: number;
  status: BackupStatus;
  reason: string;
  currentHealthStatus: BackupStatus;
  missingRecords: Array<{
    id: string;
    fileName: string;
    previousStatus: BackupStatus;
  }>;
  latestBackupFileName: string | null;
  latestBackupStatus: BackupStatus | null;
  restoreTestStatus: string | null;
}

export interface BackupRecordView {
  id: string;
  fileName: string;
  relativePath: string;
  fileSizeBytes: number | null;
  extension: string | null;
  backupType: string;
  origin: BackupOrigin;
  status: BackupStatus;
  statusReason: string | null;
  detectedAt: Date;
  lastModifiedAt: Date | null;
  ageHours: number | null;
  checksumSha256: string | null;
  existsPhysically: boolean;
  isProtected: boolean;
  protectedReason: string | null;
  integrityStatus: IntegrityStatus;
  restoreTestStatus: string;
  lastRestoreTestAt: Date | null;
  lastValidationAt: Date | null;
  deletedAt: Date | null;
  canDelete: boolean;
  cannotDeleteReason: string | null;
  events?: BackupValidationEvent[];
}

export interface CleanupPreview {
  candidatos: BackupRecordView[];
  quantidade: number;
  espacoLiberavelBytes: number;
  bloqueados: Array<{ id: string; fileName: string; reason: string }>;
  protegidos: Array<{ id: string; fileName: string; reason: string }>;
  backupMaisRecentePreservado: boolean;
}

export interface BackupValidationResult {
  id: string;
  fileName: string;
  status: BackupStatus;
  integrityStatus: 'valid' | 'invalid' | 'unknown';
  statusReason: string | null;
  validationMessage: string;
  checksumSha256: string | null;
  validatedAt: string;
  details: string[];
}

@Injectable()
export class BackupMonitorService {
  private readonly logger = new Logger(BackupMonitorService.name);
  readonly backupDir: string;
  readonly maxAgeHours: number;
  readonly minSizeBytes: number;

  constructor(
    @InjectRepository(BackupRecord)
    private readonly recordRepo: Repository<BackupRecord>,
    @InjectRepository(BackupValidationEvent)
    private readonly eventRepo: Repository<BackupValidationEvent>,
    private readonly dataSource: DataSource,
    private readonly restoreTestService: BackupRestoreTestService,
    @Optional()
    private readonly coverageCoordinator?: BackupCoverageCoordinatorService,
  ) {
    this.backupDir = process.env.BACKUP_DIR || '';
    this.maxAgeHours = parseInt(process.env.BACKUP_MAX_AGE_HOURS || '24', 10);
    this.minSizeBytes = parseInt(process.env.BACKUP_MIN_SIZE_BYTES || '1024', 10);
  }

  // ─── getCurrentStatus ─────────────────────────────────────────────────────

  async getCurrentStatus(): Promise<BackupCurrentStatus> {
    const checkedAt = new Date().toISOString();
    const warnings: string[] = [];

    if (!this.backupDir) {
      return {
        status: 'unavailable',
        checkedAt,
        backupDir: '',
        maxAgeHours: this.maxAgeHours,
        lastBackup: null,
        summary: { totalFiles: 0, validFiles: 0, oldFiles: 0, emptyFiles: 0, unreadableFiles: 0 },
        warnings: ['BACKUP_DIR não configurado. Configure a variável de ambiente BACKUP_DIR.'],
      };
    }

    if (!fs.existsSync(this.backupDir)) {
      await this.recordValidationEvent({
        eventType: 'backup_missing',
        status: 'unavailable',
        message: 'Diretório oficial de backup não existe',
      });
      return {
        status: 'unavailable',
        checkedAt,
        backupDir: 'configured',
        maxAgeHours: this.maxAgeHours,
        lastBackup: null,
        summary: { totalFiles: 0, validFiles: 0, oldFiles: 0, emptyFiles: 0, unreadableFiles: 0 },
        warnings: ['Diretório de backup não existe'],
      };
    }

    let files: string[] = [];
    try {
      files = fs.readdirSync(this.backupDir).filter((f) => this.isAllowedExtension(f));
    } catch (e) {
      return {
        status: 'unavailable',
        checkedAt,
        backupDir: 'configured',
        maxAgeHours: this.maxAgeHours,
        lastBackup: null,
        summary: { totalFiles: 0, validFiles: 0, oldFiles: 0, emptyFiles: 0, unreadableFiles: 0 },
        warnings: ['Erro ao ler diretório de backup'],
      };
    }

    if (files.length === 0) {
      await this.recordValidationEvent({
        eventType: 'backup_missing',
        status: 'critical',
        message: 'Nenhum arquivo de backup encontrado no diretório',
      });
      return {
        status: 'critical',
        checkedAt,
        backupDir: 'configured',
        maxAgeHours: this.maxAgeHours,
        lastBackup: null,
        summary: { totalFiles: 0, validFiles: 0, oldFiles: 0, emptyFiles: 0, unreadableFiles: 0 },
        warnings: ['Nenhum backup encontrado'],
      };
    }

    // Build stats
    let totalFiles = 0;
    let validFiles = 0;
    let oldFiles = 0;
    let emptyFiles = 0;
    let unreadableFiles = 0;
    let latestRecord: BackupRecord | null = null;

    for (const fileName of files) {
      totalFiles++;
      const filePath = path.join(this.backupDir, fileName);

      let stat: fs.Stats | null = null;
      try {
        stat = fs.statSync(filePath);
      } catch {
        unreadableFiles++;
        continue;
      }

      const ageHours = (Date.now() - stat.mtime.getTime()) / 3600_000;
      const isEmpty = stat.size === 0;
      const isRecent = ageHours <= this.maxAgeHours;
      const isReadable = this.canReadFile(filePath);

      if (isEmpty) emptyFiles++;
      if (!isRecent) oldFiles++;
      if (!isReadable) { unreadableFiles++; }

      const ext = this.getExtension(fileName);

      const record = await this.upsertRecord({
        fileName,
        filePath,
        fileSizeBytes: stat.size,
        extension: ext,
        lastModifiedAt: stat.mtime,
        ageHours,
        isEmpty,
        isRecent,
        isReadable,
        status: this.computeFileStatus(isEmpty, isReadable, isRecent),
      });

      if (isReadable && !isEmpty) validFiles++;
      if (!latestRecord || stat.mtime > (latestRecord.lastModifiedAt ?? new Date(0))) {
        latestRecord = record;
      }
    }

    // Overall status
    let status: BackupStatus = 'ok';
    if (!latestRecord) {
      status = 'critical';
    } else if (latestRecord.isEmpty) {
      status = 'critical';
      warnings.push('Arquivo de backup mais recente está vazio');
    } else if (!latestRecord.isReadable) {
      status = 'critical';
      warnings.push('Arquivo de backup mais recente não é legível');
    } else if (latestRecord.status === 'invalid' || latestRecord.integrityStatus === 'invalid' || latestRecord.integrityStatus === 'empty' || latestRecord.integrityStatus === 'unreadable') {
      status = 'critical';
      warnings.push(latestRecord.statusReason ?? 'Backup mais recente está inválido');
    } else if (!latestRecord.isRecent) {
      status = 'critical';
      warnings.push(`Backup mais recente tem ${latestRecord.ageHours?.toFixed(1)}h (máximo: ${this.maxAgeHours}h)`);
    } else if (latestRecord.restoreTestStatus === 'failed') {
      status = 'critical';
      warnings.push('Restore test falhou para o backup mais recente');
    } else if (this.isRestoreTestConfigurationMissing()) {
      status = 'warning';
      warnings.push('Restore test não está configurado');
    }

    return {
      status,
      checkedAt,
      backupDir: 'configured',
      maxAgeHours: this.maxAgeHours,
      lastBackup: latestRecord
        ? {
            fileName: latestRecord.fileName,
            fileSizeBytes: latestRecord.fileSizeBytes,
            lastModifiedAt: latestRecord.lastModifiedAt?.toISOString() ?? null,
            ageHours: latestRecord.ageHours !== null ? Number(latestRecord.ageHours) : null,
            isEmpty: latestRecord.isEmpty,
            isRecent: latestRecord.isRecent,
            isReadable: latestRecord.isReadable,
            integrityStatus: latestRecord.integrityStatus,
            restoreTestStatus: latestRecord.restoreTestStatus,
            checksumSha256: latestRecord.checksumSha256,
          }
        : null,
      summary: { totalFiles, validFiles, oldFiles, emptyFiles, unreadableFiles },
      warnings,
    };
  }

  // ─── scanBackupDirectory ──────────────────────────────────────────────────

  async scanBackupDirectory(): Promise<BackupScanResult> {
    let scanned = 0;
    let created = 0;
    let updated = 0;
    let missing = 0;
    let skipped = 0;

    if (!this.backupDir || !fs.existsSync(this.backupDir)) {
      await this.recordValidationEvent({
        eventType: 'scan_error',
        status: 'unavailable',
        message: 'Scan falhou: diretório oficial não existe',
      });
      return this.buildScanResult(0, 0, 0, 0, 0, 'unavailable', 'backup_directory_unavailable', null, []);
    }

    let files: string[] = [];
    try {
      files = fs.readdirSync(this.backupDir).filter((f) => this.isAllowedExtension(f));
    } catch (e) {
      await this.recordValidationEvent({
        eventType: 'scan_error',
        status: 'critical',
        message: `Erro ao ler diretório: ${(e as Error).message}`,
      });
      return this.buildScanResult(0, 0, 0, 0, 0, 'critical', 'scan_directory_read_error', null, []);
    }

    const physicalNames = new Set(files);
    const records = await this.recordRepo.find();
    const missingRecords: BackupScanResult['missingRecords'] = [];
    for (const record of records) {
      if (record.status !== 'deleted' && !physicalNames.has(record.fileName)) {
        missing++;
        missingRecords.push({
          id: record.id,
          fileName: record.fileName,
          previousStatus: record.status,
        });
        await this.recordRepo.save({
          ...record,
          filePath: null,
          existsPhysically: false,
          status: 'missing',
          statusReason: 'Arquivo registrado não existe no diretório oficial',
          isReadable: false,
        });
        await this.recordValidationEvent({
          backupRecordId: record.id,
          eventType: 'backup_missing',
          status: 'critical',
          message: `Arquivo registrado não encontrado: ${record.fileName}`,
          details: { fileName: record.fileName },
        });
      }
    }

    for (const fileName of files) {
      scanned++;
      const filePath = path.join(this.backupDir, fileName);

      let stat: fs.Stats;
      try {
        const safePath = this.resolveSafeExistingFile(fileName);
        stat = fs.statSync(safePath);
      } catch {
        skipped++;
        continue;
      }

      const existing = await this.recordRepo.findOne({ where: { fileName } });
      const ageHours = (Date.now() - stat.mtime.getTime()) / 3600_000;
      const isEmpty = stat.size === 0;
      const isTooSmall = stat.size < this.minSizeBytes;
      const isRecent = ageHours <= this.maxAgeHours;
      const isReadable = this.canReadFile(filePath);
      const ext = this.getExtension(fileName);
      let fileStatus = this.computeFileStatus(isEmpty || isTooSmall, isReadable, isRecent);
      let checksumSha256: string | null = null;
      try {
        checksumSha256 = await this.computeSha256(filePath);
      } catch { /* validation records the readable state */ }
      const checksumChanged = Boolean(existing?.checksumSha256 && checksumSha256 && existing.checksumSha256 !== checksumSha256);
      if (checksumChanged) fileStatus = 'critical';

      const savedRecord = await this.upsertRecord({
        fileName,
        filePath,
        fileSizeBytes: stat.size,
        extension: ext,
        lastModifiedAt: stat.mtime,
        ageHours,
        isEmpty,
        isRecent,
        isReadable,
        status: fileStatus,
        checksumSha256,
        statusReason: checksumChanged
          ? 'Checksum divergiu do valor registrado anteriormente'
          : isTooSmall
            ? `Arquivo menor que o mínimo configurado (${this.minSizeBytes} bytes)`
            : null,
      });

      if (existing) {
        updated++;
        if (checksumChanged) {
          await this.recordValidationEvent({
            backupRecordId: existing.id,
            eventType: 'backup_checksum_changed',
            status: 'critical',
            message: `Checksum alterado: ${fileName}`,
            details: { fileName, previousChecksum: existing.checksumSha256, checksumSha256 },
          });
        } else if (isEmpty || isTooSmall) {
          await this.recordValidationEvent({
            backupRecordId: existing.id,
            eventType: 'backup_empty',
            status: 'critical',
            message: `Arquivo vazio detectado: ${fileName}`,
            details: { fileName, fileSizeBytes: stat.size },
          });
        } else if (!isRecent) {
          await this.recordValidationEvent({
            backupRecordId: existing.id,
            eventType: 'backup_old',
            status: 'warning',
            message: `Backup antigo: ${fileName} (${ageHours.toFixed(1)}h)`,
            details: { fileName, ageHours: Number(ageHours.toFixed(2)) },
          });
        } else {
          await this.recordValidationEvent({
            backupRecordId: existing.id,
            eventType: 'backup_detected',
            status: 'ok',
            message: `Backup detectado: ${fileName} (${ageHours.toFixed(1)}h)`,
            details: { fileName, ageHours: Number(ageHours.toFixed(2)), fileSizeBytes: stat.size },
          });
        }
      } else {
        created++;
        await this.recordValidationEvent({
          backupRecordId: savedRecord.id,
          eventType: 'backup_detected',
          status: fileStatus === 'ok' ? 'ok' : fileStatus,
          message: `Novo backup detectado: ${fileName}`,
          details: { fileName, ageHours: Number(ageHours.toFixed(2)), fileSizeBytes: stat.size },
        });
      }
    }

    await this.recordValidationEvent({
      eventType: 'scan_completed',
      status: files.length === 0 ? 'critical' : missing > 0 ? 'warning' : 'ok',
      message: `Scan concluído: ${scanned} arquivo(s) processado(s), ${missing} ausente(s)`,
      details: { scanned, created, updated, missing, skipped },
    });

    const currentStatus = await this.getCurrentStatus();
    const hasRealHealthRisk = currentStatus.status === 'critical' || currentStatus.status === 'unavailable';
    const status: BackupStatus = hasRealHealthRisk
      ? currentStatus.status
      : missing > 0
        ? 'warning'
        : currentStatus.status;
    const reason = hasRealHealthRisk
      ? this.resolveHealthRiskReason(currentStatus)
      : missing > 0
        ? 'inventory_inconsistent'
        : currentStatus.status === 'warning'
          ? 'health_warning'
          : 'ok';

    return this.buildScanResult(scanned, created, updated, missing, skipped, status, reason, currentStatus, missingRecords);
  }

  // ─── createBackup ─────────────────────────────────────────────────────────

  async createBackup(
    origin: BackupOrigin = 'manual',
    options: { requireGlobalArchiveVerification?: boolean } = {},
  ): Promise<{
    fileName: string;
    fileSizeBytes: number;
    durationMs: number;
    checksumSha256: string;
    backupRunId?: string;
    coverageBatchId?: string;
    globalArchiveVerification?: GlobalBackupArchiveVerification;
  }> {
    if (this.coverageCoordinator) {
      return this.coverageCoordinator.createBackupWithCoverage({
        backupDir: this.backupDir,
        minSizeBytes: this.minSizeBytes,
        origin,
        requireGlobalArchiveVerification: options.requireGlobalArchiveVerification,
      });
    }

    if (options.requireGlobalArchiveVerification) {
      throw new BadRequestException({ message: 'C3 global archive coordinator is required for this backup', code: 'C3_GLOBAL_ARCHIVE_REQUIRED' });
    }

    if (!this.backupDir) {
      throw new BadRequestException({
        message: 'Backup directory is not configured. Set BACKUP_DIR environment variable pointing to a writable persistent volume.',
        code: 'BACKUP_DIR_NOT_CONFIGURED',
      });
    }

    if (!fs.existsSync(this.backupDir)) {
      throw new BadRequestException({
        message: 'Backup directory does not exist. Create it and ensure it is writable by the container process.',
        code: 'BACKUP_DIR_NOT_FOUND',
      });
    }

    // Verify write permission before attempting backup
    try {
      const testFile = path.join(this.backupDir, '.write_test');
      fs.writeFileSync(testFile, '');
      fs.unlinkSync(testFile);
    } catch {
      await this.recordValidationEvent({
        eventType: 'backup_permission_error',
        status: 'critical',
        message: 'BACKUP_DIR sem permissão de escrita',
      });
      throw new BadRequestException({
        message: 'Backup directory is not writable. Configure BACKUP_DIR with a writable persistent volume.',
        code: 'BACKUP_DIR_NOT_WRITABLE',
      });
    }

    // Verify pg_dump binary exists before creating file
    await this.assertPgDumpAvailable();

    const host     = process.env.DB_HOST     || 'localhost';
    const port     = process.env.DB_PORT     || '5432';
    const user     = process.env.DB_USER     || 'pubuser';
    const password = process.env.DB_PASSWORD || '';
    const database = process.env.DB_DATABASE || 'pubsystem';

    if (!password) throw new Error('DB_PASSWORD não configurado');

    const ts       = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `backup_${database}_${ts}.sql.gz`;
    const filePath = path.join(this.backupDir, fileName);
    const tempPath = `${filePath}.tmp`;

    const startMs = Date.now();

    try {
      await new Promise<void>((resolve, reject) => {
        const env = { ...process.env, PGPASSWORD: password };

        const pgDump = execFile(
          'pg_dump',
          ['-h', host, '-p', port, '-U', user, '-d', database, '--no-password', '-Fp'],
          { env, maxBuffer: 512 * 1024 * 1024 },
          (err) => { if (err) reject(new Error(`pg_dump falhou: ${err.message}`)); },
        );

        const gzip   = zlib.createGzip({ level: 6 });
        const output = fs.createWriteStream(tempPath);

        pgDump.stdout!.pipe(gzip).pipe(output);

        output.on('finish', resolve);
        output.on('error', (e) => reject(new Error(`Erro ao escrever backup: ${e.message}`)));
        pgDump.stderr!.on('data', (d: Buffer) => {
          const msg = d.toString().trim();
          if (msg) this.logger.warn(`pg_dump stderr: ${msg}`);
        });
      });
    } catch (err) {
      this.safeUnlink(tempPath);
      const errMsg = err instanceof Error ? err.message : String(err);
      await this.recordValidationEvent({
        eventType: 'backup_failed',
        status: 'critical',
        message: `Backup falhou: ${errMsg}`,
        details: { fileName, error: errMsg },
      });
      throw new BadRequestException({
        message: `Backup falhou: ${errMsg}`,
        code: 'BACKUP_FAILED',
      });
    }

    // Validate final file size — do not register as success if empty
    let fileSizeBytes = 0;
    try {
      fileSizeBytes = fs.statSync(tempPath).size;
    } catch { /* ignore */ }

    if (fileSizeBytes === 0) {
      this.safeUnlink(tempPath);
      await this.recordValidationEvent({
        eventType: 'backup_failed',
        status: 'critical',
        message: `Backup gerou arquivo vazio: ${fileName}`,
        details: { fileName, fileSizeBytes: 0 },
      });
      throw new BadRequestException({
        message: 'Backup gerou arquivo vazio. Verifique as credenciais do banco e a conectividade entre os containers.',
        code: 'BACKUP_EMPTY_FILE',
      });
    }

    // CORREÇÃO: Validar que é gzip válido ANTES de mover para arquivo final
    const validation = await this.validateTempBackupFile(tempPath);
    if (!validation.valid) {
      this.safeUnlink(tempPath);
      await this.recordValidationEvent({
        eventType: 'backup_failed',
        status: 'critical',
        message: `Backup gerou arquivo gzip inválido: ${validation.reason}`,
        details: { fileName, reason: validation.reason, details: validation.details },
      });
      throw new BadRequestException({
        message: `Backup falhou: ${validation.reason}`,
        code: 'BACKUP_INVALID_GZIP',
        details: validation.details,
      });
    }

    // CORREÇÃO: Gerar checksum SHA256 após validação
    let checksumSha256: string;
    try {
      checksumSha256 = await this.computeSha256(tempPath);
    } catch (e) {
      this.safeUnlink(tempPath);
      const errMsg = e instanceof Error ? e.message : 'Erro ao gerar checksum';
      await this.recordValidationEvent({
        eventType: 'backup_failed',
        status: 'critical',
        message: `Falha ao gerar checksum: ${errMsg}`,
        details: { fileName, error: errMsg },
      });
      throw new BadRequestException({
        message: `Backup falhou ao gerar checksum: ${errMsg}`,
        code: 'BACKUP_CHECKSUM_FAILED',
      });
    }

    // Mover arquivo temporário para final apenas após todas as validações
    fs.renameSync(tempPath, filePath);
    const durationMs = Date.now() - startMs;

    // Salvar checksum em arquivo auxiliar
    try {
      fs.writeFileSync(`${filePath}.sha256`, `${checksumSha256}  ${fileName}\n`);
    } catch (e) {
      this.logger.warn(`Não foi possível salvar arquivo de checksum: ${e}`);
    }

    await this.recordValidationEvent({
      eventType: 'backup_created',
      status: 'ok',
      message: `Backup criado manualmente: ${fileName} (${(fileSizeBytes / 1024).toFixed(1)} KB em ${durationMs}ms, checksum: ${checksumSha256.slice(0, 16)}...)`,
      details: { fileName, fileSizeBytes, durationMs, checksumSha256 },
    });

    // Atualizar registro com checksum e marcar como válido
    await this.updateBackupRecordWithChecksum(fileName, checksumSha256);

    await this.scanBackupDirectory();

    this.logger.log(`Backup criado: ${fileName} (${fileSizeBytes} bytes, ${durationMs}ms, checksum: ${checksumSha256.slice(0, 16)}...)`);
    return { fileName, fileSizeBytes, durationMs, checksumSha256 };
  }

  private async updateBackupRecordWithChecksum(fileName: string, checksum: string): Promise<void> {
    try {
      const record = await this.recordRepo.findOne({ where: { fileName } });
      if (record) {
        record.checksumSha256 = checksum;
        record.integrityStatus = 'valid';
        record.lastValidationAt = new Date();
        await this.recordRepo.save(record);
      }
    } catch (e) {
      this.logger.warn(`Não foi possível atualizar registro com checksum: ${e}`);
    }
  }

  // ─── validateBackupFile ───────────────────────────────────────────────────

  async validateBackupFile(fileName: string): Promise<BackupValidationResult> {
    const details: string[] = [];

    // Security: block path traversal
    const safeName = path.basename(fileName);
    if (safeName !== fileName || fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) {
      throw new Error('Nome de arquivo inválido: path traversal bloqueado');
    }

    if (!this.isAllowedExtension(safeName)) {
      throw new Error(`Extensão não permitida. Permitidos: ${ALLOWED_EXTENSIONS.join(', ')}`);
    }

    const record = await this.recordRepo.findOne({ where: { fileName: safeName } });
    if (!record) throw new NotFoundException(`Registro de backup não encontrado: ${safeName}`);

    if (!fs.existsSync(this.backupDir)) {
      return this.persistValidationResult(record, 'unreadable', null, 'Diretório oficial de backup não existe', details, 'backup_invalid');
    }

    let filePath: string;
    try {
      filePath = this.resolveSafeExistingFile(safeName);
    } catch {
      return this.persistValidationResult(record, 'unreadable', null, 'Arquivo físico não encontrado', details, 'backup_invalid');
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
    } catch {
      return this.persistValidationResult(record, 'unreadable', null, 'Não foi possível obter metadados do arquivo', details, 'backup_invalid');
    }

    if (stat.size < this.minSizeBytes) {
      const reason = `Arquivo menor que o mínimo configurado (${stat.size}/${this.minSizeBytes} bytes)`;
      details.push(reason);
      return this.persistValidationResult(record, stat.size === 0 ? 'empty' : 'invalid', null, reason, details, 'file_too_small');
    }

    // Readability check
    try {
      const fd = fs.openSync(filePath, 'r');
      fs.closeSync(fd);
      details.push('Arquivo é legível');
    } catch {
      details.push('Arquivo não é legível (permissão negada)');
      return this.persistValidationResult(record, 'unreadable', null, 'Arquivo não é legível', details, 'backup_invalid');
    }

    // Compute SHA-256 (read full file)
    let checksumSha256: string | null = null;
    try {
      checksumSha256 = await this.computeSha256(filePath);
      details.push(`SHA-256: ${checksumSha256}`);
    } catch (e) {
      details.push(`Erro ao calcular checksum: ${(e as Error).message}`);
    }

    // Format-specific validation
    let integrityStatus: IntegrityStatus = 'not_checked';
    const ext = this.getExtension(safeName);

    if (ext === '.sql.gz' || ext === '.gz') {
      integrityStatus = await this.validateGzipFile(filePath, details);
    } else if (ext === '.sql') {
      integrityStatus = await this.validateSqlFile(filePath, details);
    } else if (ext === '.dump') {
      // .dump files: just check readability + checksum
      integrityStatus = checksumSha256 ? 'valid' : 'not_checked';
      details.push('.dump: verificação básica (sem parse de conteúdo)');
    }

    if (record.checksumSha256 && checksumSha256 && record.checksumSha256 !== checksumSha256) {
      return this.persistValidationResult(
        record,
        'invalid',
        checksumSha256,
        'Checksum atual diverge do checksum registrado',
        details,
        'checksum_mismatch',
        false,
      );
    }

    const invalidGzip = integrityStatus === 'invalid' && this.getExtension(safeName) === '.sql.gz';
    const reason = integrityStatus === 'valid'
      ? null
      : integrityStatus === 'invalid'
        ? invalidGzip ? 'Arquivo gzip inválido ou corrompido' : 'Validação de integridade falhou'
        : 'Não foi possível confirmar a integridade do conteúdo';
    const eventType = integrityStatus === 'valid' ? 'backup_validated' : invalidGzip ? 'invalid_gzip' : integrityStatus === 'invalid' ? 'backup_invalid' : 'backup_validated';
    return this.persistValidationResult(record, integrityStatus, checksumSha256, reason, details, eventType);
  }

  // ─── listBackupRecords ────────────────────────────────────────────────────

  async listBackupRecords(query: ListBackupsQueryDto): Promise<{
    items: BackupRecordView[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 100);

    const qb = this.recordRepo
      .createQueryBuilder('r')
      .orderBy('r.last_modified_at', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (query.status) qb.andWhere('r.status = :status', { status: query.status });
    if (query.integrityStatus) qb.andWhere('r.integrity_status = :is', { is: query.integrityStatus });
    if (query.search) qb.andWhere('r.file_name ILIKE :s', { s: `%${query.search}%` });

    const [records, total] = await qb.getManyAndCount();
    const latestValidId = await this.getLatestValidBackupId();
    const items = records.map((record) => this.toView(record, latestValidId));
    return { items, total, page, limit };
  }

  // ─── getBackupRecord ──────────────────────────────────────────────────────

  async getBackupRecord(id: string): Promise<BackupRecord> {
    const record = await this.recordRepo.findOne({
      where: { id },
      relations: ['events'],
      order: { events: { createdAt: 'DESC' } },
    });
    if (!record) throw new Error(`Backup record ${id} não encontrado`);
    return record;
  }

  async getBackupRecordView(id: string): Promise<BackupRecordView> {
    const record = await this.getBackupRecord(id);
    return this.toView(record, await this.getLatestValidBackupId(), record.events);
  }

  async previewCleanup(policy: CleanupPolicyDto): Promise<CleanupPreview> {
    const records = await this.recordRepo.find({ order: { lastModifiedAt: 'DESC' } });
    const latestValidId = await this.getLatestValidBackupId(records);
    const cutoff = Date.now() - policy.olderThanDays * 24 * 3600_000;
    const validToKeep = records
      .filter((record) => this.isValidBackup(record))
      .slice(0, policy.keepLast)
      .map((record) => record.id);
    const keepIds = new Set(validToKeep);
    if (latestValidId) keepIds.add(latestValidId);

    const candidatos: BackupRecordView[] = [];
    const bloqueados: CleanupPreview['bloqueados'] = [];
    const protegidos: CleanupPreview['protegidos'] = [];

    for (const record of records) {
      if (!record.existsPhysically || record.status === 'deleted' || record.status === 'missing') continue;
      const reason = this.getCannotDeleteReason(record, latestValidId);
      if (record.isProtected) {
        protegidos.push({ id: record.id, fileName: record.fileName, reason: reason ?? 'Backup protegido' });
        continue;
      }
      if (reason || keepIds.has(record.id)) {
        bloqueados.push({ id: record.id, fileName: record.fileName, reason: reason ?? `Preservado pela política keepLast=${policy.keepLast}` });
        continue;
      }
      if (!record.lastModifiedAt || record.lastModifiedAt.getTime() >= cutoff) continue;
      const statusAllowed = record.status === 'ok'
        || (policy.includeWarning && record.status === 'warning')
        || (policy.includeCritical && ['critical', 'invalid'].includes(record.status));
      if (!statusAllowed) continue;
      if (candidatos.length >= (policy.maxDeletes ?? 20)) {
        bloqueados.push({ id: record.id, fileName: record.fileName, reason: `Limite máximo de ${policy.maxDeletes ?? 20} exclusões` });
        continue;
      }
      candidatos.push(this.toView(record, latestValidId));
    }

    return {
      candidatos,
      quantidade: candidatos.length,
      espacoLiberavelBytes: candidatos.reduce((sum, record) => sum + Number(record.fileSizeBytes ?? 0), 0),
      bloqueados,
      protegidos,
      backupMaisRecentePreservado: latestValidId ? !candidatos.some((record) => record.id === latestValidId) : true,
    };
  }

  async deleteBackup(id: string): Promise<{ id: string; fileName: string; fileSizeBytes: number; checksumSha256: string | null }> {
    const record = await this.getBackupRecord(id);
    const latestValidId = await this.getLatestValidBackupId();
    const reason = this.getCannotDeleteReason(record, latestValidId);
    if (reason) throw new ConflictException(reason);

    const safePath = this.resolveSafeExistingFile(record.fileName);
    const size = Number(record.fileSizeBytes ?? 0);
    fs.unlinkSync(safePath);
    await this.recordRepo.save({
      ...record,
      filePath: null,
      existsPhysically: false,
      status: 'deleted',
      statusReason: 'Excluído por ação autorizada do Super Admin',
      deletedAt: new Date(),
    });
    await this.recordValidationEvent({
      backupRecordId: record.id,
      eventType: 'backup_deleted',
      status: 'deleted',
      message: `Backup excluído: ${record.fileName}`,
      details: { fileName: record.fileName, fileSizeBytes: size, checksumSha256: record.checksumSha256 },
    });
    return { id: record.id, fileName: record.fileName, fileSizeBytes: size, checksumSha256: record.checksumSha256 };
  }

  async executeCleanup(policy: CleanupPolicyDto): Promise<{
    deleted: Array<{ id: string; fileName: string; fileSizeBytes: number }>;
    failed: Array<{ id: string; fileName: string; reason: string }>;
    skipped: Array<{ id: string; fileName: string; reason: string }>;
    espacoLiberadoBytes: number;
  }> {
    const preview = await this.previewCleanup(policy);
    const deleted: Array<{ id: string; fileName: string; fileSizeBytes: number }> = [];
    const failed: Array<{ id: string; fileName: string; reason: string }> = [];
    for (const candidate of preview.candidatos) {
      try {
        const result = await this.deleteBackup(candidate.id);
        deleted.push({ id: result.id, fileName: result.fileName, fileSizeBytes: result.fileSizeBytes });
      } catch (error) {
        failed.push({ id: candidate.id, fileName: candidate.fileName, reason: (error as Error).message });
      }
    }
    return {
      deleted,
      failed,
      skipped: preview.bloqueados,
      espacoLiberadoBytes: deleted.reduce((sum, item) => sum + item.fileSizeBytes, 0),
    };
  }

  // ─── listValidationEvents ─────────────────────────────────────────────────

  async listValidationEvents(query: ListBackupEventsQueryDto): Promise<{
    items: BackupValidationEvent[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 100);

    const qb = this.eventRepo
      .createQueryBuilder('e')
      .orderBy('e.created_at', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (query.backupRecordId) qb.andWhere('e.backup_record_id = :id', { id: query.backupRecordId });
    if (query.eventType) qb.andWhere('e.event_type = :et', { et: query.eventType });

    const [items, total] = await qb.getManyAndCount();
    return { items, total, page, limit };
  }

  // ─── recordValidationEvent ────────────────────────────────────────────────

  async recordValidationEvent(input: {
    backupRecordId?: string | null;
    eventType: string;
    status: string;
    message?: string;
    details?: Record<string, unknown>;
  }): Promise<BackupValidationEvent> {
    const event = this.eventRepo.create({
      backupRecordId: input.backupRecordId ?? null,
      eventType: input.eventType,
      status: input.status,
      message: input.message?.substring(0, 5000) ?? null,
      details: input.details ? (sanitizeAuditData(input.details) as Record<string, unknown>) : null,
    });
    return this.eventRepo.save(event);
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────

  private buildScanResult(
    scanned: number,
    created: number,
    updated: number,
    missing: number,
    skipped: number,
    status: BackupStatus,
    reason: string,
    currentStatus: BackupCurrentStatus | null,
    missingRecords: BackupScanResult['missingRecords'],
  ): BackupScanResult {
    return {
      scanned,
      created,
      updated,
      missing,
      skipped,
      status,
      reason,
      currentHealthStatus: currentStatus?.status ?? status,
      missingRecords,
      latestBackupFileName: currentStatus?.lastBackup?.fileName ?? null,
      latestBackupStatus: currentStatus?.lastBackup
        ? this.resolveLatestBackupStatus(currentStatus)
        : null,
      restoreTestStatus: currentStatus?.lastBackup?.restoreTestStatus ?? null,
    };
  }

  private resolveLatestBackupStatus(currentStatus: BackupCurrentStatus): BackupStatus {
    const latest = currentStatus.lastBackup;
    if (!latest) return currentStatus.status;
    if (latest.integrityStatus === 'invalid' || latest.integrityStatus === 'empty' || latest.integrityStatus === 'unreadable') {
      return 'invalid';
    }
    if (latest.isEmpty || !latest.isReadable) return 'critical';
    if (!latest.isRecent) return 'critical';
    if (latest.restoreTestStatus === 'failed') return 'critical';
    if (this.isRestoreTestConfigurationMissing()) return 'warning';
    return 'ok';
  }

  private isRestoreTestConfigurationMissing(): boolean {
    return this.restoreTestService.isEnabled() && !this.restoreTestService.isConfigured();
  }

  private resolveHealthRiskReason(currentStatus: BackupCurrentStatus): string {
    if (currentStatus.status === 'unavailable') return 'backup_directory_unavailable';
    const latest = currentStatus.lastBackup;
    if (!latest) return 'no_backup_available';
    if (latest.isEmpty) return 'latest_backup_empty';
    if (!latest.isReadable) return 'latest_backup_unreadable';
    if (latest.integrityStatus === 'invalid' || latest.integrityStatus === 'empty' || latest.integrityStatus === 'unreadable') {
      return 'latest_backup_invalid';
    }
    if (!latest.isRecent) return 'no_recent_backup';
    if (latest.restoreTestStatus === 'failed') return 'restore_test_failed';
    return 'backup_health_critical';
  }

  private async persistValidationResult(
    record: BackupRecord,
    integrityStatus: IntegrityStatus,
    checksumSha256: string | null,
    statusReason: string | null,
    details: string[],
    eventType: string,
    persistChecksum = true,
  ): Promise<BackupValidationResult> {
    const validatedAt = new Date();
    const normalizedIntegrity: BackupValidationResult['integrityStatus'] =
      integrityStatus === 'valid' ? 'valid' : integrityStatus === 'not_checked' || integrityStatus === 'unknown' ? 'unknown' : 'invalid';
    const status: BackupStatus = normalizedIntegrity === 'invalid'
      ? 'invalid'
      : normalizedIntegrity === 'unknown'
        ? 'warning'
        : this.computeFileStatus(false, true, record.isRecent);
    const validationMessage = normalizedIntegrity === 'valid'
      ? 'Backup validado com sucesso.'
      : normalizedIntegrity === 'invalid'
        ? `Validação executada, mas o backup está inválido: ${statusReason ?? 'integridade inválida'}`
        : `Validação executada, mas o resultado é inconclusivo: ${statusReason ?? 'integridade não confirmada'}`;

    await this.recordRepo.save({
      ...record,
      integrityStatus,
      checksumSha256: persistChecksum ? checksumSha256 : record.checksumSha256,
      isReadable: integrityStatus !== 'unreadable',
      isEmpty: integrityStatus === 'empty',
      lastValidationAt: validatedAt,
      status,
      statusReason,
    });
    await this.recordValidationEvent({
      backupRecordId: record.id,
      eventType,
      status: normalizedIntegrity === 'valid' ? 'ok' : normalizedIntegrity,
      message: validationMessage,
      details: {
        fileName: record.fileName,
        integrityStatus: normalizedIntegrity,
        technicalIntegrityStatus: integrityStatus,
        checksumSha256,
        statusReason,
        detailsLog: details,
        validatedAt: validatedAt.toISOString(),
      },
    });

    return {
      id: record.id,
      fileName: record.fileName,
      status,
      integrityStatus: normalizedIntegrity,
      statusReason,
      validationMessage,
      checksumSha256,
      validatedAt: validatedAt.toISOString(),
      details,
    };
  }

  private resolveSafeExistingFile(fileName: string): string {
    if (!this.backupDir) throw new BadRequestException('BACKUP_DIR não configurado');
    const safeName = path.basename(fileName);
    if (safeName !== fileName || fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) {
      throw new BadRequestException('Nome de arquivo inválido: path traversal bloqueado');
    }
    if (!this.isAllowedExtension(safeName)) throw new BadRequestException('Extensão de backup não permitida');

    const canonicalDir = fs.realpathSync(this.backupDir);
    const candidate = path.join(canonicalDir, safeName);
    const stat = fs.lstatSync(candidate);
    if (stat.isSymbolicLink()) throw new BadRequestException('Links simbólicos não são permitidos');
    if (!stat.isFile()) throw new BadRequestException('Caminho não representa um arquivo regular');
    const canonicalFile = fs.realpathSync(candidate);
    const prefix = canonicalDir.endsWith(path.sep) ? canonicalDir : `${canonicalDir}${path.sep}`;
    if (!canonicalFile.startsWith(prefix)) throw new BadRequestException('Arquivo fora do diretório oficial');
    return canonicalFile;
  }

  private inferOrigin(fileName: string): BackupOrigin {
    if (/^(pub_system_(daily_|weekly_|auto_)|pubsystem_backup_)/i.test(fileName)) return 'automatic';
    if (/^(pub_system_(manual_|deploy_)|backup_)/i.test(fileName)) return 'manual';
    return 'imported';
  }

  private isValidBackup(record: BackupRecord): boolean {
    return record.existsPhysically
      && record.status !== 'deleted'
      && record.status !== 'missing'
      && record.status !== 'invalid'
      && record.integrityStatus !== 'invalid'
      && record.integrityStatus !== 'empty'
      && record.integrityStatus !== 'unreadable';
  }

  private async getLatestValidBackupId(records?: BackupRecord[]): Promise<string | null> {
    const source = records ?? await this.recordRepo.find({ order: { lastModifiedAt: 'DESC' } });
    const latest = source
      .filter((record) => this.isValidBackup(record))
      .sort((a, b) => (b.lastModifiedAt?.getTime() ?? 0) - (a.lastModifiedAt?.getTime() ?? 0))[0];
    return latest?.id ?? null;
  }

  private getCannotDeleteReason(record: BackupRecord, latestValidId: string | null): string | null {
    if (record.status === 'deleted' || !record.existsPhysically) return 'Arquivo não existe fisicamente';
    if (record.isProtected) return record.protectedReason || 'Backup protegido';
    if (record.restoreTestStatus === 'running') return 'Restore test em andamento';
    if (record.id === latestValidId) return 'O backup válido mais recente deve ser preservado';
    return null;
  }

  private toView(record: BackupRecord, latestValidId: string | null, events?: BackupValidationEvent[]): BackupRecordView {
    const cannotDeleteReason = this.getCannotDeleteReason(record, latestValidId);
    return {
      id: record.id,
      fileName: record.fileName,
      relativePath: record.relativePath || record.fileName,
      fileSizeBytes: record.fileSizeBytes,
      extension: record.extension,
      backupType: record.backupType,
      origin: record.origin || this.inferOrigin(record.fileName),
      status: record.status,
      statusReason: record.statusReason,
      detectedAt: record.detectedAt,
      lastModifiedAt: record.lastModifiedAt,
      ageHours: record.ageHours === null ? null : Number(record.ageHours),
      checksumSha256: record.checksumSha256,
      existsPhysically: record.existsPhysically,
      isProtected: record.isProtected,
      protectedReason: record.protectedReason,
      integrityStatus: record.integrityStatus,
      restoreTestStatus: record.restoreTestStatus,
      lastRestoreTestAt: record.lastRestoreTestAt,
      lastValidationAt: record.lastValidationAt,
      deletedAt: record.deletedAt,
      canDelete: !cannotDeleteReason,
      cannotDeleteReason,
      ...(events ? { events } : {}),
    };
  }

  private async assertPgDumpAvailable(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      execFile('pg_dump', ['--version'], (error, stdout) => {
        if (error) {
          reject(
            new BadRequestException({
              message:
                'pg_dump não encontrado no container backend. Instale postgresql-client na imagem Docker e faça novo deploy.',
              code: 'PG_DUMP_NOT_FOUND',
              details: error.message,
            }),
          );
          return;
        }
        this.logger.log(`pg_dump disponível: ${stdout?.trim()}`);
        resolve();
      });
    });
  }

  private safeUnlink(filePath: string): void {
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        this.logger.warn(`Backup parcial removido: ${filePath}`);
      }
    } catch (error) {
      this.logger.warn(`Falha ao remover backup parcial: ${filePath}`, error);
    }
  }

  isAllowedExtension(fileName: string): boolean {
    return fileName.endsWith('.sql') || fileName.endsWith('.sql.gz') || fileName.endsWith('.dump');
  }

  getExtension(fileName: string): string {
    if (fileName.endsWith('.sql.gz')) return '.sql.gz';
    const ext = path.extname(fileName);
    return ext;
  }

  canReadFile(filePath: string): boolean {
    try {
      const fd = fs.openSync(filePath, 'r');
      fs.closeSync(fd);
      return true;
    } catch {
      return false;
    }
  }

  computeFileStatus(isEmpty: boolean, isReadable: boolean, isRecent: boolean): BackupStatus {
    if (!isReadable) return 'critical';
    if (isEmpty) return 'critical';
    if (!isRecent) return 'warning';
    return 'ok';
  }

  private async computeSha256(filePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const hash = crypto.createHash('sha256');
      const stream = fs.createReadStream(filePath);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('end', () => resolve(hash.digest('hex')));
      stream.on('error', reject);
    });
  }

  private async validateGzipFile(filePath: string, details: string[]): Promise<IntegrityStatus> {
    return new Promise((resolve) => {
      const buf = Buffer.alloc(10);
      let fd: number;
      try {
        fd = fs.openSync(filePath, 'r');
        fs.readSync(fd, buf, 0, 10, 0);
        fs.closeSync(fd);
      } catch {
        details.push('Não foi possível ler cabeçalho gzip');
        resolve('unreadable');
        return;
      }

      // Gzip magic bytes: 0x1f 0x8b
      if (buf[0] !== 0x1f || buf[1] !== 0x8b) {
        details.push('Cabeçalho gzip inválido (magic bytes incorretos)');
        resolve('invalid');
        return;
      }

      details.push('Cabeçalho gzip válido (magic bytes OK)');

      // CORREÇÃO: Ler o arquivo INTEIRO (não truncar em 64 KB).
      // Arquivos .gz precisam ser descomprimidos até o final para validar o
      // footer CRC32/ISIZE. Leitura parcial gera falso "corrompido" em backups
      // maiores que 64 KB. Coletamos apenas uma amostra pequena do SQL para
      // detectar marcadores, mas sem interromper o stream.
      const SAMPLE_LIMIT = 4096;
      const stream = fs.createReadStream(filePath);
      const gunzip = zlib.createGunzip({ finishFlush: zlib.constants.Z_FINISH });
      let sample = '';
      let resolved = false;

      gunzip.on('data', (chunk: Buffer) => {
        if (sample.length < SAMPLE_LIMIT) {
          sample += chunk.toString('utf8', 0, Math.min(chunk.length, SAMPLE_LIMIT - sample.length));
        }
        // Não interromper o stream: gunzip precisa consumir o arquivo inteiro
        // até 'end' para confirmar a integridade do footer gzip.
      });
      gunzip.on('end', () => {
        if (!resolved) {
          resolved = true;
          // Gzip íntegro: chegou ao 'end' sem erro de descompressão.
          const hasMarker = SQL_MARKERS.some((m) => sample.includes(m));
          if (hasMarker) {
            details.push('Gzip íntegro e conteúdo SQL detectado');
            resolve('valid');
          } else {
            // Gzip passou na descompressão completa (não é corrompido), mas a
            // amostra inicial não contém marcador SQL. Não marcamos como
            // 'invalid' (o footer CRC validou), apenas inconclusivo.
            details.push('Gzip íntegro (descompressão completa OK), sem marcador SQL na amostra inicial');
            resolve('not_checked');
          }
        }
      });
      gunzip.on('error', (err: Error) => {
        if (!resolved) {
          resolved = true;
          details.push(`Erro ao descomprimir arquivo gzip: ${err.message}`);
          resolve('invalid');
        }
      });
      stream.on('error', () => {
        if (!resolved) {
          resolved = true;
          details.push('Erro ao ler arquivo para validação gzip');
          resolve('unreadable');
        }
      });
      stream.pipe(gunzip);
    });
  }

  // ─── validateTempBackupFile ─────────────────────────────────────────────
  // Validação completa para arquivo temporário antes de torná-lo oficial

  private async validateTempBackupFile(tempPath: string): Promise<{
    valid: boolean;
    reason?: string;
    details: string[];
  }> {
    const details: string[] = [];

    // 1. Verificar magic bytes gzip
    const buf = Buffer.alloc(10);
    try {
      const fd = fs.openSync(tempPath, 'r');
      fs.readSync(fd, buf, 0, 10, 0);
      fs.closeSync(fd);
    } catch (e) {
      return { valid: false, reason: 'Não foi possível ler cabeçalho do arquivo', details: ['Falha na leitura do arquivo temporário'] };
    }

    // Gzip magic bytes: 0x1f 0x8b
    if (buf[0] !== 0x1f || buf[1] !== 0x8b) {
      details.push(`Magic bytes inválidos: ${buf[0].toString(16)} ${buf[1].toString(16)} (esperado: 1f 8b)`);
      return {
        valid: false,
        reason: 'Arquivo tem extensão .gz, mas o conteúdo não está compactado em gzip. Recrie o backup pelo fluxo corrigido.',
        details,
      };
    }
    details.push('Magic bytes gzip válidos (1f 8b)');

    // 2. Testar descompressão completa (gunzip -t equivalente)
    try {
      await this.testGunzipComplete(tempPath);
      details.push('Teste de descompressão gzip passou');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Erro desconhecido';
      details.push(`Falha no teste de descompressão: ${msg}`);
      return {
        valid: false,
        reason: `Arquivo gzip inválido ou corrompido: ${msg}`,
        details,
      };
    }

    return { valid: true, details };
  }

  private async testGunzipComplete(filePath: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const stream = fs.createReadStream(filePath);
      const gunzip = zlib.createGunzip({ finishFlush: zlib.constants.Z_FINISH });

      gunzip.on('error', (err) => reject(new Error(`Corrompido: ${err.message}`)));
      gunzip.on('end', () => resolve());
      stream.on('error', (err) => reject(new Error(`Erro de leitura: ${err.message}`)));

      // Consumir todo o stream sem salvar
      gunzip.on('data', () => {});
      stream.pipe(gunzip);
    });
  }

  private async validateSqlFile(filePath: string, details: string[]): Promise<IntegrityStatus> {
    return new Promise((resolve) => {
      let sample = '';
      const stream = fs.createReadStream(filePath, { start: 0, end: 4095 });
      stream.on('data', (chunk: Buffer) => { sample += chunk.toString('utf8'); });
      stream.on('end', () => {
        const hasMarker = SQL_MARKERS.some((m) => sample.includes(m));
        if (hasMarker) {
          details.push('Conteúdo SQL detectado (marcadores encontrados)');
          resolve('valid');
        } else {
          details.push('Nenhum marcador SQL encontrado no início do arquivo');
          resolve('not_checked');
        }
      });
      stream.on('error', () => {
        details.push('Erro ao ler arquivo .sql');
        resolve('unreadable');
      });
    });
  }

  private async upsertRecord(data: {
    fileName: string;
    filePath: string;
    fileSizeBytes: number;
    extension: string;
    lastModifiedAt: Date;
    ageHours: number;
    isEmpty: boolean;
    isRecent: boolean;
    isReadable: boolean;
    status: BackupStatus;
    checksumSha256?: string | null;
    statusReason?: string | null;
  }): Promise<BackupRecord> {
    const existing = await this.recordRepo.findOne({ where: { fileName: data.fileName } });

    const record = existing ?? this.recordRepo.create({
      fileName: data.fileName,
      integrityStatus: 'unknown',
      restoreTestStatus: 'not_tested',
      detectedAt: new Date(),
    });

    record.filePath = data.filePath;
    record.relativePath = data.fileName;
    record.fileSizeBytes = data.fileSizeBytes;
    record.extension = data.extension;
    record.lastModifiedAt = data.lastModifiedAt;
    record.ageHours = Number(data.ageHours.toFixed(2));
    record.isEmpty = data.isEmpty;
    record.isRecent = data.isRecent;
    record.isReadable = data.isReadable;
    record.existsPhysically = true;
    record.deletedAt = null;
    record.origin = this.inferOrigin(data.fileName);
    const preserveValidationFailure = Boolean(
      existing
      && data.statusReason === undefined
      && (existing.status === 'invalid' || existing.integrityStatus === 'invalid' || existing.statusReason?.includes('Checksum')),
    );
    record.status = preserveValidationFailure ? existing!.status : data.status;
    if (data.statusReason !== undefined) record.statusReason = data.statusReason;
    if (data.checksumSha256) record.checksumSha256 = data.checksumSha256;

    return this.recordRepo.save(record);
  }
}
