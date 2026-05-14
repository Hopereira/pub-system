import { IsOptional, IsIn, IsInt, Min, Max, IsString } from 'class-validator';
import { Type } from 'class-transformer';
import { BACKUP_STATUSES, INTEGRITY_STATUSES } from '../entities/backup-record.entity';

export class ListBackupsQueryDto {
  @IsOptional()
  @IsIn(BACKUP_STATUSES)
  status?: string;

  @IsOptional()
  @IsIn(INTEGRITY_STATUSES)
  integrityStatus?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class ListBackupEventsQueryDto {
  @IsOptional()
  @IsString()
  backupRecordId?: string;

  @IsOptional()
  @IsString()
  eventType?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
