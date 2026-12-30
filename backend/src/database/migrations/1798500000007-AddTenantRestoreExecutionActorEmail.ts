import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTenantRestoreExecutionActorEmail1798500000007 implements MigrationInterface {
  name = 'AddTenantRestoreExecutionActorEmail1798500000007';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE public.tenant_restore_requests ADD COLUMN execution_actor_email varchar(320)');
  }
  async down(): Promise<void> { /* retain audit identity */ }
}
