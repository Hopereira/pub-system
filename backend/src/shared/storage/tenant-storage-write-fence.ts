import { EntityManager } from 'typeorm';

/**
 * Serializes tenant-scoped storage writes with hard deletion. Call only inside
 * a transaction so PostgreSQL releases the advisory lock at transaction end.
 */
export async function acquireTenantStorageWriteFence(
  manager: EntityManager,
  tenantId: string,
  assertTenantExists = true,
): Promise<void> {
  if (!tenantId || tenantId.includes('/') || tenantId.includes('..')) {
    throw new Error('Tenant inválido para gravação de storage.');
  }

  await manager.query(
    'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
    [tenantId],
  );
  await manager.query(
    "SELECT set_config('app.current_tenant_id', $1, true)",
    [tenantId],
  );

  if (assertTenantExists) {
    await assertTenantStorageWriteAllowed(manager, tenantId);
  }
}

/** Row-lock check waits for an in-flight tenant DELETE if the advisory-lock
 * connection was lost while GCS was still completing an upload. */
export async function assertTenantStorageWriteAllowed(
  manager: EntityManager,
  tenantId: string,
): Promise<void> {
  const tenants = await manager.query(
    'SELECT id FROM tenants WHERE id = $1 FOR KEY SHARE',
    [tenantId],
  );
  if (tenants.length !== 1 || tenants[0]?.id !== tenantId) {
    throw new Error('Tenant inexistente para gravação de storage.');
  }
}
