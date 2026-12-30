import { ExecutionContext, ServiceUnavailableException } from '@nestjs/common';
import { CallHandler } from '@nestjs/common';
import { from, lastValueFrom, of } from 'rxjs';

import { TenantRecoveryMaintenanceCoordinator } from '../tenant-recovery-maintenance-coordinator';
import { TenantRecoveryWriteAdmissionInterceptor } from '../tenant-recovery-write-admission.interceptor';
import { TenantRestoreRequestController } from '../tenant-restore-request.controller';
import { TenantRestoreRequestService } from '../tenant-restore-request.service';

const TENANT = '11111111-1111-4111-8111-111111111111';

function setup(method: string, tenantId: string | null = TENANT, handler?: object) {
  const request = { method, tenant: tenantId ? { id: tenantId } : undefined };
  const context = {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => handler,
    getClass: () => handler ? TenantRestoreRequestController : undefined,
  } as unknown as ExecutionContext;
  const lease = { release: jest.fn().mockResolvedValue(undefined) };
  const maintenance = { acquireWriteAdmission: jest.fn().mockResolvedValue(lease) } as unknown as TenantRecoveryMaintenanceCoordinator & {
    acquireWriteAdmission: jest.Mock;
  };
  const tenantContext = { hasTenant: () => false };
  const interceptor = new TenantRecoveryWriteAdmissionInterceptor(tenantContext as never, maintenance);
  return { interceptor, context, maintenance, lease };
}

describe('TenantRecoveryWriteAdmissionInterceptor', () => {
  it('skips reads and writes without a resolved tenant', async () => {
    const read = setup('GET');
    const tenantlessWrite = setup('POST', null);
    const next = { handle: () => of('unchanged') } as CallHandler;

    await expect(lastValueFrom(read.interceptor.intercept(read.context, next))).resolves.toBe('unchanged');
    await expect(lastValueFrom(tenantlessWrite.interceptor.intercept(tenantlessWrite.context, next))).resolves.toBe('unchanged');
    expect(read.maintenance.acquireWriteAdmission).not.toHaveBeenCalled();
    expect(tenantlessWrite.maintenance.acquireWriteAdmission).not.toHaveBeenCalled();
  });

  it('holds the lease until asynchronous handler work settles after client unsubscribe', async () => {
    const harness = setup('PATCH');
    let finish!: (value: string) => void;
    const handlerWork = new Promise<string>((resolve) => { finish = resolve; });
    const next = { handle: () => from(handlerWork) } as CallHandler;
    const subscription = harness.interceptor.intercept(harness.context, next).subscribe();
    await Promise.resolve();
    expect(harness.maintenance.acquireWriteAdmission).toHaveBeenCalledWith(TENANT);

    subscription.unsubscribe();
    expect(harness.lease.release).not.toHaveBeenCalled();
    finish('done');
    await new Promise((resolve) => setImmediate(resolve));

    expect(harness.lease.release).toHaveBeenCalledTimes(1);
  });

  it('fails closed when lease acquisition is unavailable', async () => {
    const harness = setup('DELETE');
    harness.maintenance.acquireWriteAdmission.mockRejectedValueOnce(new Error('pool unavailable'));

    await expect(lastValueFrom(harness.interceptor.intercept(harness.context, { handle: () => of(undefined) } as CallHandler)))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(harness.lease.release).not.toHaveBeenCalled();
  });

  it('does not hold a shared tenant lease while approved restore execution acquires its exclusive fence', async () => {
    const route = TenantRestoreRequestController.prototype.transition;
    const harness = setup('PATCH', TENANT, route);
    const exclusiveFence = jest.fn().mockResolvedValue({ release: jest.fn().mockResolvedValue(undefined) });
    (harness.maintenance as any).acquireExclusiveRestoreFence = exclusiveFence;
    const old = {
      enabled: process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED,
      role: process.env.TENANT_RECOVERY_RESTORE_DB_ROLE,
      user: process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME,
      password: process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD,
    };
    process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED = 'true';
    process.env.TENANT_RECOVERY_RESTORE_DB_ROLE = 'restore_role';
    process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME = 'restore_role';
    process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD = 'configured';
    const query = jest.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'request-id', status: 'REQUESTED' }])
      .mockResolvedValueOnce([{ id: 'request-id', status: 'APPROVED', execution_authorized: true }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ execution_claim_id: '22222222-2222-4222-8222-222222222222', recovery_point_id: 'point-id', reason: 'request', status_actor_id: 'admin-id', execution_actor_email: 'admin@example.test' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    const db = { transaction: (fn: (m: { query: jest.Mock }) => unknown) => fn({ query }) };
    const executor = { execute: jest.fn(async () => {
      await exclusiveFence();
      return { operationId: 'restore-op' };
    }) };
    const points = { getCurrentSchemaVersion: jest.fn().mockResolvedValue('schema-v1') };
    const readiness = { isReady: () => true };
    const requests = new TenantRestoreRequestService(db as any, executor as any, points as any, readiness as any);
    const controller = new TenantRestoreRequestController(requests as never);
    const next = { handle: () => from(controller.transition(TENANT, 'request-id', { status: 'APPROVED' }, { sub: 'admin-id', email: 'admin@example.test' })) } as CallHandler;
    try {
      await expect(lastValueFrom(harness.interceptor.intercept(harness.context, next))).resolves.toEqual({ operationId: 'restore-op' });
      expect(harness.maintenance.acquireWriteAdmission).not.toHaveBeenCalled();
      expect(exclusiveFence).toHaveBeenCalledTimes(1);
      expect(executor.execute).toHaveBeenCalledWith(expect.objectContaining({ tenantId: TENANT, actor: { id: 'admin-id', email: 'admin@example.test', cargo: 'SUPER_ADMIN' } }));
    } finally {
      for (const [key, value] of Object.entries({ TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED: old.enabled, TENANT_RECOVERY_RESTORE_DB_ROLE: old.role, TENANT_RECOVERY_RESTORE_DB_USERNAME: old.user, TENANT_RECOVERY_RESTORE_DB_PASSWORD: old.password })) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });
});
