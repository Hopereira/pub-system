import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import * as zlib from 'zlib';
import { execFile } from 'child_process';
import { BackupRecord, BackupStatus, IntegrityStatus } from './entities/backup-record.entity';
import { BackupValidationEvent } from './entities/backup-validation-event.entity';
import { ListBackupsQueryDto, ListBackupEventsQueryDto } from './dto/list-backups-query.dto';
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

@Injectable()
export class BackupMonitorService {
  private readonly logger = new Logger(BackupMonitorService.name);
  readonly backupDir: string;
  readonly maxAgeHours: number;

  constructor(
    @InjectRepository(BackupRecord)
    private readonly recordRepo: Repository<BackupRecord>,
    @InjectRepository(BackupValidationEvent)
    private readonly eventRepo: Repository<BackupValidationEvent>,
    private readonly dataSource: DataSource,
  ) {
    this.backupDir = process.env.BACKUP_DIR || '';
    this.maxAgeHours = parseInt(process.env.BACKUP_MAX_AGE_HOURS || '24', 10);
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
        message: `Diretório de backup não existe: ${this.backupDir}`,
      });
      return {
        status: 'unavailable',
        checkedAt,
        backupDir: this.backupDir,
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
        backupDir: this.backupDir,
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
        backupDir: this.backupDir,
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
    } else if (!latestRecord.isRecent) {
      status = 'warning';
      warnings.push(`Backup mais recente tem ${latestRecord.ageHours?.toFixed(1)}h (máximo: ${this.maxAgeHours}h)`);
    } else if (latestRecord.restoreTestStatus === 'not_configured') {
      warnings.push('Restore test não está configurado');
    }

    return {
      status,
      checkedAt,
      backupDir: this.backupDir,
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

  async scanBackupDirectory(): Promise<{
    scanned: number;
    created: number;
    updated: number;
    skipped: number;
    status: BackupStatus;
  }> {
    let scanned = 0;
    let created = 0;
    let updated = 0;
    let skipped = 0;

    if (!fs.existsSync(this.backupDir)) {
      await this.recordValidationEvent({
        eventType: 'scan_error',
        status: 'unavailable',
        message: `Scan falhou: diretório não existe (${this.backupDir})`,
      });
      return { scanned: 0, created: 0, updated: 0, skipped: 0, status: 'unavailable' };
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
      return { scanned: 0, created: 0, updated: 0, skipped: 0, status: 'critical' };
    }

    for (const fileName of files) {
      scanned++;
      const filePath = path.join(this.backupDir, fileName);

      let stat: fs.Stats;
      try {
        stat = fs.statSync(filePath);
      } catch {
        skipped++;
        continue;
      }

      const existing = await this.recordRepo.findOne({ where: { fileName } });
      const ageHours = (Date.now() - stat.mtime.getTime()) / 3600_000;
      const isEmpty = stat.size === 0;
      const isRecent = ageHours <= this.maxAgeHours;
      const isReadable = this.canReadFile(filePath);
      const ext = this.getExtension(fileName);
      const fileStatus = this.computeFileStatus(isEmpty, isReadable, isRecent);

      await this.upsertRecord({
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
      });

      if (existing) {
        updated++;
        if (isEmpty) {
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
        const saved = await this.recordRepo.findOne({ where: { fileName } });
        await this.recordValidationEvent({
          backupRecordId: saved?.id ?? null,
          eventType: 'backup_detected',
          status: fileStatus === 'ok' ? 'ok' : fileStatus,
          message: `Novo backup detectado: ${fileName}`,
          details: { fileName, ageHours: Number(ageHours.toFixed(2)), fileSizeBytes: stat.size },
        });
      }
    }

    await this.recordValidationEvent({
      eventType: 'scan_completed',
      status: files.length === 0 ? 'critical' : 'ok',
      message: `Scan concluído: ${scanned} arquivo(s) processado(s)`,
      details: { scanned, created, updated, skipped },
    });

    const currentStatus = await this.getCurrentStatus();
    return { scanned, created, updated, skipped, status: currentStatus.status };
  }

  // ─── createBackup ─────────────────────────────────────────────────────────

  async createBackup(): Promise<{ fileName: string; fileSizeBytes: number; durationMs: number }> {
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
        message: `BACKUP_DIR sem permissão de escrita: ${this.backupDir}`,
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
        const output = fs.createWriteStream(filePath);

        pgDump.stdout!.pipe(gzip).pipe(output);

        output.on('finish', resolve);
        output.on('error', (e) => reject(new Error(`Erro ao escrever backup: ${e.message}`)));
        pgDump.stderr!.on('data', (d: Buffer) => {
          const msg = d.toString().trim();
          if (msg) this.logger.warn(`pg_dump stderr: ${msg}`);
        });
      });
    } catch (err) {
      this.safeUnlink(filePath);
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
      fileSizeBytes = fs.statSync(filePath).size;
    } catch { /* ignore */ }

    if (fileSizeBytes === 0) {
      this.safeUnlink(filePath);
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

    const durationMs = Date.now() - startMs;

    await this.recordValidationEvent({
      eventType: 'backup_created',
      status: 'ok',
      message: `Backup criado manualmente: ${fileName} (${(fileSizeBytes / 1024).toFixed(1)} KB em ${durationMs}ms)`,
      details: { fileName, fileSizeBytes, durationMs },
    });

    await this.scanBackupDirectory();

    this.logger.log(`Backup criado: ${fileName} (${fileSizeBytes} bytes, ${durationMs}ms)`);
    return { fileName, fileSizeBytes, durationMs };
  }

  // ─── validateBackupFile ───────────────────────────────────────────────────

  async validateBackupFile(fileName: string): Promise<{
    integrityStatus: IntegrityStatus;
    checksumSha256: string | null;
    isEmpty: boolean;
    isReadable: boolean;
    details: string[];
  }> {
    const details: string[] = [];

    // Security: block path traversal
    const safeName = path.basename(fileName);
    if (safeName !== fileName || fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) {
      throw new Error('Nome de arquivo inválido: path traversal bloqueado');
    }

    if (!this.isAllowedExtension(safeName)) {
      throw new Error(`Extensão não permitida. Permitidos: ${ALLOWED_EXTENSIONS.join(', ')}`);
    }

    if (!fs.existsSync(this.backupDir)) {
      return { integrityStatus: 'unreadable', checksumSha256: null, isEmpty: false, isReadable: false, details: ['Diretório de backup não existe'] };
    }

    const filePath = path.join(this.backupDir, safeName);

    if (!fs.existsSync(filePath)) {
      return { integrityStatus: 'unreadable', checksumSha256: null, isEmpty: false, isReadable: false, details: ['Arquivo não encontrado'] };
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
    } catch {
      return { integrityStatus: 'unreadable', checksumSha256: null, isEmpty: false, isReadable: false, details: ['Não foi possível obter metadados do arquivo'] };
    }

    if (stat.size === 0) {
      details.push('Arquivo está vazio (0 bytes)');
      const record = await this.recordRepo.findOne({ where: { fileName: safeName } });
      if (record) {
        await this.recordRepo.save({ ...record, integrityStatus: 'empty' as IntegrityStatus, isEmpty: true });
        await this.recordValidationEvent({
          backupRecordId: record.id,
          eventType: 'backup_empty',
          status: 'critical',
          message: `Validação: arquivo vazio — ${safeName}`,
          details: { fileName: safeName, fileSizeBytes: stat.size },
        });
      }
      return { integrityStatus: 'empty', checksumSha256: null, isEmpty: true, isReadable: true, details };
    }

    // Readability check
    try {
      const fd = fs.openSync(filePath, 'r');
      fs.closeSync(fd);
      details.push('Arquivo é legível');
    } catch {
      details.push('Arquivo não é legível (permissão negada)');
      return { integrityStatus: 'unreadable', checksumSha256: null, isEmpty: false, isReadable: false, details };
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

    // Persist result
    const record = await this.recordRepo.findOne({ where: { fileName: safeName } });
    if (record) {
      await this.recordRepo.save({
        ...record,
        integrityStatus,
        checksumSha256,
        isReadable: true,
        isEmpty: false,
      });
      await this.recordValidationEvent({
        backupRecordId: record.id,
        eventType: 'backup_integrity_checked',
        status: integrityStatus === 'valid' ? 'ok' : integrityStatus === 'not_checked' ? 'unknown' : 'warning',
        message: `Validação de integridade: ${integrityStatus} — ${safeName}`,
        details: { fileName: safeName, integrityStatus, checksumSha256, detailsLog: details },
      });
    }

    return { integrityStatus, checksumSha256, isEmpty: false, isReadable: true, details };
  }

  // ─── listBackupRecords ────────────────────────────────────────────────────

  async listBackupRecords(query: ListBackupsQueryDto): Promise<{
    items: BackupRecord[];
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

    const [items, total] = await qb.getManyAndCount();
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

      // Read first 512 bytes decompressed to check SQL markers
      const stream = fs.createReadStream(filePath, { start: 0, end: 65535 });
      const gunzip = zlib.createGunzip();
      let sample = '';
      let resolved = false;

      gunzip.on('data', (chunk: Buffer) => {
        if (sample.length < 2048) sample += chunk.toString('utf8', 0, Math.min(chunk.length, 2048));
      });
      gunzip.on('end', () => {
        if (!resolved) {
          resolved = true;
          const hasMarker = SQL_MARKERS.some((m) => sample.includes(m));
          if (hasMarker) {
            details.push('Conteúdo SQL detectado no arquivo comprimido');
            resolve('valid');
          } else {
            details.push('Não foi possível confirmar conteúdo SQL no arquivo comprimido');
            resolve('not_checked');
          }
        }
      });
      gunzip.on('error', () => {
        if (!resolved) {
          resolved = true;
          details.push('Erro ao descomprimir amostra do arquivo gzip');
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
  }): Promise<BackupRecord> {
    const existing = await this.recordRepo.findOne({ where: { fileName: data.fileName } });

    const record = existing ?? this.recordRepo.create({
      fileName: data.fileName,
      integrityStatus: 'unknown',
      restoreTestStatus: 'not_configured',
      detectedAt: new Date(),
    });

    record.filePath = data.filePath;
    record.fileSizeBytes = data.fileSizeBytes;
    record.extension = data.extension;
    record.lastModifiedAt = data.lastModifiedAt;
    record.ageHours = Number(data.ageHours.toFixed(2));
    record.isEmpty = data.isEmpty;
    record.isRecent = data.isRecent;
    record.isReadable = data.isReadable;
    record.status = data.status;

    return this.recordRepo.save(record);
  }
}
