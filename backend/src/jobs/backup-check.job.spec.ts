import { Logger } from '@nestjs/common';
import { ScheduleModule, SchedulerRegistry } from '@nestjs/schedule';
import { Test, TestingModule } from '@nestjs/testing';
import { LoggerService } from '../common/logger/logger.service';
import { SentryService } from '../common/monitoring/sentry.service';
import { BackupMonitorService } from '../modulos/backup-monitor/backup-monitor.service';
import {
  BackupRestoreTestService,
  BackupRestoreTestStatus,
} from '../modulos/backup-monitor/backup-restore-test.service';
import { IncidentAutomationService } from '../modulos/incidents/incident-automation.service';
import { SuperAdminAlertService } from '../modulos/support/super-admin-alert.service';
import { BackupCheckJob } from './backup-check.job';

describe('BackupCheckJob scheduler registration', () => {
  let moduleRef: TestingModule;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });

  afterEach(async () => {
    warnSpy.mockRestore();
    await moduleRef?.close();
  });

  it('registra checkBackups e runScheduledRestoreTest como cron jobs estaticos', async () => {
    moduleRef = await Test.createTestingModule({
      imports: [ScheduleModule.forRoot()],
      providers: [
        BackupCheckJob,
        {
          provide: LoggerService,
          useValue: {
            log: jest.fn(),
            warn: jest.fn(),
            critical: jest.fn(),
          },
        },
        {
          provide: BackupMonitorService,
          useValue: {
            getCurrentStatus: jest.fn().mockResolvedValue({
              status: 'ok',
              warnings: [],
              lastBackup: null,
            }),
          },
        },
        {
          provide: BackupRestoreTestService,
          useValue: {
            isEnabled: jest.fn().mockReturnValue(true),
            runRestoreTest: jest.fn().mockResolvedValue({
              status: BackupRestoreTestStatus.PASSED,
              durationMs: 1,
            }),
          },
        },
        {
          provide: IncidentAutomationService,
          useValue: {
            autoCreateOrUpdate: jest.fn(),
          },
        },
        {
          provide: SentryService,
          useValue: {
            captureJobException: jest.fn(),
          },
        },
        {
          provide: SuperAdminAlertService,
          useValue: {
            alert: jest.fn(),
          },
        },
      ],
    }).compile();

    await moduleRef.init();

    const registry = moduleRef.get(SchedulerRegistry);
    expect(registry.getCronJob('backup-check-daily')).toBeDefined();
    expect(registry.getCronJob('backup-restore-test-weekly')).toBeDefined();
    expect(warnSpy).not.toHaveBeenCalledWith(
      expect.stringContaining('Cannot register cron job'),
      expect.anything(),
    );
  });
});
