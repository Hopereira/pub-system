import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSupportSlaAuditActions1795170000000 implements MigrationInterface {
  name = 'AddSupportSlaAuditActions1795170000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const actions = [
      'SUPPORT_SLA_ASSIGNED',
      'SUPPORT_FIRST_RESPONSE_MET',
      'SUPPORT_FIRST_RESPONSE_BREACHED',
      'SUPPORT_RESOLUTION_MET',
      'SUPPORT_RESOLUTION_BREACHED',
      'SUPPORT_NOTIFICATION_SENT',
      'SUPPORT_TICKET_PRIORITY_BOOSTED',
    ];

    for (const action of actions) {
      await queryRunner.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_enum
            WHERE enumlabel = '${action}'
              AND enumtypid = (SELECT oid FROM pg_type WHERE typname = 'audit_logs_action_enum')
          ) THEN
            ALTER TYPE audit_logs_action_enum ADD VALUE '${action}';
          END IF;
        END
        $$
      `);
    }
  }

  async down(_queryRunner: QueryRunner): Promise<void> {
    // PostgreSQL enum values are intentionally retained on rollback.
  }
}
