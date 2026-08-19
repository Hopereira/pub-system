import { MigrationInterface, QueryRunner } from 'typeorm';

export class SetBackupRestoreTestDefaultNotTested1752600000000 implements MigrationInterface {
  name = 'SetBackupRestoreTestDefaultNotTested1752600000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "backup_records"
      ALTER COLUMN "restore_test_status" SET DEFAULT 'not_tested'
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "backup_records"
      ALTER COLUMN "restore_test_status" SET DEFAULT 'not_configured'
    `);
  }
}
