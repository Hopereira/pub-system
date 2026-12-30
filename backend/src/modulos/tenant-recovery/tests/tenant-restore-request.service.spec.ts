import { BadRequestException, NotFoundException } from '@nestjs/common';
import { TenantRestoreRequestService } from '../tenant-restore-request.service';
import { RestoreRequestTransitionDto, TenantRestoreRequestController } from '../tenant-restore-request.controller';
import { validate } from 'class-validator';

function serviceWith(query: jest.Mock, restoreExecutor?: any, points?: any, runtimeReadiness?: any) {
  const db = { transaction: (fn: (m: { query: jest.Mock }) => unknown) => fn({ query }) };
  return new TenantRestoreRequestService(db as any, restoreExecutor, points, runtimeReadiness);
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

  it('keeps execution explicitly disabled by default', () => {
    const old = process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED;
    delete process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED;
    try {
      expect(serviceWith(jest.fn()).executionStatus()).toEqual({ enabled: false, status: 'DISABLED', reason: expect.any(String) });
    } finally {
      if (old === undefined) delete process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED;
      else process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED = old;
    }
  });

  it('claims only an approved authorized row once under tenant RLS and returns the durable claim id', async () => {
    const old = { enabled: process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED, role: process.env.TENANT_RECOVERY_RESTORE_DB_ROLE, user: process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME, password: process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD };
    process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED = 'true';
    process.env.TENANT_RECOVERY_RESTORE_DB_ROLE = 'restore_role';
    process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME = 'restore_role';
    process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD = 'configured';
    try {
      const claim = { execution_claim_id: 'claim-id', status_actor_id: 'approver', execution_actor_email: 'admin@example.test' };
      const query = jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([claim]);
      const service = serviceWith(query, {} as any, {} as any, { isReady: () => true });
      await expect(service.claimNext('tenant-id', 'request-id')).resolves.toEqual(claim);
      const sql = String(query.mock.calls[1][0]);
      expect(query.mock.calls[0][1]).toEqual(['tenant-id']);
      expect(sql).toContain("status='APPROVED' AND execution_authorized=true");
      expect(sql).toContain('execution_claim_id IS NULL AND execution_outcome_unknown=false');
      expect(sql).toContain('SKIP LOCKED');
      expect(sql).toContain('nullif(btrim(execution_actor_email)');
      expect(sql).toContain('RETURNING r.execution_claim_id::text');
    } finally {
      for (const [key, value] of Object.entries({ TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED: old.enabled, TENANT_RECOVERY_RESTORE_DB_ROLE: old.role, TENANT_RECOVERY_RESTORE_DB_USERNAME: old.user, TENANT_RECOVERY_RESTORE_DB_PASSWORD: old.password })) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });

  it('executes through the existing executor and persists RESTORED under the matching claim', async () => {
    const old = { enabled: process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED, role: process.env.TENANT_RECOVERY_RESTORE_DB_ROLE, user: process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME, password: process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD };
    process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED = 'true';
    process.env.TENANT_RECOVERY_RESTORE_DB_ROLE = 'restore_role';
    process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME = 'restore_role';
    process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD = 'configured';
    try {
      const restoreResult = { operationId: 'operation' };
      const executor = { execute: jest.fn().mockResolvedValue(restoreResult) };
      const points = { getCurrentSchemaVersion: jest.fn().mockResolvedValue('schema-v1') };
      const query = jest.fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ execution_claim_id: '11111111-1111-4111-8111-111111111111', recovery_point_id: 'point', reason: 'owner request', status_actor_id: 'approver', execution_actor_email: 'admin@example.test' }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]);
      const service = serviceWith(query, executor as any, points as any, { isReady: () => true });
      await expect(service.executeApprovedRequest('tenant', 'request')).resolves.toEqual(restoreResult);
      expect(executor.execute).toHaveBeenCalledWith(expect.objectContaining({
        expectedSchemaVersion: 'schema-v1',
        actor: { id: 'approver', email: 'admin@example.test', cargo: 'SUPER_ADMIN' },
      }));
      expect(String(query.mock.calls[3][0])).toContain("status='RESTORED'");
      expect(String(query.mock.calls[3][0])).toContain('execution_claim_id=$4::uuid');
    } finally {
      for (const [key, value] of Object.entries({ TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED: old.enabled, TENANT_RECOVERY_RESTORE_DB_ROLE: old.role, TENANT_RECOVERY_RESTORE_DB_USERNAME: old.user, TENANT_RECOVERY_RESTORE_DB_PASSWORD: old.password })) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });

  it('records lost-process claims as outcome unknown on tenant-scoped polling and never makes them claimable', async () => {
    const query = jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([{ execution_outcome_unknown: true }]);
    const result = await serviceWith(query).status('tenant-id', 'request-id');
    expect((result.request as any).execution_outcome_unknown).toBe(true);
    expect(query.mock.calls[0][1]).toEqual(['tenant-id']);
    expect(query.mock.calls[1][1]).toEqual(['tenant-id', 'request-id']);
    expect(String(query.mock.calls[1][0])).toContain('execution_lease_until < now()');
    expect(String(query.mock.calls[1][0])).toContain('tenant_id=$1::uuid AND id=$2::uuid');
  });

  it('persists executor failures and leaves ambiguous outcomes terminal', async () => {
    const old = { enabled: process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED, role: process.env.TENANT_RECOVERY_RESTORE_DB_ROLE, user: process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME, password: process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD };
    process.env.TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED = 'true';
    process.env.TENANT_RECOVERY_RESTORE_DB_ROLE = 'restore_role';
    process.env.TENANT_RECOVERY_RESTORE_DB_USERNAME = 'restore_role';
    process.env.TENANT_RECOVERY_RESTORE_DB_PASSWORD = 'configured';
    try {
      const failure: any = new Error('ambiguous');
      failure.code = 'RESTORE_OUTCOME_UNKNOWN';
      const query = jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([
        { execution_claim_id: '11111111-1111-4111-8111-111111111111', recovery_point_id: 'point', reason: 'owner request', status_actor_id: 'approver', execution_actor_email: 'admin@example.test' },
      ]).mockResolvedValueOnce([]).mockResolvedValueOnce([]);
      const service = serviceWith(query, { execute: jest.fn().mockRejectedValue(failure) }, { getCurrentSchemaVersion: jest.fn().mockResolvedValue('schema-v1') }, { isReady: () => true });
      await expect(service.executeApprovedRequest('tenant', 'request')).rejects.toBe(failure);
      const sql = String(query.mock.calls[3][0]);
      expect(sql).toContain('execution_outcome_unknown=$4');
      expect(sql).toContain('execution_claim_id=$3::uuid');
      expect(query.mock.calls[3][1][3]).toBe(true);
    } finally {
      for (const [key, value] of Object.entries({ TENANT_RECOVERY_RESTORE_EXECUTION_ENABLED: old.enabled, TENANT_RECOVERY_RESTORE_DB_ROLE: old.role, TENANT_RECOVERY_RESTORE_DB_USERNAME: old.user, TENANT_RECOVERY_RESTORE_DB_PASSWORD: old.password })) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });

  it('starts execution after the authenticated SUPER_ADMIN approval is persisted', async () => {
    const requests = {
      transition: jest.fn().mockResolvedValue({ status: 'APPROVED', execution_authorized: true }),
      executeApprovedRequest: jest.fn().mockResolvedValue({ operationId: 'operation' }),
    };
    const controller = new TenantRestoreRequestController(requests as any);
    await expect(controller.transition('tenant-id', 'request-id', { status: 'APPROVED' } as any,
      { sub: 'authenticated-approver', email: 'admin@example.test' })).resolves.toEqual({ operationId: 'operation' });
    expect(requests.transition).toHaveBeenCalledWith('tenant-id', 'request-id', 'APPROVED', 'authenticated-approver', undefined, 'admin@example.test');
    expect(requests.executeApprovedRequest).toHaveBeenCalledWith('tenant-id', 'request-id');
  });
});
