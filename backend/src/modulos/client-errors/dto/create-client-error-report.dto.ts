import {
  IsString,
  IsOptional,
  MaxLength,
  IsIn,
  IsInt,
  IsObject,
  Min,
  Max,
} from 'class-validator';
import { ERROR_SEVERITIES, ERROR_SOURCES } from '../entities/client-error-report.entity';

export class CreateClientErrorReportDto {
  @IsString()
  @MaxLength(2000)
  message: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  stack?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  component?: string;

  @IsOptional()
  @IsIn([...ERROR_SEVERITIES])
  severity?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  errorType?: string;

  @IsOptional()
  @IsIn([...ERROR_SOURCES])
  source?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  route?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  url?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  frontendTraceId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  requestId?: string;

  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(599)
  apiStatusCode?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  apiUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  apiMethod?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  userAgent?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  browser?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  os?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}
