import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Registers the currently published Terms and Privacy Policy as version 1.1.
 * The legal pages already identify these documents as 1.1; this makes the
 * version returned by the API and stored in acceptance evidence match them.
 */
export class ActivateLegalVersions111752700000000 implements MigrationInterface {
  name = 'ActivateLegalVersions111752700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "legal_documents"
      SET "is_active" = false
      WHERE "type" IN ('TERMS_OF_USE', 'PRIVACY_POLICY')
        AND "version" <> '1.1'
    `);

    await queryRunner.query(`
      INSERT INTO "legal_documents" ("type", "version", "title", "is_active", "effective_date")
      VALUES
        ('TERMS_OF_USE', '1.1', 'Termos de Uso', true, now()),
        ('PRIVACY_POLICY', '1.1', 'Política de Privacidade', true, now())
      ON CONFLICT ("type", "version") DO UPDATE
        SET "title" = EXCLUDED."title",
            "is_active" = true,
            "effective_date" = EXCLUDED."effective_date"
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "legal_documents"
      SET "is_active" = false
      WHERE "type" IN ('TERMS_OF_USE', 'PRIVACY_POLICY')
        AND "version" = '1.1'
    `);
    await queryRunner.query(`
      UPDATE "legal_documents"
      SET "is_active" = true
      WHERE "type" IN ('TERMS_OF_USE', 'PRIVACY_POLICY')
        AND "version" = '1.0'
    `);
  }
}

