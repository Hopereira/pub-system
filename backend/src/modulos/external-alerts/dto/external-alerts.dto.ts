import { IsString, IsOptional, IsIn, IsDateString, IsNumber, MaxLength } from 'class-validator';

// ─── GitHub Actions ────────────────────────────────────────────────────────────

export class GithubActionsWebhookDto {
  @IsString()
  @IsIn(['deploy_started', 'deploy_succeeded', 'deploy_failed', 'rollback_executed'])
  event: string;

  @IsOptional() @IsString() @MaxLength(64)
  runId?: string;

  @IsOptional() @IsString() @MaxLength(64)
  commit?: string;

  @IsOptional() @IsString() @MaxLength(128)
  branch?: string;

  @IsOptional() @IsString() @MaxLength(128)
  workflow?: string;

  @IsOptional() @IsString() @MaxLength(32)
  deployStrategy?: string;

  @IsOptional() @IsString() @MaxLength(32)
  activeColorBefore?: string;

  @IsOptional() @IsString() @MaxLength(32)
  activeColorAfter?: string;

  @IsOptional() @IsString() @IsIn(['success', 'failure', 'cancelled'])
  status?: string;

  @IsOptional() @IsString() @MaxLength(64)
  timestamp?: string;
}

// ─── Sentry ────────────────────────────────────────────────────────────────────

export class SentryWebhookDto {
  @IsString()
  @IsIn(['event_alert', 'issue_alert', 'metric_alert', 'error'])
  action: string;

  @IsOptional() @IsString() @MaxLength(512)
  title?: string;

  @IsOptional() @IsString() @MaxLength(256)
  level?: string;

  @IsOptional() @IsString() @MaxLength(256)
  culprit?: string;

  @IsOptional() @IsString() @MaxLength(512)
  url?: string;

  @IsOptional() @IsString() @MaxLength(512)
  webUrl?: string;

  @IsOptional() @IsString() @MaxLength(128)
  release?: string;

  @IsOptional() @IsString() @MaxLength(64)
  environment?: string;

  @IsOptional() @IsString() @MaxLength(512)
  message?: string;

  @IsOptional() @IsString() @MaxLength(128)
  project?: string;

  @IsOptional() @IsNumber()
  count?: number;
}

// ─── Uptime ────────────────────────────────────────────────────────────────────

export class UptimeWebhookDto {
  @IsString()
  @MaxLength(128)
  monitor: string;

  @IsOptional() @IsString() @MaxLength(512)
  url?: string;

  @IsString()
  @IsIn(['down', 'up', 'degraded'])
  status: string;

  @IsOptional() @IsNumber()
  statusCode?: number;

  @IsOptional() @IsNumber()
  durationMs?: number;

  @IsOptional() @IsString() @MaxLength(64)
  checkedAt?: string;

  @IsOptional() @IsString() @MaxLength(256)
  reason?: string;
}

// ─── Synthetic ─────────────────────────────────────────────────────────────────

export class SyntheticWebhookDto {
  @IsString()
  @IsIn(['super-admin-login', 'tenant-admin-login', 'orders-read', 'products-read', 'tenant-isolation'])
  check: string;

  @IsString()
  @IsIn(['passed', 'failed'])
  status: string;

  @IsOptional() @IsString() @MaxLength(256)
  route?: string;

  @IsOptional() @IsString() @MaxLength(64)
  tenantSlug?: string;

  @IsOptional() @IsString() @MaxLength(256)
  error?: string;

  @IsOptional() @IsString() @MaxLength(64)
  timestamp?: string;
}
