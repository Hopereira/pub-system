import { acquireTenantStorageWriteFence } from './tenant-storage-write-fence';

describe('acquireTenantStorageWriteFence', () => {
  it('takes the transaction advisory lock, binds tenant context, and fails closed for a deleted tenant', async () => {
    const manager = {
      query: jest.fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]),
    };

    await expect(acquireTenantStorageWriteFence(manager as any, 'tenant-1'))
      .rejects.toThrow('Tenant inexistente');

    expect(manager.query.mock.calls).toEqual([
      ['SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['tenant-1']],
      ["SELECT set_config('app.current_tenant_id', $1, true)", ['tenant-1']],
      ['SELECT id FROM tenants WHERE id = $1 FOR KEY SHARE', ['tenant-1']],
    ]);
  });

  it('rejects an invalid tenant identifier before querying PostgreSQL', async () => {
    const manager = { query: jest.fn() };
    await expect(acquireTenantStorageWriteFence(manager as any, '../other'))
      .rejects.toThrow('Tenant inválido');
    expect(manager.query).not.toHaveBeenCalled();
  });
});
