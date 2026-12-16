import { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds a nullable close timestamp without fabricating dates for historical rows. */
export class AddComandaDataFechamento1797379200000 implements MigrationInterface {
  name = 'AddComandaDataFechamento1797379200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "comandas"
      ADD COLUMN IF NOT EXISTS "dataFechamento" TIMESTAMP NULL
    `);
  }

  async down(): Promise<void> {
    throw new Error('AddComandaDataFechamento is forward-only to preserve close-time evidence.');
  }
}
