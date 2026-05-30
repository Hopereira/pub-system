import { IsString, IsOptional, IsIn, IsNumber, IsArray, ValidateNested, MaxLength, IsISO8601 } from 'class-validator';
import { Type } from 'class-transformer';

const DEPLOY_EVENTS = ['deploy_started', 'deploy_succeeded', 'deploy_failed'] as const;
const ROLLBACK_EVENTS = ['rollback_executed', 'rollback_failed'] as const;
const SMOKE_EVENTS = ['smoke_passed', 'smoke_failed'] as const;
const ROLLBACK_REASONS = ['deploy_failed', 'manual_p0', 'smoke_failed'] as const;
const COLORS = ['blue', 'green'] as const;

export class SmokeCheckDto {
  @IsString()
  @MaxLength(64)
  name: string;

  @IsString()
  @IsIn(['ok', 'failed', 'skipped'])
  status: string;
}

export class DeployEventDto {
  @IsString()
  @IsIn(DEPLOY_EVENTS)
  event: (typeof DEPLOY_EVENTS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(64)
  source?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  runId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  commit?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  branch?: string;

  @IsOptional()
  @IsString()
  @IsIn([...COLORS, ''])
  activeColorBefore?: string;

  @IsOptional()
  @IsString()
  @IsIn([...COLORS, ''])
  activeColorAfter?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  healthStatus?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  smokeStatus?: string;

  @IsOptional()
  @IsISO8601()
  timestamp?: string;
}

export class RollbackEventDto {
  @IsString()
  @IsIn(ROLLBACK_EVENTS)
  event: (typeof ROLLBACK_EVENTS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(64)
  source?: string;

  @IsOptional()
  @IsString()
  @IsIn([...COLORS, ''])
  fromColor?: string;

  @IsOptional()
  @IsString()
  @IsIn([...COLORS, ''])
  toColor?: string;

  @IsOptional()
  @IsString()
  @IsIn([...ROLLBACK_REASONS, ''])
  reason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  commitBefore?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  commitAfter?: string;

  @IsOptional()
  @IsNumber()
  durationMs?: number;

  @IsOptional()
  @IsISO8601()
  timestamp?: string;
}

export class KillSwitchEventDto {
  @IsString()
  @IsIn(['kill_switch_changed'])
  event: 'kill_switch_changed';

  @IsOptional()
  @IsString()
  @MaxLength(64)
  source?: string;

  @IsString()
  @MaxLength(128)
  flag: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  oldValue?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  newValue?: string;

  @IsOptional()
  @IsString()
  @IsIn(['disable', 'enable'])
  action?: string;

  @IsOptional()
  @IsISO8601()
  timestamp?: string;
}

export class SmokeEventDto {
  @IsString()
  @IsIn(SMOKE_EVENTS)
  event: (typeof SMOKE_EVENTS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(64)
  source?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  target?: string;

  @IsOptional()
  @IsString()
  @IsIn([...COLORS, ''])
  activeColor?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SmokeCheckDto)
  checks?: SmokeCheckDto[];

  @IsOptional()
  @IsISO8601()
  timestamp?: string;
}
