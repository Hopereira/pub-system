import { ExecutionContext, ServiceUnavailableException } from '@nestjs/common';
import { CallHandler } from '@nestjs/common';
import { from, lastValueFrom, of } from 'rxjs';

import { TenantRecoveryMaintenanceCoordinator } from '../tenant-recovery-maintenance-coordinator';
import { TenantRecoveryWriteAdmissionInterceptor } from '../tenant-recovery-write-admission.interceptor';

const TENANT = '11111111-1111-4111-8111-111111111111';

function setup(method: string, tenantId: string | null = TENANT) {
  const request = { method, tenant: tenantId ? { id: tenantId } : undefined };
  const context = {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => request }),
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
});
