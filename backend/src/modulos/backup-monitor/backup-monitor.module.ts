import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BackupRecord } from './entities/backup-record.entity';
import { BackupValidationEvent } from './entities/backup-validation-event.entity';
import { BackupCoverageBatch } from './entities/backup-coverage-batch.entity';
import { BackupCoverageMembership } from './entities/backup-coverage-membership.entity';
import { BackupMonitorService } from './backup-monitor.service';
import { BackupRestoreTestService } from './backup-restore-test.service';
import { BackupCoverageCoordinatorService } from './backup-coverage-coordinator.service';
import { BackupMonitorController } from './backup-monitor.controller';
import { IncidentsModule } from '../incidents/incidents.module';
import { SupportModule } from '../support/support.module';
import { StorageModule } from '../../shared/storage/storage.module';
import { GlobalBackupArchiveStore } from './global-backup-archive.store';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      BackupRecord,
      BackupValidationEvent,
      BackupCoverageBatch,
      BackupCoverageMembership,
    ]),
    forwardRef(() => IncidentsModule),
    forwardRef(() => SupportModule),
    StorageModule,
  ],
  controllers: [BackupMonitorController],
  providers: [BackupMonitorService, BackupRestoreTestService, BackupCoverageCoordinatorService, GlobalBackupArchiveStore],
  exports: [BackupMonitorService, BackupRestoreTestService, BackupCoverageCoordinatorService],
})
export class BackupMonitorModule {}
