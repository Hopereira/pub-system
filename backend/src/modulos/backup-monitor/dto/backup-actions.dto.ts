import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class DeleteBackupDto {
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason: string;

  @IsString()
  confirmText: string;
}

export class CleanupPolicyDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  olderThanDays: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  keepLast: number;

  @IsOptional()
  @IsBoolean()
  includeWarning = false;

  @IsOptional()
  @IsBoolean()
  includeCritical = false;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  maxDeletes = 20;
}

export class ExecuteCleanupDto extends CleanupPolicyDto {
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason: string;

  @IsString()
  confirmText: string;

  @IsOptional()
  @IsString()
  confirmCriticalText?: string;
}
