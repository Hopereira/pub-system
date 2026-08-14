import { Injectable, Optional } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { LoggerService } from '../common/logger/logger.service';
import { SentryService } from '../common/monitoring/sentry.service';
import { BackupMonitorService } from '../modulos/backup-monitor/backup-monitor.service';
import { BackupRestoreTestService, BackupRestoreTestStatus } from '../modulos/backup-monitor/backup-restore-test.service';
import { IncidentAutomationService } from '../modulos/incidents/incident-automation.service';
import { SuperAdminAlertService, SuperAdminAlertType } from '../modulos/support/super-admin-alert.service';
import * as fs from 'fs';
import * as path from 'path';

@Injectable()
export class BackupCheckJob {
  private readonly backupDir: string;
  private readonly maxAgeHours: number;

  private lastBackupStatus: string | null = null;
  private lastRestoreStatus: BackupRestoreTestStatus | null = null;

  constructor(
    private readonly logger: LoggerService,
    @Optional() private readonly backupMonitorService?: BackupMonitorService,
    @Optional() private readonly restoreTestService?: BackupRestoreTestService,
    @Optional() private readonly incidentAutomationService?: IncidentAutomationService,
    @Optional() private readonly sentryService?: SentryService,
    @Optional() private readonly alertService?: SuperAdminAlertService,
  ) {
    this.backupDir = process.env.BACKUP_DIR || path.join(__dirname, '../../..', 'backups');
    this.maxAgeHours = parseInt(process.env.BACKUP_MAX_AGE_HOURS || '24', 10);
  }

  // Executa todos os dias às 8h
  @Cron(CronExpression.EVERY_DAY_AT_8AM, { name: 'backup-check-daily' })
  async checkBackups() {
    this.logger.log('Iniciando verificação de backups...', 'BackupCheckJob');

    try {
      if (this.backupMonitorService) {
        const status = await this.backupMonitorService.getCurrentStatus();
        this.logger.log(`Backup status: ${status.status}`, 'BackupCheckJob');

        if (status.status === 'warning' || status.status === 'critical' || status.status === 'unavailable') {
          this.logger.critical(
            `Backup ${status.status}: ${status.warnings.join('; ')}`,
            new Error(`BACKUP_${status.status.toUpperCase()}`),
            'BackupCheckJob',
          );
          await this.maybeCreateIncident(status);
          await this.alertService?.alert({
            type: SuperAdminAlertType.BACKUP_FAILED,
            severity: status.status === 'warning' ? 'warning' : 'critical',
            title: 'Falha no backup detectada',
            message: `O monitor de backup identificou uma falha. Verifique a página de backups. Detalhes: ${status.warnings.slice(0, 2).join('; ')}`,
            source: 'backup_monitor',
          });
          this.lastBackupStatus = status.status;
        } else if (status.status === 'ok' && this.lastBackupStatus && this.lastBackupStatus !== 'ok') {
          await this.alertService?.alert({
            type: SuperAdminAlertType.BACKUP_RECOVERED,
            severity: 'info',
            title: 'Backup voltou ao normal',
            message: 'O monitor de backup voltou a registrar validação bem-sucedida.',
            source: 'backup_monitor',
            dedupWindowMinutes: 720,
          });
          this.lastBackupStatus = 'ok';
        } else {
          this.lastBackupStatus = status.status;
        }
        return;
      }

      // Fallback: original logic (when BackupMonitorService not available)
      if (!fs.existsSync(this.backupDir)) {
        this.logger.critical(
          `Diretório de backup não existe: ${this.backupDir}`,
          new Error('BACKUP_DIR_NOT_FOUND'),
          'BackupCheckJob',
        );
        return;
      }

      const files = fs.readdirSync(this.backupDir).filter((f) => f.endsWith('.sql') || f.endsWith('.sql.gz'));

      if (files.length === 0) {
        this.logger.critical('Nenhum arquivo de backup encontrado!', new Error('NO_BACKUPS'), 'BackupCheckJob');
        return;
      }

      const latestBackup = files
        .map((f) => ({
          name: f,
          path: path.join(this.backupDir, f),
          mtime: fs.statSync(path.join(this.backupDir, f)).mtime,
        }))
        .sort((a, b) => b.mtime.getTime() - a.mtime.getTime())[0];

      const ageHours = (Date.now() - latestBackup.mtime.getTime()) / (1000 * 60 * 60);

      if (ageHours > this.maxAgeHours) {
        this.logger.critical(
          `Backup mais recente tem ${ageHours.toFixed(1)} horas (máximo: ${this.maxAgeHours}h)`,
          new Error('BACKUP_TOO_OLD'),
          'BackupCheckJob',
        );
      } else {
        this.logger.log(
          `Backup OK: ${latestBackup.name} (${ageHours.toFixed(1)} horas atrás)`,
          'BackupCheckJob',
        );
      }

      const totalSize = files.reduce((sum, f) => {
        return sum + fs.statSync(path.join(this.backupDir, f)).size;
      }, 0);

      this.logger.log(
        `Total de backups: ${files.length}, Tamanho total: ${(totalSize / 1024 / 1024).toFixed(2)} MB`,
        'BackupCheckJob',
      );
    } catch (error) {
      this.logger.critical('Erro ao verificar backups', error as Error, 'BackupCheckJob');
      this.sentryService?.captureJobException(error as Error, 'BackupCheckJob');
    }
  }

  private async maybeCreateIncident(status: { status: string; warnings: string[]; lastBackup: any }): Promise<void> {
    if (!this.incidentAutomationService) return;
    try {
      const severity = status.status === 'critical' || status.status === 'unavailable' ? 'critical' : 'high';
      const title = status.status === 'unavailable'
        ? 'Diretório de backup indisponível'
        : status.lastBackup?.isEmpty
          ? 'Arquivo de backup vazio detectado'
          : !status.lastBackup?.isRecent
            ? `Backup desatualizado: ${status.lastBackup?.ageHours?.toFixed(1) ?? '?'}h`
            : `Alerta de backup: ${status.warnings[0] ?? status.status}`;

      await this.incidentAutomationService.autoCreateOrUpdate({
        title,
        service: 'backup',
        source: 'backup_monitor',
        severity,
        description: status.warnings.join('; '),
        metadata: {
          backupStatus: status.status,
          warnings: status.warnings,
          lastBackup: status.lastBackup ? {
            fileName: status.lastBackup.fileName,
            ageHours: status.lastBackup.ageHours,
            isEmpty: status.lastBackup.isEmpty,
            isRecent: status.lastBackup.isRecent,
          } : null,
        },
      });
    } catch (e) {
      this.logger.warn(`Falha ao criar incidente de backup: ${(e as Error).message}`, 'BackupCheckJob');
    }
  }

  // Executa toda segunda-feira às 3h (semanal)
  @Cron('0 3 * * 1', { name: 'backup-restore-test-weekly' })
  async runScheduledRestoreTest() {
    if (!this.restoreTestService?.isEnabled()) {
      this.logger.log('Restore test desabilitado por env. Pulando job semanal.', 'BackupCheckJob');
      return;
    }
    this.logger.log('Iniciando restore test agendado (semanal)...', 'BackupCheckJob');
    try {
      const result = await this.restoreTestService.runRestoreTest('scheduled');
      this.logger.log(`Restore test concluído: ${result.status} (${result.durationMs}ms)`, 'BackupCheckJob');

      if (result.status === BackupRestoreTestStatus.FAILED) {
        await this.alertService?.alert({
          type: SuperAdminAlertType.RESTORE_TEST_FAILED,
          severity: 'critical',
          title: 'Teste de restauração de backup falhou',
          message: 'O backup foi encontrado, mas não passou no teste automático de restauração. Intervenção manual pode ser necessária.',
          source: 'backup_restore_test',
        });
        this.lastRestoreStatus = BackupRestoreTestStatus.FAILED;
      } else if (result.status === BackupRestoreTestStatus.PASSED) {
        if (this.lastRestoreStatus === BackupRestoreTestStatus.FAILED) {
          await this.alertService?.alert({
            type: SuperAdminAlertType.RESTORE_TEST_RECOVERED,
            severity: 'info',
            title: 'Teste de restauração voltou a passar',
            message: 'O backup foi encontrado e passou no teste automático de restauração com sucesso.',
            source: 'backup_restore_test',
            dedupWindowMinutes: 720,
          });
        }
        this.lastRestoreStatus = BackupRestoreTestStatus.PASSED;
      }

      if (result.status === BackupRestoreTestStatus.FAILED && this.incidentAutomationService) {
        await this.incidentAutomationService.autoCreateOrUpdate({
          title: 'Restore test de backup falhou',
          service: 'backup',
          source: 'backup_restore_test',
          severity: 'critical',
          description: result.safeErrorMessage ?? 'Restore test falhou sem mensagem de erro',
          metadata: {
            backupFileName: result.backupFileName,
            durationMs: result.durationMs,
            safeErrorMessage: result.safeErrorMessage,
          },
        }).catch((e: Error) => {
          this.logger.warn(`Falha ao criar incidente de restore test: ${e.message}`, 'BackupCheckJob');
        });
      }
    } catch (error) {
      this.logger.critical('Erro no job de restore test', error as Error, 'BackupCheckJob');
      this.sentryService?.captureJobException(error as Error, 'BackupCheckJob.runScheduledRestoreTest');
    }
  }

  // Método para verificação manual
  async runManualCheck(): Promise<{
    status: 'ok' | 'warning' | 'critical';
    message: string;
    latestBackup?: string;
    ageHours?: number;
    totalBackups?: number;
  }> {
    try {
      if (!fs.existsSync(this.backupDir)) {
        return { status: 'critical', message: 'Diretório de backup não existe' };
      }

      const files = fs.readdirSync(this.backupDir).filter((f) => f.endsWith('.sql') || f.endsWith('.sql.gz'));

      if (files.length === 0) {
        return { status: 'critical', message: 'Nenhum backup encontrado' };
      }

      const latestBackup = files
        .map((f) => ({
          name: f,
          mtime: fs.statSync(path.join(this.backupDir, f)).mtime,
        }))
        .sort((a, b) => b.mtime.getTime() - a.mtime.getTime())[0];

      const ageHours = (Date.now() - latestBackup.mtime.getTime()) / (1000 * 60 * 60);

      if (ageHours > this.maxAgeHours) {
        return {
          status: 'warning',
          message: `Backup desatualizado (${ageHours.toFixed(1)}h)`,
          latestBackup: latestBackup.name,
          ageHours,
          totalBackups: files.length,
        };
      }

      return {
        status: 'ok',
        message: 'Backup atualizado',
        latestBackup: latestBackup.name,
        ageHours,
        totalBackups: files.length,
      };
    } catch (error) {
      return { status: 'critical', message: (error as Error).message };
    }
  }
}
