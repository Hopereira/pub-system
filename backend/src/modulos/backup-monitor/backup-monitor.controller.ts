import {
  Body, Controller, Delete, Get, Post, Param, Query, Req, UseGuards, Optional,
  ForbiddenException, BadRequestException, NotFoundException, HttpException, ConflictException, HttpCode, HttpStatus,
} from '@nestjs/common';
import { BackupMonitorService } from './backup-monitor.service';
import { BackupRestoreTestService } from './backup-restore-test.service';
import { ListBackupsQueryDto, ListBackupEventsQueryDto } from './dto/list-backups-query.dto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { SkipTenantGuard } from '../../common/tenant/guards/tenant.guard';
import { SuperAdminGuard } from '../../common/guards/super-admin.guard';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { IncidentsService } from '../incidents/incidents.service';
import * as path from 'path';
import { DeleteBackupDto, ExecuteCleanupDto, CleanupPolicyDto } from './dto/backup-actions.dto';
import { SuperAdminAlertService, SuperAdminAlertType } from '../support/super-admin-alert.service';

@Controller()
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@SkipTenantGuard()
export class BackupMonitorController {
  constructor(
    private readonly backupService: BackupMonitorService,
    private readonly restoreTestService: BackupRestoreTestService,
    private readonly auditService: AuditService,
    @Optional() private readonly incidentsService?: IncidentsService,
    @Optional() private readonly alertService?: SuperAdminAlertService,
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
  @Get(['super-admin/backups', 'super-admin/backups/records'])
  async listRecords(@CurrentUser() user: any, @Query() query: ListBackupsQueryDto) {
    this.checkSuperAdmin(user);
    return this.backupService.listBackupRecords(query);
  }

  // GET /super-admin/backups/records/:id
  @Get('super-admin/backups/records/:id')
  async getRecord(@CurrentUser() user: any, @Param('id') id: string) {
    this.checkSuperAdmin(user);
    try {
      return await this.backupService.getBackupRecordView(id);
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
  async scan(@CurrentUser() user: any, @Req() request: any) {
    this.checkSuperAdmin(user);

    await this.auditService.log({
      action: AuditAction.BACKUP_SCAN_REQUESTED,
      entityName: 'BackupMonitor',
      entityId: 'global',
      actorId: user?.sub ?? user?.id,
      funcionarioEmail: user?.email,
      description: `Scan de backup solicitado por ${user?.email}`,
      ipAddress: request.ip,
      userAgent: request.headers?.['user-agent'],
      requestId: request.headers?.['x-request-id'],
    });

    try {
      const result = await this.backupService.scanBackupDirectory();
      await this.auditService.log({
        action: AuditAction.BACKUP_SCAN_COMPLETED,
        entityName: 'BackupMonitor',
        entityId: 'global',
        actorId: user?.sub ?? user?.id,
        funcionarioEmail: user?.email,
        description: `Scan concluído: ${result.scanned} processados, ${result.missing} ausentes`,
        newData: result,
        ipAddress: request.ip,
        requestId: request.headers?.['x-request-id'],
      });
      if (result.reason === 'inventory_inconsistent') {
        this.incidentsService?.autoCreateOrUpdate({
          title: 'Inventário de backups inconsistente',
          service: 'backup',
          source: 'backup_inventory',
          severity: 'medium',
          description: 'Foram encontrados registros históricos sem arquivo físico correspondente. A capacidade atual de restauração não foi afetada.',
          metadata: { ...result },
        }).catch(() => {});
        await this.alertService?.alert({
          type: SuperAdminAlertType.BACKUP_FAILED,
          severity: 'warning',
          title: 'Inventário de backups inconsistente',
          message: `${result.missing} registro(s) histórico(s) não possuem arquivo físico correspondente. A restauração atual não foi afetada.`,
          source: 'backup_inventory',
          sourceId: 'manual-scan',
        });
      } else if (result.status === 'critical' || result.status === 'unavailable') {
        this.incidentsService?.autoCreateOrUpdate({
          title: 'Backup monitor detectou estado crítico',
          service: 'backup',
          source: 'backup_scan',
          severity: 'critical',
          description: `Scan de backups terminou com status ${result.status}`,
          metadata: { ...result },
        }).catch(() => {});
        await this.alertService?.alert({
          type: SuperAdminAlertType.BACKUP_FAILED,
          severity: 'critical',
          title: 'Scan manual detectou falha em backups',
          message: `Scan terminou com status ${result.status}; ${result.missing} arquivo(s) registrado(s) estão ausentes.`,
          source: 'backup_scan',
          sourceId: 'manual-scan',
        });
      }
      return result;
    } catch (e) {
      throw new BadRequestException(`Scan falhou: ${(e as Error).message}`);
    }
  }

  @Post('super-admin/backups/cleanup/preview')
  async previewCleanup(
    @CurrentUser() user: any,
    @Body() policy: CleanupPolicyDto,
    @Req() request: any,
  ) {
    this.checkSuperAdmin(user);
    const result = await this.backupService.previewCleanup(policy);
    await this.auditService.log({
      action: AuditAction.BACKUP_CLEANUP_PREVIEW,
      entityName: 'BackupMonitor',
      entityId: 'global',
      actorId: user?.sub ?? user?.id,
      funcionarioEmail: user?.email,
      description: `Preview de limpeza gerado com ${result.quantidade} candidato(s)`,
      newData: { policy, quantidade: result.quantidade, espacoLiberavelBytes: result.espacoLiberavelBytes },
      ipAddress: request.ip,
      requestId: request.headers?.['x-request-id'],
    });
    return result;
  }

  @Post('super-admin/backups/cleanup/execute')
  async executeCleanup(
    @CurrentUser() user: any,
    @Body() dto: ExecuteCleanupDto,
    @Req() request: any,
  ) {
    this.checkSuperAdmin(user);
    if (dto.confirmText !== 'EXECUTAR LIMPEZA DE BACKUPS') {
      throw new BadRequestException('Confirmação textual inválida');
    }
    if (dto.includeCritical && dto.confirmCriticalText !== 'INCLUIR BACKUPS CRITICOS') {
      throw new BadRequestException('Confirmação extra para backups críticos inválida');
    }
    const result = await this.backupService.executeCleanup(dto);
    await this.auditService.log({
      action: AuditAction.BACKUP_CLEANUP_EXECUTED,
      entityName: 'BackupMonitor',
      entityId: 'global',
      actorId: user?.sub ?? user?.id,
      funcionarioEmail: user?.email,
      description: `Limpeza executada: ${result.deleted.length} removido(s), ${result.failed.length} falha(s)`,
      reason: dto.reason,
      newData: result,
      ipAddress: request.ip,
      userAgent: request.headers?.['user-agent'],
      requestId: request.headers?.['x-request-id'],
      severity: result.failed.length ? 'warning' : 'info',
    });
    return result;
  }

  @Delete('super-admin/backups/:id')
  async deleteBackup(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: DeleteBackupDto,
    @Req() request: any,
  ) {
    this.checkSuperAdmin(user);
    if (dto.confirmText !== 'EXCLUIR BACKUP') throw new BadRequestException('Confirmação textual inválida');
    await this.auditService.log({
      action: AuditAction.BACKUP_DELETE_REQUESTED,
      entityName: 'BackupRecord',
      entityId: id,
      actorId: user?.sub ?? user?.id,
      funcionarioEmail: user?.email,
      description: 'Exclusão individual de backup solicitada',
      reason: dto.reason,
      ipAddress: request.ip,
      userAgent: request.headers?.['user-agent'],
      requestId: request.headers?.['x-request-id'],
      severity: 'warning',
    });
    try {
      const result = await this.backupService.deleteBackup(id);
      await this.auditService.log({
        action: AuditAction.BACKUP_DELETED,
        entityName: 'BackupRecord',
        entityId: id,
        actorId: user?.sub ?? user?.id,
        funcionarioEmail: user?.email,
        description: `Backup excluído: ${result.fileName}`,
        reason: dto.reason,
        oldData: result,
        ipAddress: request.ip,
        requestId: request.headers?.['x-request-id'],
        severity: 'warning',
      });
      return result;
    } catch (error) {
      await this.auditService.log({
        action: error instanceof ConflictException ? AuditAction.BACKUP_DELETE_BLOCKED : AuditAction.BACKUP_DELETE_FAILED,
        entityName: 'BackupRecord',
        entityId: id,
        actorId: user?.sub ?? user?.id,
        funcionarioEmail: user?.email,
        description: `Exclusão bloqueada: ${(error as Error).message}`,
        reason: dto.reason,
        ipAddress: request.ip,
        requestId: request.headers?.['x-request-id'],
        severity: 'warning',
      });
      throw error;
    }
  }

  // POST /super-admin/backups/records/:id/validate
  @Post('super-admin/backups/records/:id/validate')
  @HttpCode(HttpStatus.CREATED)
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

  // Mantido por último para não capturar rotas estáticas como /status e /events.
  @Get('super-admin/backups/:id')
  async getRecordByCanonicalRoute(@CurrentUser() user: any, @Param('id') id: string) {
    this.checkSuperAdmin(user);
    try {
      return await this.backupService.getBackupRecordView(id);
    } catch {
      throw new NotFoundException('Registro de backup não encontrado');
    }
  }
}
