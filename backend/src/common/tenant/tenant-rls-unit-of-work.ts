import { DataSource, EntityManager, QueryRunner } from 'typeorm';
import { createTenantId } from './tenant.types';

/**
 * A tenant-only RLS unit of work. The tenant ID must already have been
 * resolved and authorized by the request/worker boundary before this helper
 * is called. It deliberately has no implicit SUPER_ADMIN, public, or system
 * scope: those paths need their own verified authorization contracts.
 */
export async function withTenantRlsTransaction<T>(
  dataSource: DataSource,
  tenantId: string,
  work: (manager: EntityManager, queryRunner: QueryRunner) => Promise<T>,
): Promise<T> {
  const authorizedTenantId = createTenantId(tenantId);
  const queryRunner = dataSource.createQueryRunner();

  await queryRunner.connect();
  try {
    await queryRunner.startTransaction();
    await queryRunner.query(
      `SELECT set_config('app.current_tenant_id', $1, true)`,
      [authorizedTenantId],
    );

    const result = await work(queryRunner.manager, queryRunner);
    await queryRunner.commitTransaction();
    return result;
  } catch (error) {
    if (queryRunner.isTransactionActive) {
      await queryRunner.rollbackTransaction();
    }
    throw error;
  } finally {
    await queryRunner.release();
  }
}
