import { InternalServerErrorException } from '@nestjs/common';
import { SubscriptionRlsContextService } from './subscription-rls-context.service';

function createContext() {
  const manager = { queryRunner: { isTransactionActive: true }, query: jest.fn().mockResolvedValue([]) };
  const dataSource = { transaction: jest.fn(async (work: (manager: any) => Promise<any>) => work(manager)) };
  return { context: new SubscriptionRlsContextService(dataSource as any), dataSource, manager };
}

describe('SubscriptionRlsContextService', () => {
  it('binds a tenant scope transaction-locally and clears other capabilities first', async () => {
    const { context, dataSource, manager } = createContext();
    const result = await context.withTenant('tenant-a', async (scoped) => scoped);

    expect(result).toBe(manager);
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(manager.query).toHaveBeenNthCalledWith(1, expect.stringContaining("set_config('app.current_tenant_id', '', true)"));
    expect(manager.query).toHaveBeenCalledWith("SELECT set_config('app.current_tenant_id', $1, true)", ['tenant-a']);
    expect(manager.query).toHaveBeenCalledWith("SELECT set_config('app.subscription_scope', 'tenant', true)");
  });

  it('sets separate explicit super-admin, scheduler, and verified-webhook scopes', async () => {
    const admin = createContext();
    await admin.context.withSuperAdmin(async () => undefined);
    expect(admin.manager.query).toHaveBeenCalledWith("SELECT set_config('app.subscription_scope', 'super_admin', true)");

    const scheduler = createContext();
    await scheduler.context.withScheduler(async () => undefined);
    expect(scheduler.manager.query).toHaveBeenCalledWith("SELECT set_config('app.subscription_scope', 'scheduler', true)");

    const webhook = createContext();
    await webhook.context.withWebhookSubscription('external-sub-1', async () => undefined);
    expect(webhook.manager.query).toHaveBeenCalledWith(
      "SELECT set_config('app.webhook_subscription_id', $1, true)",
      ['external-sub-1'],
    );
    expect(webhook.manager.query).toHaveBeenCalledWith("SELECT set_config('app.subscription_scope', 'webhook', true)");
  });

  it('fails closed when a context is empty or does not have an active transaction', async () => {
    const { context } = createContext();
    await expect(context.withTenant('', async () => undefined)).rejects.toBeInstanceOf(InternalServerErrorException);
    await expect(context.withWebhookSubscription('', async () => undefined)).rejects.toBeInstanceOf(InternalServerErrorException);
    await expect(context.withTenantManager(
      { queryRunner: { isTransactionActive: false }, query: jest.fn() } as any,
      'tenant-a',
      async () => undefined,
    )).rejects.toBeInstanceOf(InternalServerErrorException);
  });
});
