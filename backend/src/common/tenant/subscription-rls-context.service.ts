import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

export type SubscriptionRlsScope = 'tenant' | 'super_admin' | 'webhook' | 'scheduler';

/**
 * Runs subscription-table access with an explicit PostgreSQL transaction-local
 * scope. The database policy intentionally denies access when no scope is set.
 */
@Injectable()
export class SubscriptionRlsContextService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  withTenant<T>(tenantId: string, work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.dataSource.transaction((manager) => this.withTenantManager(manager, tenantId, work));
  }

  withSuperAdmin<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.dataSource.transaction((manager) => this.withSuperAdminManager(manager, work));
  }

  withScheduler<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.dataSource.transaction((manager) => this.withSchedulerManager(manager, work));
  }

  withWebhookSubscription<T>(
    externalSubscriptionId: string,
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return this.dataSource.transaction((manager) =>
      this.withWebhookSubscriptionManager(manager, externalSubscriptionId, work),
    );
  }

  async withTenantManager<T>(
    manager: EntityManager,
    tenantId: string,
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    if (!tenantId || tenantId.length > 128) {
      throw new InternalServerErrorException('Tenant context is required for subscription access.');
    }
    await this.assertTransaction(manager);
    await this.clearContext(manager);
    await manager.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
    await manager.query("SELECT set_config('app.subscription_scope', 'tenant', true)");
    return work(manager);
  }

  async withSuperAdminManager<T>(
    manager: EntityManager,
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    await this.assertTransaction(manager);
    await this.clearContext(manager);
    await manager.query("SELECT set_config('app.subscription_scope', 'super_admin', true)");
    return work(manager);
  }

  async withSchedulerManager<T>(
    manager: EntityManager,
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    await this.assertTransaction(manager);
    await this.clearContext(manager);
    await manager.query("SELECT set_config('app.subscription_scope', 'scheduler', true)");
    return work(manager);
  }

  async withWebhookSubscriptionManager<T>(
    manager: EntityManager,
    externalSubscriptionId: string,
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    if (!externalSubscriptionId || externalSubscriptionId.length > 256) {
      throw new InternalServerErrorException('Verified webhook subscription context is required.');
    }
    await this.assertTransaction(manager);
    await this.clearContext(manager);
    await manager.query(
      "SELECT set_config('app.webhook_subscription_id', $1, true)",
      [externalSubscriptionId],
    );
    await manager.query("SELECT set_config('app.subscription_scope', 'webhook', true)");
    return work(manager);
  }

  private async clearContext(manager: EntityManager): Promise<void> {
    await manager.query(`
      SELECT
        set_config('app.current_tenant_id', '', true),
        set_config('app.subscription_scope', '', true),
        set_config('app.webhook_subscription_id', '', true)
    `);
  }

  private async assertTransaction(manager: EntityManager): Promise<void> {
    if (!manager.queryRunner?.isTransactionActive) {
      throw new InternalServerErrorException('Subscription RLS context requires an active transaction.');
    }
  }
}
