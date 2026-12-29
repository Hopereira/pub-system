import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTenantRestoreRequests1798500000005 implements MigrationInterface {
  name = 'CreateTenantRestoreRequests1798500000005';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE public.tenant_restore_requests (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
      recovery_point_id uuid NOT NULL REFERENCES public.tenant_recovery_points(id) ON DELETE RESTRICT,
      requested_by_id uuid NOT NULL, reason varchar(1000) NOT NULL,
      status varchar(24) NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED','APPROVED','REJECTED','CANCELLED','RESTORE_FAILED','RESTORED')),
      status_actor_id uuid, status_changed_at timestamptz, result jsonb, history jsonb NOT NULL DEFAULT '[]'::jsonb,
      execution_authorized boolean NOT NULL DEFAULT false CHECK (execution_authorized = false),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT ck_restore_request_reason CHECK (length(trim(reason)) BETWEEN 1 AND 1000)
    )`);
    await q.query('CREATE INDEX idx_tenant_restore_requests_tenant_created ON public.tenant_restore_requests(tenant_id, created_at DESC)');
    await q.query('ALTER TABLE public.tenant_restore_requests ENABLE ROW LEVEL SECURITY');
    await q.query('ALTER TABLE public.tenant_restore_requests FORCE ROW LEVEL SECURITY');
    await q.query(`CREATE POLICY tenant_restore_requests_isolation ON public.tenant_restore_requests USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid) WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)`);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE IF EXISTS public.tenant_restore_requests');
  }
}
