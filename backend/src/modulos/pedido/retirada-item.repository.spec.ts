import { ForbiddenException } from '@nestjs/common';
import { RetiradaItemRepository } from './retirada-item.repository';

const tenantA = '11111111-1111-4111-8111-111111111111';

describe('RetiradaItemRepository', () => {
  it('holds shared write admission and sets tenant context on the transaction manager used for save', async () => {
    const events: string[] = [];
    const saved = { id: 'retirada-1', tenantId: tenantA };
    const manager = {
      query: jest.fn(async (sql: string, values: unknown[]) => { events.push('context'); return [sql, values]; }),
      getRepository: jest.fn(() => ({ save: jest.fn(async () => { events.push('save'); return saved; }) })),
    };
    const dataSource = { transaction: jest.fn(async (work: (manager: any) => Promise<any>) => { events.push('transaction'); return work(manager); }) };
    const lease = { release: jest.fn(async () => { events.push('release'); }) };
    const coordinator = { acquireWriteAdmission: jest.fn(async () => { events.push('admission'); return lease; }) };
    const repository = new RetiradaItemRepository(
      { create: jest.fn((value) => value) } as any,
      dataSource as any,
      coordinator as any,
      { hasTenant: () => true, getTenantId: () => tenantA } as any,
      undefined,
    );

    await expect(repository.save({ tenantId: tenantA, itemPedidoId: 'item-1' } as any)).resolves.toBe(saved);

    expect(coordinator.acquireWriteAdmission).toHaveBeenCalledWith(tenantA);
    expect(events).toEqual(['admission', 'transaction', 'context', 'save', 'release']);
    expect(manager.query).toHaveBeenCalledWith("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
  });

  it('rejects a row whose tenant differs from the authenticated tenant before admission', async () => {
    const coordinator = { acquireWriteAdmission: jest.fn() };
    const repository = new RetiradaItemRepository(
      {} as any,
      {} as any,
      coordinator as any,
      { hasTenant: () => true, getTenantId: () => tenantA } as any,
      undefined,
    );

    await expect(repository.save({ tenantId: '22222222-2222-4222-8222-222222222222' } as any))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(coordinator.acquireWriteAdmission).not.toHaveBeenCalled();
  });
});
