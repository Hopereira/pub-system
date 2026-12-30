import { BadRequestException, NotFoundException } from '@nestjs/common';
import { TenantRestoreRequestService } from '../tenant-restore-request.service';
import { RestoreRequestTransitionDto } from '../tenant-restore-request.controller';
import { validate } from 'class-validator';

function serviceWith(query: jest.Mock) {
  const db = { transaction: (fn: (m: { query: jest.Mock }) => unknown) => fn({ query }) };
  return new TenantRestoreRequestService(db as any);
}

describe('TenantRestoreRequestService', () => {
  it('persists request only for enabled plan and tenant-owned READY point', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce([]) // set tenant context
      .mockResolvedValueOnce([{ policy: { restoreRequestEnabled: true } }])
      .mockResolvedValueOnce([{ id: 'point' }])
      .mockResolvedValueOnce([{ id: 'request', execution_authorized: false }]);
    const result = await serviceWith(query).create('tenant', 'point', 'actor', 'customer request');
    expect(result.execution_authorized).toBe(false);
    expect(query.mock.calls[2][0]).toContain("state='READY'");
    expect(query.mock.calls[3][0]).toContain('INSERT INTO public.tenant_restore_requests');
  });

  it('fails closed when plan disallows restore requests', async () => {
    const query = jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ policy: { restoreRequestEnabled: false } }]);
    await expect(serviceWith(query).create('tenant', 'point', 'actor', 'reason')).rejects.toBeInstanceOf(BadRequestException);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('rejects cross-tenant or non-ready recovery points', async () => {
    const query = jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ policy: { restoreRequestEnabled: true } }]).mockResolvedValueOnce([]);
    await expect(serviceWith(query).create('tenant', 'other-point', 'actor', 'reason')).rejects.toBeInstanceOf(BadRequestException);
    expect(query).toHaveBeenCalledTimes(3);
  });

  it('records actor/result history and rejects invalid state transitions', async () => {
    const query = jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'r', status: 'REQUESTED' }]).mockResolvedValueOnce([{ id: 'r', status: 'APPROVED' }]);
    const result = await serviceWith(query).transition('tenant', 'r', 'APPROVED', 'actor', { note: 'reviewed' });
    expect(result.status).toBe('APPROVED');
    expect(query.mock.calls[2][0]).toContain('history=history||');
    const invalid = jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'r', status: 'APPROVED' }]);
    await expect(serviceWith(invalid).transition('tenant', 'r', 'REQUESTED', 'actor')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns not found for another tenant request', async () => {
    const query = jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    await expect(serviceWith(query).transition('tenant', 'r', 'APPROVED', 'actor')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects unknown status and result fields via runtime DTO validation', async () => {
    const invalid = Object.assign(new RestoreRequestTransitionDto(), { status: 'RESTORE_NOW', result: { code: 'SECRET', token: 'nope' } });
    const errors = await validate(invalid, { whitelist: true, forbidNonWhitelisted: true });
    expect(errors.length).toBeGreaterThan(0);
  });
});
