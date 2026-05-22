import { Injectable, Optional } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { LoggerService } from '../common/logger/logger.service';
import { SentryService } from '../common/monitoring/sentry.service';
import { BackupMonitorService } from '../modulos/backup-monitor/backup-monitor.service';
import { BackupRestoreTestService, BackupRestoreTestStatus } from '../modulos/backup-monitor/backup-restore-test.service';
import { IncidentsService } from '../modulos/incidents/incidents.service';
import * as fs from 'fs';
import * as path from 'path';

@Injectable()
export class BackupCheckJob {
  private readonly backupDir: string;
  private readonly maxAgeHours: number;

  constructor(
    private readonly logger: LoggerService,
    @Optional() private readonly backupMonitorService?: BackupMonitorService,
    @Optional() private readonly restoreTestService?: BackupRestoreTestService,
    @Optional() private readonly incidentsService?: IncidentsService,
    @Optional() private readonly sentryService?: SentryService,
  ) {
    this.backupDir = process.env.BACKUP_DIR || path.join(__dirname, '../../..', 'backups');
    this.maxAgeHours = parseInt(process.env.BACKUP_MAX_AGE_HOURS || '24', 10);
  }

  // Executa todos os dias às 8h
  @Cron(CronExpression.EVERY_DAY_AT_8AM)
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
    if (!this.incidentsService) return;
    try {
      const severity = status.status === 'critical' || status.status === 'unavailable' ? 'critical' : 'high';
      const title = status.status === 'unavailable'
        ? 'Diretório de backup indisponível'
        : status.lastBackup?.isEmpty
          ? 'Arquivo de backup vazio detectado'
          : !status.lastBackup?.isRecent
            ? `Backup desatualizado: ${status.lastBackup?.ageHours?.toFixed(1) ?? '?'}h`
            : `Alerta de backup: ${status.warnings[0] ?? status.status}`;

      await this.incidentsService.autoCreateOrUpdate({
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
  @Cron('0 3 * * 1')
  async runScheduledRestoreTest() {
    if (!this.restoreTestService?.isEnabled()) {
      this.logger.log('Restore test desabilitado por env. Pulando job semanal.', 'BackupCheckJob');
      return;
    }
    this.logger.log('Iniciando restore test agendado (semanal)...', 'BackupCheckJob');
    try {
      const result = await this.restoreTestService.runRestoreTest('scheduled');
      this.logger.log(`Restore test concluído: ${result.status} (${result.durationMs}ms)`, 'BackupCheckJob');

      if (result.status === BackupRestoreTestStatus.FAILED && this.incidentsService) {
        await this.incidentsService.autoCreateOrUpdate({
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
