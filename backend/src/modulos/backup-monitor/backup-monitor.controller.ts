import {
  Controller, Get, Post, Param, Query, UseGuards, Optional,
  ForbiddenException, BadRequestException, NotFoundException, HttpException,
} from '@nestjs/common';
import { BackupMonitorService } from './backup-monitor.service';
import { BackupRestoreTestService } from './backup-restore-test.service';
import { ListBackupsQueryDto, ListBackupEventsQueryDto } from './dto/list-backups-query.dto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { SkipTenantGuard } from '../../common/tenant/guards/tenant.guard';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { IncidentsService } from '../incidents/incidents.service';
import * as path from 'path';

@Controller()
@UseGuards(JwtAuthGuard)
@SkipTenantGuard()
export class BackupMonitorController {
  constructor(
    private readonly backupService: BackupMonitorService,
    private readonly restoreTestService: BackupRestoreTestService,
    private readonly auditService: AuditService,
    @Optional() private readonly incidentsService?: IncidentsService,
  ) {}

  private checkSuperAdmin(user: any): void {
    if (user?.cargo !== 'SUPER_ADMIN') throw new ForbiddenException('Acesso restrito ao Super Admin');
  }

  // GET /super-admin/backups/status
  @Get('super-admin/backups/status')
  async getStatus(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);
    return this.backupService.getCurrentStatus();
  }

  // GET /super-admin/backups/records
  @Get('super-admin/backups/records')
  async listRecords(@CurrentUser() user: any, @Query() query: ListBackupsQueryDto) {
    this.checkSuperAdmin(user);
    return this.backupService.listBackupRecords(query);
  }

  // GET /super-admin/backups/records/:id
  @Get('super-admin/backups/records/:id')
  async getRecord(@CurrentUser() user: any, @Param('id') id: string) {
    this.checkSuperAdmin(user);
    try {
      return await this.backupService.getBackupRecord(id);
    } catch {
      throw new NotFoundException('Registro de backup não encontrado');
    }
  }

  // POST /super-admin/backups/create
  @Post('super-admin/backups/create')
  async createBackup(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);

    this.auditService.log({
      action: AuditAction.BACKUP_CREATED,
      entityName: 'BackupMonitor',
      entityId: 'global',
      actorId: user?.sub ?? user?.id,
      funcionarioEmail: user?.email,
      description: `Backup manual solicitado por ${user?.email}`,
    }).catch(() => {});

    try {
      return await this.backupService.createBackup();
    } catch (e) {
      if (e instanceof HttpException) throw e;
      throw new BadRequestException(`Backup falhou: ${(e as Error).message}`);
    }
  }

  // POST /super-admin/backups/scan
  @Post('super-admin/backups/scan')
  async scan(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);

    this.auditService.log({
      action: AuditAction.BACKUP_SCAN_REQUESTED,
      entityName: 'BackupMonitor',
      entityId: 'global',
      actorId: user?.sub ?? user?.id,
      funcionarioEmail: user?.email,
      description: `Scan de backup solicitado por ${user?.email}`,
    }).catch(() => {});

    try {
      return await this.backupService.scanBackupDirectory();
    } catch (e) {
      throw new BadRequestException(`Scan falhou: ${(e as Error).message}`);
    }
  }

  // POST /super-admin/backups/records/:id/validate
  @Post('super-admin/backups/records/:id/validate')
  async validateRecord(@CurrentUser() user: any, @Param('id') id: string) {
    this.checkSuperAdmin(user);

    let record;
    try {
      record = await this.backupService.getBackupRecord(id);
    } catch {
      throw new NotFoundException('Registro de backup não encontrado');
    }

    // Security: ensure fileName has no path traversal before passing to service
    const safeName = path.basename(record.fileName);
    if (safeName !== record.fileName) {
      throw new BadRequestException('Nome de arquivo inválido no registro');
    }

    const result = await this.backupService.validateBackupFile(safeName);

    this.auditService.log({
      action: AuditAction.BACKUP_FILE_VALIDATED,
      entityName: 'BackupRecord',
      entityId: id,
      actorId: user?.sub ?? user?.id,
      funcionarioEmail: user?.email,
      description: `Arquivo validado: ${safeName} → ${result.integrityStatus}`,
    }).catch(() => {});

    return result;
  }

  // GET /super-admin/backups/events
  @Get('super-admin/backups/events')
  async listEvents(@CurrentUser() user: any, @Query() query: ListBackupEventsQueryDto) {
    this.checkSuperAdmin(user);
    return this.backupService.listValidationEvents(query);
  }

  // GET /super-admin/backups/restore-test/status
  @Get('super-admin/backups/restore-test/status')
  async getRestoreTestStatus(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);
    return this.restoreTestService.getLastResult();
  }

  // POST /super-admin/backups/restore-test/run
  @Post('super-admin/backups/restore-test/run')
  async runRestoreTest(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);

    this.auditService.log({
      action: AuditAction.BACKUP_RESTORE_TEST_STARTED,
      entityName: 'BackupRestoreTest',
      entityId: 'global',
      actorId: user?.sub ?? user?.id,
      funcionarioEmail: user?.email,
      description: `Restore test manual solicitado por ${user?.email}`,
    }).catch(() => {});

    const result = await this.restoreTestService.runRestoreTest('manual');

    if (result.status === 'passed') {
      this.auditService.log({
        action: AuditAction.BACKUP_RESTORE_TEST_PASSED,
        entityName: 'BackupRestoreTest',
        entityId: 'global',
        actorId: user?.sub ?? user?.id,
        funcionarioEmail: user?.email,
        description: `Restore test passou em ${result.durationMs}ms`,
      }).catch(() => {});
    } else if (result.status === 'failed') {
      this.auditService.log({
        action: AuditAction.BACKUP_RESTORE_TEST_FAILED,
        entityName: 'BackupRestoreTest',
        entityId: 'global',
        actorId: user?.sub ?? user?.id,
        funcionarioEmail: user?.email,
        description: `Restore test falhou`,
      }).catch(() => {});

      this.incidentsService?.autoCreateOrUpdate({
        title: 'Restore test de backup falhou (manual)',
        service: 'backup',
        source: 'backup_restore_test',
        severity: 'critical',
        description: result.safeErrorMessage ?? 'Restore test manual falhou sem mensagem de erro',
        metadata: {
          backupFileName: result.backupFileName,
          durationMs: result.durationMs,
          safeErrorMessage: result.safeErrorMessage,
          triggeredBy: user?.email,
        },
      }).catch(() => {});
    }

    return result;
  }

  // GET /super-admin/backups/restore-test/events
  @Get('super-admin/backups/restore-test/events')
  async listRestoreTestEvents(@CurrentUser() user: any, @Query() query: ListBackupEventsQueryDto) {
    this.checkSuperAdmin(user);
    return this.backupService.listValidationEvents({
      ...query,
      eventType: query.eventType ?? 'restore_test_started',
    });
  }
}
