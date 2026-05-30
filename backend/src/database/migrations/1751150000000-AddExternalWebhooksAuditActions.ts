import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * ZD4.6 — Adiciona 6 novos valores ao enum audit_logs_action_enum
 * para webhooks externos (GitHub Actions, Sentry, Uptime, Synthetic).
 * Operação não-destrutiva: ADD VALUE IF NOT EXISTS é idempotente.
 */
export class AddExternalWebhooksAuditActions1751150000000 implements MigrationInterface {
  name = 'AddExternalWebhooksAuditActions1751150000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const values = [
      'GITHUB_ACTIONS_WEBHOOK',
      'SENTRY_WEBHOOK_RECEIVED',
      'UPTIME_MONITOR_DOWN',
      'UPTIME_MONITOR_RECOVERED',
      'SYNTHETIC_CHECK_FAILED',
      'SYNTHETIC_CHECK_PASSED',
    ];
    for (const v of values) {
      await queryRunner.query(
        `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = '${v}' AND enumtypid = (SELECT oid FROM pg_type WHERE typname = 'audit_logs_action_enum')) THEN ALTER TYPE "audit_logs_action_enum" ADD VALUE '${v}'; END IF; END $$;`,
      );
    }
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // PostgreSQL não suporta remoção de valores de enum
  }
}
