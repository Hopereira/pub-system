import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddOperationalEventsAuditActions1750950000000 implements MigrationInterface {
  name = 'AddOperationalEventsAuditActions1750950000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'DEPLOY_EXECUTED'`);
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'DEPLOY_FAILED'`);
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'ROLLBACK_EXECUTED'`);
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'ROLLBACK_FAILED'`);
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'KILL_SWITCH_CHANGED'`);
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'SMOKE_PASSED'`);
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'SMOKE_FAILED'`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // PostgreSQL não suporta DROP VALUE de enum — down é no-op seguro e intencional.
  }
}
