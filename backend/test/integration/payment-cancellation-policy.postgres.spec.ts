import { randomUUID } from 'crypto';
import { DataSource, In } from 'typeorm';
import { Test } from '@nestjs/testing';
import { ScheduleModule, SchedulerRegistry } from '@nestjs/schedule';
import { PaymentService } from '../../src/modulos/payment/payment.service';
import { PaymentConfig, PaymentGateway } from '../../src/modulos/payment/entities/payment-config.entity';
import { BillingCycle, Subscription, SubscriptionStatus } from '../../src/modulos/payment/entities/subscription.entity';
import { PaymentTransaction, TransactionStatus, TransactionType } from '../../src/modulos/payment/entities/payment-transaction.entity';
import { Tenant, TenantPlano } from '../../src/common/tenant/entities/tenant.entity';
import { Plan } from '../../src/modulos/plan/entities/plan.entity';
import { TenantTimelineEvent } from '../../src/modulos/tenant-timeline/entities/tenant-timeline-event.entity';
import { MercadoPagoGateway } from '../../src/modulos/payment/gateways/mercado-pago.gateway';
import { PagSeguroGateway } from '../../src/modulos/payment/gateways/pagseguro.gateway';
import { PicPayGateway } from '../../src/modulos/payment/gateways/picpay.gateway';
import { assertSafeTestDatabase } from '../helpers/assert-safe-test-database';

const enabled = process.env.RUN_OP31_BILLING_CANCELLATION_PG === 'true';
const describePostgres = enabled ? describe : describe.skip;
const entities = [PaymentConfig, Subscription, PaymentTransaction, Tenant, Plan, TenantTimelineEvent];

describePostgres('Op31 cancellation policy (synthetic PostgreSQL)', () => {
  let dataSourceA: DataSource;
  let dataSourceB: DataSource;
  let observer: DataSource;
  let tenants: Tenant[];
  let subscriptions: Subscription[];
  let paymentConfigFixture: { id: string; enabled: boolean } | undefined;
  let previousSignatureRequirement: string | undefined;
  const periodStart = new Date('2026-01-31T10:15:00.000Z');
  const periodEnd = new Date('2026-02-28T10:15:00.000Z');

  function options(connection: 'app' | 'observer' = 'app') {
    const username = connection === 'observer'
      ? process.env.DB_OBSERVER_USER ?? process.env.DB_USER
      : process.env.DB_USER;
    const password = connection === 'observer'
      ? process.env.DB_OBSERVER_PASSWORD ?? process.env.DB_PASSWORD
      : process.env.DB_PASSWORD;
    return {
      type: 'postgres' as const,
      host: process.env.DB_HOST,
      port: Number.parseInt(process.env.DB_PORT ?? '5432', 10),
      username,
      password,
      database: process.env.DB_DATABASE,
      ssl: false,
      logging: false,
      entities,
      synchronize: false,
      migrationsRun: false,
    };
  }

  beforeAll(async () => {
    assertSafeTestDatabase({
      nodeEnv: process.env.NODE_ENV,
      host: process.env.DB_HOST,
      database: process.env.DB_DATABASE,
      databaseUrl: process.env.DATABASE_URL,
    });
    previousSignatureRequirement = process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE;
    process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE = 'false';

    dataSourceA = new DataSource({ ...options(), synchronize: false });
    dataSourceB = new DataSource({ ...options(), synchronize: false });
    observer = new DataSource({ ...options('observer'), synchronize: false });
    await Promise.all([dataSourceA.initialize(), dataSourceB.initialize(), observer.initialize()]);
    await assertRequiredSchema(observer);
    const paymentConfigRepository = observer.getRepository(PaymentConfig);
    const existingPaymentConfig = await paymentConfigRepository.findOne({
      where: { gateway: PaymentGateway.MERCADO_PAGO },
      select: { id: true, enabled: true },
    });
    if (!existingPaymentConfig) throw new Error('Expected migrated synthetic Mercado Pago config is missing.');
    paymentConfigFixture = { id: existingPaymentConfig.id, enabled: existingPaymentConfig.enabled };
    await paymentConfigRepository.update({ id: existingPaymentConfig.id }, { enabled: true });
  });

  beforeEach(async () => {
    const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
    tenants = await observer.getRepository(Tenant).save([
      { nome: `Billing cancel A ${suffix}`, slug: `billing-cancel-a-${suffix}`, plano: TenantPlano.BASIC },
      { nome: `Billing cancel B ${suffix}`, slug: `billing-cancel-b-${suffix}`, plano: TenantPlano.BASIC },
    ]);
    subscriptions = await observer.getRepository(Subscription).save(tenants.map((tenant, index) => ({
      tenantId: tenant.id,
      plano: TenantPlano.BASIC,
      status: SubscriptionStatus.ACTIVE,
      billingCycle: BillingCycle.MONTHLY,
      gateway: PaymentGateway.MERCADO_PAGO,
      price: 59,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      externalSubscriptionId: `synthetic-preapproval-${suffix}-${index}`,
      metadata: { keep: `tenant-${index}` },
    })));
  });

  afterEach(async () => {
    if (subscriptions?.length) {
      await observer.getRepository(PaymentTransaction).delete({ subscriptionId: subscriptions[0].id });
      await observer.getRepository(PaymentTransaction).delete({ subscriptionId: subscriptions[1].id });
      await observer.getRepository(TenantTimelineEvent).delete({ tenantId: tenants[0].id });
      await observer.getRepository(TenantTimelineEvent).delete({ tenantId: tenants[1].id });
      await observer.getRepository(Subscription).delete(subscriptions.map(({ id }) => id));
    }
    if (tenants?.length) await observer.getRepository(Tenant).delete(tenants.map(({ id }) => id));
  });

  afterAll(async () => {
    if (previousSignatureRequirement === undefined) delete process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE;
    else process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE = previousSignatureRequirement;
    if (paymentConfigFixture && observer?.isInitialized) {
      await observer.getRepository(PaymentConfig).update(
        { id: paymentConfigFixture.id },
        { enabled: paymentConfigFixture.enabled },
      );
    }
    await Promise.all([dataSourceA, dataSourceB, observer].map(async (source) => {
      if (source?.isInitialized) await source.destroy();
    }));
  });

  async function assertRequiredSchema(source: DataSource): Promise<void> {
    const tableNames = source.entityMetadatas.map(({ tableName }) => tableName);
    const rows: Array<{ table_name: string; column_name: string }> = await source.query(
      `SELECT table_name, column_name
         FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = ANY($1::text[])`,
      [tableNames],
    );
    const availableColumns = new Set(rows.map(({ table_name, column_name }) => `${table_name}.${column_name}`));
    const missingColumns = source.entityMetadatas.flatMap((metadata) =>
      metadata.columns
        .map(({ databaseName }) => `${metadata.tableName}.${databaseName}`)
        .filter((column) => !availableColumns.has(column)),
    );
    if (missingColumns.length) {
      throw new Error(`Required preinstalled billing schema is incomplete (${missingColumns.length} mapped columns missing).`);
    }

    const indexes: Array<{ is_unique: boolean; is_valid: boolean; columns: string | null; predicate: string | null }> = await source.query(
      `SELECT index_info.indisunique AS is_unique,
              index_info.indisvalid AS is_valid,
              string_agg(attribute.attname::text, ',' ORDER BY index_key.ordinality) AS columns,
              pg_get_expr(index_info.indpred, index_info.indrelid) AS predicate
         FROM pg_index AS index_info
         JOIN pg_class AS index_class ON index_class.oid = index_info.indexrelid
         JOIN pg_namespace AS index_namespace ON index_namespace.oid = index_class.relnamespace
         JOIN LATERAL unnest(index_info.indkey) WITH ORDINALITY AS index_key(attnum, ordinality) ON true
         JOIN pg_attribute AS attribute
           ON attribute.attrelid = index_info.indrelid
          AND attribute.attnum = index_key.attnum
        WHERE index_namespace.nspname = current_schema()
          AND index_class.relname = 'ux_payment_transactions_client_idempotency'
        GROUP BY index_info.indisunique, index_info.indisvalid, index_info.indpred, index_info.indrelid`,
    );
    const index = indexes[0];
    const normalizedPredicate = index?.predicate?.replace(/^\((.*)\)$/, '$1').replace(/\s+/g, ' ').trim();
    if (
      !index?.is_unique
      || !index.is_valid
      || index.columns !== 'tenantId,clientIdempotencyKey'
      || normalizedPredicate !== '"clientIdempotencyKey" IS NOT NULL'
    ) {
      throw new Error('Required preinstalled billing idempotency index is missing or incompatible.');
    }
  }

  it('serializes concurrent duplicate requests and durably keeps cancellation pending with access preserved', async () => {
    const gateway = makeGateway();
    gateway.cancelSubscription.mockResolvedValue({ success: false });
    const firstService = makeService(dataSourceA, gateway);
    const secondService = makeService(dataSourceB, gateway);

    const results = await Promise.all([
      firstService.cancelSubscription(tenants[0].id, 'synthetic request'),
      secondService.cancelSubscription(tenants[0].id, 'synthetic request'),
    ]);

    const persisted = await observer.getRepository(Subscription).findOneByOrFail({ id: subscriptions[0].id });
    const requestedEvents = await observer.getRepository(TenantTimelineEvent).countBy({
      tenantId: tenants[0].id,
      source: 'PAYMENT_CANCELLATION',
      title: 'Cancelamento de assinatura solicitado',
    });
    expect(results.map(({ status }) => status)).toEqual(['cancellation_pending', 'cancellation_pending']);
    expect(gateway.cancelSubscription).toHaveBeenCalledTimes(1);
    expect(persisted.status).toBe(SubscriptionStatus.ACTIVE);
    expect(persisted.currentPeriodEnd).toEqual(periodEnd);
    expect(persisted.metadata).toMatchObject({
      keep: 'tenant-0',
      cancellation: { status: 'pending', attemptCount: 1, lastError: 'provider_rejected' },
    });
    expect(requestedEvents).toBe(1);
    expect(await observer.getRepository(Subscription).findOneByOrFail({ id: subscriptions[1].id })).toMatchObject({
      status: SubscriptionStatus.ACTIVE,
      metadata: { keep: 'tenant-1' },
      currentPeriodEnd: periodEnd,
    });
    expect(await observer.getRepository(PaymentTransaction).count()).toBe(0);
  });

  it('reconciles an approved renewal after a pending cancellation request without losing the ledger or access', async () => {
    const gateway = makeGateway();
    gateway.cancelSubscription.mockResolvedValue({ success: false });
    const service = makeService(dataSourceA, gateway);
    await service.cancelSubscription(tenants[0].id, 'synthetic request');

    gateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'subscription_authorized_payment',
      subscriptionId: subscriptions[0].externalSubscriptionId,
      externalReference: subscriptions[0].id,
      paymentId: 'synthetic-approved-after-cancel-request',
      providerEventId: 'synthetic-approved-event-after-cancel-request',
      status: TransactionStatus.APPROVED,
      rawStatus: 'approved',
      amount: 59,
      billingPeriodStart: '2026-02-28T10:15:00.000Z',
      statusResolution: { kind: 'mapped', rawStatus: 'approved', status: TransactionStatus.APPROVED },
    });
    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {});

    const persisted = await observer.getRepository(Subscription).findOneByOrFail({ id: subscriptions[0].id });
    const ledger = await observer.getRepository(PaymentTransaction).findBy({ subscriptionId: subscriptions[0].id });
    const alerts = service['superAdminAlertService'] as any;
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ status: TransactionStatus.APPROVED, type: TransactionType.RENEWAL, amount: '59.00' });
    expect(persisted.status).toBe(SubscriptionStatus.ACTIVE);
    expect(persisted.currentPeriodStart).toEqual(new Date('2026-02-28T10:15:00.000Z'));
    expect(persisted.currentPeriodEnd).toEqual(new Date('2026-03-28T10:15:00.000Z'));
    expect(persisted.metadata.cancellation.status).toBe('pending');
    expect(alerts.alert).toHaveBeenCalledWith(expect.objectContaining({ type: 'billing_charge_after_cancellation_request' }));
    expect(await observer.getRepository(Subscription).findOneByOrFail({ id: subscriptions[1].id })).toMatchObject({
      status: SubscriptionStatus.ACTIVE,
      currentPeriodEnd: periodEnd,
      metadata: { keep: 'tenant-1' },
    });
  });

  it('recovers persisted cancellation after service recreation and lease expiry', async () => {
    const failingGateway = makeGateway();
    failingGateway.cancelSubscription.mockRejectedValueOnce(new Error('synthetic timeout'));
    await makeService(dataSourceA, failingGateway).cancelSubscription(tenants[0].id, 'synthetic request');

    await observer.query(
      `UPDATE "subscriptions" SET "metadata" = jsonb_set(jsonb_set("metadata", '{cancellation,nextAttemptAt}', to_jsonb((now() - interval '1 minute')::text)), '{cancellation,leaseUntil}', to_jsonb((now() + interval '1 hour')::text)) WHERE "id" = $1`,
      [subscriptions[0].id],
    );
    const lockedService = makeService(dataSourceA, makeGateway());
    await lockedService.retryPendingSubscriptionCancellations();
    expect((await observer.getRepository(Subscription).findOneByOrFail({ id: subscriptions[0].id })).metadata.cancellation.attemptCount).toBe(1);

    await observer.query(
      `UPDATE "subscriptions" SET "metadata" = jsonb_set("metadata", '{cancellation,leaseUntil}', to_jsonb((now() - interval '1 minute')::text)) WHERE "id" = $1`,
      [subscriptions[0].id],
    );
    const recoveredGateway = makeGateway();
    recoveredGateway.cancelSubscription.mockResolvedValueOnce({ success: true });
    const restartedService = makeService(dataSourceB, recoveredGateway);
    await restartedService.retryPendingSubscriptionCancellations();

    const persisted = await observer.getRepository(Subscription).findOneByOrFail({ id: subscriptions[0].id });
    const timeline = await observer.getRepository(TenantTimelineEvent).findBy({ tenantId: tenants[0].id });
    expect(recoveredGateway.cancelSubscription).toHaveBeenCalledTimes(1);
    expect(persisted.status).toBe(SubscriptionStatus.CANCELLED);
    expect(persisted.metadata.cancellation).toMatchObject({ status: 'confirmed', confirmationSource: 'provider', attemptCount: 2, leaseUntil: null });
    expect(persisted.cancelledAt).toBeInstanceOf(Date);
    expect(persisted.currentPeriodEnd).toEqual(periodEnd);
    expect(await observer.getRepository(PaymentTransaction).countBy({ subscriptionId: subscriptions[0].id })).toBe(0);
    expect(timeline.map(({ title }) => title)).toContain('Cancelamento financeiro confirmado');
    expect(await observer.getRepository(Subscription).findOneByOrFail({ id: subscriptions[1].id })).toMatchObject({
      status: SubscriptionStatus.ACTIVE,
      currentPeriodEnd: periodEnd,
      metadata: { keep: 'tenant-1' },
    });
  });

  it('holds the persisted row lease during an in-flight cancellation and suppresses a concurrent retry worker', async () => {
    jest.setTimeout(30_000);
    const gateway = makeGateway();
    let releaseProvider!: (result: { success: boolean }) => void;
    let notifyProviderStarted!: () => void;
    const providerStarted = new Promise<void>((resolve) => { notifyProviderStarted = resolve; });
    const providerResponse = new Promise<{ success: boolean }>((resolve) => { releaseProvider = resolve; });
    gateway.cancelSubscription.mockImplementation(() => {
      notifyProviderStarted();
      return providerResponse;
    });

    const runningAttempt = makeService(dataSourceA, gateway).cancelSubscription(tenants[0].id, 'synthetic in-flight lease test');
    try {
      await providerStarted;

      const [claimed] = await observer.query(
        `SELECT metadata #>> '{cancellation,attemptCount}' AS "attemptCount",
                (metadata #>> '{cancellation,leaseUntil}')::timestamptz > clock_timestamp() AS "leaseActive"
           FROM "subscriptions" WHERE "id" = $1`,
        [subscriptions[0].id],
      );
      expect(claimed).toMatchObject({ attemptCount: '1', leaseActive: true });

      await makeService(dataSourceB, gateway).retryPendingSubscriptionCancellations();

      const [stillClaimed] = await observer.query(
        `SELECT metadata #>> '{cancellation,attemptCount}' AS "attemptCount",
                (metadata #>> '{cancellation,leaseUntil}')::timestamptz > clock_timestamp() AS "leaseActive"
           FROM "subscriptions" WHERE "id" = $1`,
        [subscriptions[0].id],
      );
      expect(gateway.cancelSubscription).toHaveBeenCalledTimes(1);
      expect(stillClaimed).toMatchObject({ attemptCount: '1', leaseActive: true });
    } finally {
      releaseProvider({ success: false });
      await runningAttempt;
    }

    const persisted = await observer.getRepository(Subscription).findOneByOrFail({ id: subscriptions[0].id });
    expect(persisted.status).toBe(SubscriptionStatus.ACTIVE);
    expect(persisted.metadata.cancellation).toMatchObject({
      status: 'pending',
      attemptCount: 1,
      lastError: 'provider_rejected',
      leaseUntil: null,
    });
  });

  it('automatically retries due cancellations from the real Nest scheduler against the isolated PostgreSQL database', async () => {
    jest.setTimeout(310_000);
    const gateway = makeGateway();
    gateway.cancelSubscription.mockResolvedValue({ success: true });
    for (const subscription of subscriptions) {
      await observer.getRepository(Subscription).update(subscription.id, {
        metadata: {
          keep: subscription.metadata.keep,
          cancellation: {
            status: 'pending',
            requestedAt: new Date().toISOString(),
            attemptCount: 0,
            nextAttemptAt: new Date(Date.now() - 60_000).toISOString(),
            leaseUntil: null,
          },
        } as any,
      });
    }

    const cronModule = await Test.createTestingModule({
      imports: [ScheduleModule.forRoot()],
      providers: [{ provide: PaymentService, useValue: makeService(dataSourceA, gateway) }],
    }).compile();

    try {
      await cronModule.init();
      const job = cronModule.get(SchedulerRegistry).getCronJob('billing-cancellation-retry');
      expect(job.isActive).toBe(true);

      const nextBoundary = new Date();
      nextBoundary.setSeconds(0, 0);
      nextBoundary.setMinutes(Math.floor(nextBoundary.getMinutes() / 5) * 5 + 5);
      const deadline = nextBoundary.getTime() + 15_000;
      let persisted: Subscription[] = [];
      while (Date.now() < deadline) {
        persisted = await observer.getRepository(Subscription).findBy({ id: In(subscriptions.map(({ id }) => id)) });
        if (persisted.length === 2 && persisted.every(({ status }) => status === SubscriptionStatus.CANCELLED)) break;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }

      expect(gateway.cancelSubscription).toHaveBeenCalledTimes(2);
      expect(persisted).toHaveLength(2);
      expect(persisted.map(({ tenantId }) => tenantId).sort()).toEqual(tenants.map(({ id }) => id).sort());
      for (const subscription of persisted) {
        expect(subscription.status).toBe(SubscriptionStatus.CANCELLED);
        expect(subscription.currentPeriodEnd).toEqual(periodEnd);
        expect(subscription.metadata.cancellation).toMatchObject({
          status: 'confirmed',
          confirmationSource: 'provider',
          attemptCount: 1,
          leaseUntil: null,
        });
        expect(await observer.getRepository(PaymentTransaction).countBy({ subscriptionId: subscription.id })).toBe(0);
      }
    } finally {
      await cronModule.close();
    }
  }, 310_000);

  function makeService(source: DataSource, gateway: ReturnType<typeof makeGateway>): PaymentService {
    return new PaymentService(
      source.getRepository(PaymentConfig),
      source.getRepository(Subscription),
      source.getRepository(PaymentTransaction),
      source.getRepository(Tenant),
      source.getRepository(Plan),
      gateway as unknown as MercadoPagoGateway,
      {} as PagSeguroGateway,
      {} as PicPayGateway,
      undefined,
      source.getRepository(TenantTimelineEvent),
      { alert: jest.fn().mockResolvedValue(undefined) } as any,
    );
  }

  function makeGateway() {
    return {
      initialize: jest.fn(),
      cancelSubscription: jest.fn(),
      processWebhook: jest.fn(),
      validateWebhookSignature: jest.fn().mockReturnValue(true),
    };
  }
});
