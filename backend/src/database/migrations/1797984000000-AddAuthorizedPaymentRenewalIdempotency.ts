import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAuthorizedPaymentRenewalIdempotency1797984000000 implements MigrationInterface {
  name = 'AddAuthorizedPaymentRenewalIdempotency1797984000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const duplicateKeys = await queryRunner.query(`
      SELECT "gateway", "externalTransactionId"
      FROM "payment_transactions"
      WHERE "type" = 'renewal' AND "externalTransactionId" IS NOT NULL
      GROUP BY "gateway", "externalTransactionId"
      HAVING COUNT(*) > 1
      LIMIT 1
    `);
    if (Array.isArray(duplicateKeys) && duplicateKeys.length > 0) {
      throw new Error(
        'Duplicate renewal charge keys must be reconciled before applying idempotency index',
      );
    }

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "ux_payment_transactions_gateway_renewal_charge"
      ON "payment_transactions" ("gateway", "externalTransactionId")
      WHERE "type" = 'renewal' AND "externalTransactionId" IS NOT NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "ux_payment_transactions_gateway_renewal_charge"`);
  }
}
