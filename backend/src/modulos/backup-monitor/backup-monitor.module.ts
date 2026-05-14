import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BackupRecord } from './entities/backup-record.entity';
import { BackupValidationEvent } from './entities/backup-validation-event.entity';
import { BackupMonitorService } from './backup-monitor.service';
import { BackupMonitorController } from './backup-monitor.controller';

@Module({
  imports: [TypeOrmModule.forFeature([BackupRecord, BackupValidationEvent])],
  controllers: [BackupMonitorController],
  providers: [BackupMonitorService],
  exports: [BackupMonitorService],
})
export class BackupMonitorModule {}
