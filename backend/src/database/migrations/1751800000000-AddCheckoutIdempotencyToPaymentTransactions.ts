import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Persisted checkout idempotency for SaaS billing.
 *
 * Uses non-concurrent indexes because the local migration runner wraps migrations
 * normally. On large production tables, schedule this migration in a maintenance
 * window or adapt the runner to create these indexes concurrently.
 */
export class AddCheckoutIdempotencyToPaymentTransactions1751800000000 implements MigrationInterface {
  name = 'AddCheckoutIdempotencyToPaymentTransactions1751800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payment_transactions"
      ADD COLUMN IF NOT EXISTS "clientIdempotencyKey" character varying(128),
      ADD COLUMN IF NOT EXISTS "idempotencyRequestHash" character varying(64),
      ADD COLUMN IF NOT EXISTS "checkoutIntentHash" character varying(64),
      ADD COLUMN IF NOT EXISTS "checkoutCreationToken" uuid,
      ADD COLUMN IF NOT EXISTS "checkoutCreationStartedAt" timestamptz,
      ADD COLUMN IF NOT EXISTS "checkoutCreationState" character varying(16)
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "ux_payment_transactions_client_idempotency"
      ON "payment_transactions" ("tenantId", "clientIdempotencyKey")
      WHERE "clientIdempotencyKey" IS NOT NULL
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "ux_payment_transactions_active_upgrade_per_tenant"
      ON "payment_transactions" ("tenantId")
      WHERE "type" = 'upgrade'
        AND "status" IN ('pending', 'in_process')
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_payment_transactions_checkout_intent_hash"
      ON "payment_transactions" ("tenantId", "checkoutIntentHash")
      WHERE "checkoutIntentHash" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_payment_transactions_checkout_intent_hash"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "ux_payment_transactions_active_upgrade_per_tenant"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "ux_payment_transactions_client_idempotency"`);
    await queryRunner.query(`
      ALTER TABLE "payment_transactions"
      DROP COLUMN IF EXISTS "checkoutCreationState",
      DROP COLUMN IF EXISTS "checkoutCreationStartedAt",
      DROP COLUMN IF EXISTS "checkoutCreationToken",
      DROP COLUMN IF EXISTS "checkoutIntentHash",
      DROP COLUMN IF EXISTS "idempotencyRequestHash",
      DROP COLUMN IF EXISTS "clientIdempotencyKey"
    `);
  }
}
