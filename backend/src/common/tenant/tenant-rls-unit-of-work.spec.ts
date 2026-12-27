import { DataSource, EntityManager, QueryRunner } from 'typeorm';
import { withTenantRlsTransaction } from './tenant-rls-unit-of-work';

describe('withTenantRlsTransaction', () => {
  const tenantId = '11111111-1111-4111-8111-111111111111';

  function runnerMock() {
    const calls: string[] = [];
    const manager = {} as EntityManager;
    let active = false;
    const runner = {
      manager,
      get isTransactionActive() { return active; },
      connect: jest.fn(async () => { calls.push('connect'); }),
      startTransaction: jest.fn(async () => { calls.push('begin'); active = true; }),
      query: jest.fn(async (sql: string, params?: unknown[]) => {
        calls.push('context');
        expect(sql).toContain("set_config('app.current_tenant_id', $1, true)");
        expect(params).toEqual([tenantId]);
      }),
      commitTransaction: jest.fn(async () => { calls.push('commit'); active = false; }),
      rollbackTransaction: jest.fn(async () => { calls.push('rollback'); active = false; }),
      release: jest.fn(async () => { calls.push('release'); }),
    } as unknown as QueryRunner;
    return { runner, manager, calls };
  }

  it('sets transaction-local tenant context before passing the bound manager to work', async () => {
    const { runner, manager, calls } = runnerMock();
    const dataSource = { createQueryRunner: jest.fn(() => runner) } as unknown as DataSource;
    const work = jest.fn(async (providedManager: EntityManager) => {
      calls.push('work');
      expect(providedManager).toBe(manager);
      return 'ok';
    });

    await expect(withTenantRlsTransaction(dataSource, tenantId, work)).resolves.toBe('ok');
    expect(calls).toEqual(['connect', 'begin', 'context', 'work', 'commit', 'release']);
  });

  it('rolls back and releases when work fails', async () => {
    const { runner, calls } = runnerMock();
    const dataSource = { createQueryRunner: jest.fn(() => runner) } as unknown as DataSource;
    const failure = new Error('synthetic operation failure');

    await expect(withTenantRlsTransaction(dataSource, tenantId, async () => { throw failure; })).rejects.toBe(failure);
    expect(calls).toEqual(['connect', 'begin', 'context', 'rollback', 'release']);
  });

  it('rejects an invalid tenant before acquiring a connection', async () => {
    const dataSource = { createQueryRunner: jest.fn() } as unknown as DataSource;
    await expect(withTenantRlsTransaction(dataSource, 'not-a-uuid', async () => undefined)).rejects.toThrow();
    expect(dataSource.createQueryRunner).not.toHaveBeenCalled();
  });
});
