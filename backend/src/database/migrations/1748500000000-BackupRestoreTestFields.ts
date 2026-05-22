import { MigrationInterface, QueryRunner } from 'typeorm';

export class BackupRestoreTestFields1748500000000 implements MigrationInterface {
  name = 'BackupRestoreTestFields1748500000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // Adicionar AuditAction para restore test
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'BACKUP_RESTORE_TEST_STARTED'`);
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'BACKUP_RESTORE_TEST_PASSED'`);
    await queryRunner.query(`ALTER TYPE "audit_logs_action_enum" ADD VALUE IF NOT EXISTS 'BACKUP_RESTORE_TEST_FAILED'`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // PostgreSQL não permite remover valores de enum
    // Os valores adicionados são compatíveis com versões anteriores — down é no-op seguro
  }
}
