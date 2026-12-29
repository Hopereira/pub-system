import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddExpiredTenantRecoveryPointState1798500000004 implements MigrationInterface {
  name = 'AddExpiredTenantRecoveryPointState1798500000004';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE public.tenant_recovery_points
      DROP CONSTRAINT IF EXISTS tenant_recovery_points_state_check`);
    await queryRunner.query(`ALTER TABLE public.tenant_recovery_points
      ADD CONSTRAINT ck_tenant_recovery_points_state
      CHECK (state IN ('WRITING', 'READY', 'FAILED', 'EXPIRED'))`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`UPDATE public.tenant_recovery_points SET state = 'FAILED'
      WHERE state = 'EXPIRED'`);
    await queryRunner.query(`ALTER TABLE public.tenant_recovery_points
      DROP CONSTRAINT IF EXISTS ck_tenant_recovery_points_state`);
    await queryRunner.query(`ALTER TABLE public.tenant_recovery_points
      ADD CONSTRAINT tenant_recovery_points_state_check
      CHECK (state IN ('WRITING', 'READY', 'FAILED'))`);
  }
}
