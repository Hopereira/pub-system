import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BackupMonitorService } from '../modulos/backup-monitor/backup-monitor.service';
import { BackupRestoreTestService } from '../modulos/backup-monitor/backup-restore-test.service';
import { BackupCoverageCoordinatorService } from '../modulos/backup-monitor/backup-coverage-coordinator.service';
import { GlobalBackupArchiveStore } from '../modulos/backup-monitor/global-backup-archive.store';
import { BackupRecord } from '../modulos/backup-monitor/entities/backup-record.entity';
import { BackupValidationEvent } from '../modulos/backup-monitor/entities/backup-validation-event.entity';
import { BackupCoverageBatch } from '../modulos/backup-monitor/entities/backup-coverage-batch.entity';
import { BackupCoverageMembership } from '../modulos/backup-monitor/entities/backup-coverage-membership.entity';
import { StorageModule } from '../shared/storage/storage.module';
import { C3_BACKUP_ENV_SCHEMA } from './c3-backup-environment';

export const C3_BACKUP_ENTITIES = [
  BackupRecord,
  BackupValidationEvent,
  BackupCoverageBatch,
  BackupCoverageMembership,
] as const;

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: true,
      validationSchema: C3_BACKUP_ENV_SCHEMA,
      validationOptions: { abortEarly: false, allowUnknown: true, convert: true },
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        host: config.getOrThrow<string>('DB_HOST'),
        port: config.getOrThrow<number>('DB_PORT'),
        username: config.getOrThrow<string>('DB_USER'),
        password: config.getOrThrow<string>('DB_PASSWORD'),
        database: config.getOrThrow<string>('DB_DATABASE'),
        ssl: config.get<string>('DB_SSL') === 'true' ? { rejectUnauthorized: true } : false,
        entities: [...C3_BACKUP_ENTITIES],
        synchronize: false,
        migrationsRun: false,
        retryAttempts: 1,
        retryDelay: 1000,
      }),
      inject: [ConfigService],
      dataSourceFactory: async (options) => new DataSource(options!).initialize(),
    }),
    TypeOrmModule.forFeature([...C3_BACKUP_ENTITIES]),
    StorageModule,
  ],
  providers: [
    BackupMonitorService,
    BackupRestoreTestService,
    BackupCoverageCoordinatorService,
    GlobalBackupArchiveStore,
  ],
  exports: [BackupMonitorService],
})
export class C3BackupModule {}
