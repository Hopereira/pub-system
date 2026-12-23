import { ExecutionContext, ServiceUnavailableException } from '@nestjs/common';

import { TenantRecoveryMaintenanceCoordinator } from '../tenant-recovery-maintenance-coordinator';
import { TenantRecoveryWriteAdmissionGuard } from '../tenant-recovery-write-admission.guard';

const TENANT = '11111111-1111-4111-8111-111111111111';

function setup(method: string, tenantId: string | null = TENANT) {
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const response = {
    once: jest.fn((event: string, listener: (...args: unknown[]) => void) => listeners.set(event, listener)),
    removeListener: jest.fn((event: string) => listeners.delete(event)),
    finish: () => listeners.get('finish')?.(),
    close: () => listeners.get('close')?.(),
  };
  const request = { method, tenant: tenantId ? { id: tenantId } : undefined };
  const context = {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
  } as unknown as ExecutionContext;
  const lease = { release: jest.fn().mockResolvedValue(undefined) };
  const maintenance = { acquireWriteAdmission: jest.fn().mockResolvedValue(lease) } as unknown as TenantRecoveryMaintenanceCoordinator & {
    acquireWriteAdmission: jest.Mock;
  };
  const tenantContext = { hasTenant: () => false };
  return { guard: new TenantRecoveryWriteAdmissionGuard(tenantContext as never, maintenance), context, maintenance, lease, response };
}

describe('TenantRecoveryWriteAdmissionGuard', () => {
  it('skips reads and writes without a resolved tenant', async () => {
    const read = setup('GET');
    const tenantlessWrite = setup('POST', null);

    await expect(read.guard.canActivate(read.context)).resolves.toBe(true);
    await expect(tenantlessWrite.guard.canActivate(tenantlessWrite.context)).resolves.toBe(true);
    expect(read.maintenance.acquireWriteAdmission).not.toHaveBeenCalled();
    expect(tenantlessWrite.maintenance.acquireWriteAdmission).not.toHaveBeenCalled();
  });

  it('holds one lease through the response and releases once on finish or close', async () => {
    const harness = setup('PATCH');
    await expect(harness.guard.canActivate(harness.context)).resolves.toBe(true);
    expect(harness.maintenance.acquireWriteAdmission).toHaveBeenCalledWith(TENANT);

    harness.response.finish();
    harness.response.close();
    await Promise.resolve();

    expect(harness.lease.release).toHaveBeenCalledTimes(1);
  });

  it('fails closed when lease acquisition is unavailable', async () => {
    const harness = setup('DELETE');
    harness.maintenance.acquireWriteAdmission.mockRejectedValueOnce(new Error('pool unavailable'));

    await expect(harness.guard.canActivate(harness.context)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(harness.response.once).not.toHaveBeenCalled();
  });
});
