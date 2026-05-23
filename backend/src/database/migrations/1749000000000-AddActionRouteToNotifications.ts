import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddActionRouteToNotifications1749000000000 implements MigrationInterface {
  name = 'AddActionRouteToNotifications1749000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "super_admin_notifications"
        ADD COLUMN IF NOT EXISTS "action_route" VARCHAR(255)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "super_admin_notifications"
        DROP COLUMN IF EXISTS "action_route"
    `);
  }
}
