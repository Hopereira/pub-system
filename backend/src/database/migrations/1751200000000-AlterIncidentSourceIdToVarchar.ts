import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Altera incidents.source_id de uuid para varchar(255).
 * sourceId é um identificador de deduplicação arbitrário (ex: "api-health",
 * "super-admin-login", "/auth/login") — não é FK de outra tabela.
 */
export class AlterIncidentSourceIdToVarchar1751200000000 implements MigrationInterface {
  name = 'AlterIncidentSourceIdToVarchar1751200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "incidents"
        ALTER COLUMN "source_id" TYPE VARCHAR(255)
        USING "source_id"::text
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "incidents"
        ALTER COLUMN "source_id" TYPE UUID
        USING "source_id"::uuid
    `);
  }
}
