import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BackupRecord } from './entities/backup-record.entity';
import { BackupValidationEvent } from './entities/backup-validation-event.entity';
import { BackupMonitorService } from './backup-monitor.service';
import { BackupRestoreTestService } from './backup-restore-test.service';
import { BackupMonitorController } from './backup-monitor.controller';
import { IncidentsModule } from '../incidents/incidents.module';
import { SupportModule } from '../support/support.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([BackupRecord, BackupValidationEvent]),
    forwardRef(() => IncidentsModule),
    forwardRef(() => SupportModule),
  ],
  controllers: [BackupMonitorController],
  providers: [BackupMonitorService, BackupRestoreTestService],
  exports: [BackupMonitorService, BackupRestoreTestService],
})
export class BackupMonitorModule {}
