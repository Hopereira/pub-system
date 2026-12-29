import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTenantBackupScheduleState1798500000003 implements MigrationInterface {
  name = 'CreateTenantBackupScheduleState1798500000003';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS public.tenant_backup_schedule_state (
      tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
      last_attempt_at timestamptz NULL,
      next_scheduled_at timestamptz NOT NULL DEFAULT now(),
      execution_status varchar(16) NOT NULL DEFAULT 'IDLE' CHECK (execution_status IN ('IDLE','RUNNING','READY','FAILED','UNCONFIGURED')),
      last_error_code varchar(80) NULL,
      claimed_slot_at timestamptz NULL,
      completed_at timestamptz NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_tenant_backup_schedule_due ON public.tenant_backup_schedule_state(next_scheduled_at) WHERE execution_status <> 'RUNNING'`);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS public.tenant_backup_schedule_state');
  }
}
