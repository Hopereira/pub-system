import { MigrationInterface, QueryRunner } from 'typeorm';

/** Durable one-shot claim state. Expired claims are ambiguous and must never be replayed automatically. */
export class AddTenantRestoreExecutionClaims1798500000006 implements MigrationInterface {
  name = 'AddTenantRestoreExecutionClaims1798500000006';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE public.tenant_restore_requests DROP CONSTRAINT IF EXISTS tenant_restore_requests_execution_authorized_check');
    await queryRunner.query('ALTER TABLE public.tenant_restore_requests ADD CONSTRAINT ck_restore_request_execution_authorized CHECK (execution_authorized IN (false, true))');
    await queryRunner.query(`ALTER TABLE public.tenant_restore_requests
      ADD COLUMN execution_claim_id uuid,
      ADD COLUMN execution_lease_until timestamptz,
      ADD COLUMN execution_started_at timestamptz,
      ADD COLUMN execution_completed_at timestamptz,
      ADD COLUMN execution_outcome_unknown boolean NOT NULL DEFAULT false,
      ADD COLUMN execution_attempts integer NOT NULL DEFAULT 0 CHECK (execution_attempts >= 0)`);
    await queryRunner.query(`CREATE UNIQUE INDEX uq_tenant_restore_execution_claim
      ON public.tenant_restore_requests(execution_claim_id) WHERE execution_claim_id IS NOT NULL`);
  }

  async down(): Promise<void> {
    // Execution history is retained; rollback must not reopen or replay a restore.
  }
}
