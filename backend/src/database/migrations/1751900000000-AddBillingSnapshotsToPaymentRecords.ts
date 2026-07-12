import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds immutable commercial/financial snapshots to billing records.
 *
 * Historical rows are intentionally left with NULL snapshot fields. Do not
 * backfill from the current plans catalog, because that would rewrite history
 * with potentially different commercial data.
 */
export class AddBillingSnapshotsToPaymentRecords1751900000000 implements MigrationInterface {
  name = 'AddBillingSnapshotsToPaymentRecords1751900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "payment_transactions"
      ADD COLUMN IF NOT EXISTS "planIdSnapshot" uuid,
      ADD COLUMN IF NOT EXISTS "planCodeSnapshot" character varying(50),
      ADD COLUMN IF NOT EXISTS "planNameSnapshot" character varying(100),
      ADD COLUMN IF NOT EXISTS "billingCycleSnapshot" character varying(16),
      ADD COLUMN IF NOT EXISTS "unitAmountSnapshot" decimal(10,2),
      ADD COLUMN IF NOT EXISTS "currencySnapshot" character varying,
      ADD COLUMN IF NOT EXISTS "catalogUpdatedAtSnapshot" timestamp
    `);

    await queryRunner.query(`
      ALTER TABLE "subscriptions"
      ADD COLUMN IF NOT EXISTS "planIdSnapshot" uuid,
      ADD COLUMN IF NOT EXISTS "planCodeSnapshot" character varying(50),
      ADD COLUMN IF NOT EXISTS "planNameSnapshot" character varying(100),
      ADD COLUMN IF NOT EXISTS "billingCycleSnapshot" character varying(16),
      ADD COLUMN IF NOT EXISTS "unitAmountSnapshot" decimal(10,2),
      ADD COLUMN IF NOT EXISTS "currencySnapshot" character varying,
      ADD COLUMN IF NOT EXISTS "catalogUpdatedAtSnapshot" timestamp
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "subscriptions"
      DROP COLUMN IF EXISTS "catalogUpdatedAtSnapshot",
      DROP COLUMN IF EXISTS "currencySnapshot",
      DROP COLUMN IF EXISTS "unitAmountSnapshot",
      DROP COLUMN IF EXISTS "billingCycleSnapshot",
      DROP COLUMN IF EXISTS "planNameSnapshot",
      DROP COLUMN IF EXISTS "planCodeSnapshot",
      DROP COLUMN IF EXISTS "planIdSnapshot"
    `);

    await queryRunner.query(`
      ALTER TABLE "payment_transactions"
      DROP COLUMN IF EXISTS "catalogUpdatedAtSnapshot",
      DROP COLUMN IF EXISTS "currencySnapshot",
      DROP COLUMN IF EXISTS "unitAmountSnapshot",
      DROP COLUMN IF EXISTS "billingCycleSnapshot",
      DROP COLUMN IF EXISTS "planNameSnapshot",
      DROP COLUMN IF EXISTS "planCodeSnapshot",
      DROP COLUMN IF EXISTS "planIdSnapshot"
    `);
  }
}
