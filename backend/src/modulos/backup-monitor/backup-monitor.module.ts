import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BackupRecord } from './entities/backup-record.entity';
import { BackupValidationEvent } from './entities/backup-validation-event.entity';
import { BackupRestoreEvidence } from './entities/backup-restore-evidence.entity';
import { BackupMonitorService } from './backup-monitor.service';
import { BackupRestoreTestService } from './backup-restore-test.service';
import { BackupRestoreEvidenceService } from './backup-restore-evidence.service';
import { BackupMonitorController } from './backup-monitor.controller';
import { IncidentsModule } from '../incidents/incidents.module';
import { SupportModule } from '../support/support.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([BackupRecord, BackupValidationEvent, BackupRestoreEvidence]),
    forwardRef(() => IncidentsModule),
    forwardRef(() => SupportModule),
  ],
  controllers: [BackupMonitorController],
  providers: [BackupMonitorService, BackupRestoreTestService, BackupRestoreEvidenceService],
  exports: [BackupMonitorService, BackupRestoreTestService, BackupRestoreEvidenceService],
})
export class BackupMonitorModule {}
