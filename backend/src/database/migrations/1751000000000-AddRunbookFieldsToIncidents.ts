import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRunbookFieldsToIncidents1751000000000 implements MigrationInterface {
  name = 'AddRunbookFieldsToIncidents1751000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "incidents" ADD COLUMN IF NOT EXISTS "runbook_slug" varchar(128) NULL`);
    await queryRunner.query(`ALTER TABLE "incidents" ADD COLUMN IF NOT EXISTS "recommended_action" text NULL`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "incidents" DROP COLUMN IF EXISTS "recommended_action"`);
    await queryRunner.query(`ALTER TABLE "incidents" DROP COLUMN IF EXISTS "runbook_slug"`);
  }
}
