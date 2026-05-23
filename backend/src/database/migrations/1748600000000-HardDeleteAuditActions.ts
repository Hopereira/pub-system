import { MigrationInterface, QueryRunner } from 'typeorm';

export class HardDeleteAuditActions1748600000000 implements MigrationInterface {
  name = 'HardDeleteAuditActions1748600000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'TENANT_HARD_DELETE_BLOCKED'`);
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'TENANT_HARD_DELETE_FAILED'`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // PostgreSQL não suporta DROP VALUE de enum — down é no-op seguro e intencional.
    // Os valores adicionados são aditivos e não quebram queries existentes.
  }
}
