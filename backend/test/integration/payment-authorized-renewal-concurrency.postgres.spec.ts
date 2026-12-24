import { randomUUID } from 'crypto';
import { Client } from 'pg';
import { DataSource, EntitySchema } from 'typeorm';
import { PaymentService } from '../../src/modulos/payment/payment.service';
import { PaymentGateway } from '../../src/modulos/payment/entities/payment-config.entity';
import { TenantPlano } from '../../src/common/tenant/entities/tenant.entity';
import {
  BillingCycle,
  Subscription,
  SubscriptionStatus,
} from '../../src/modulos/payment/entities/subscription.entity';
import {
  CheckoutCreationState,
  PaymentTransaction,
  TransactionStatus,
  TransactionType,
} from '../../src/modulos/payment/entities/payment-transaction.entity';
import { AddAuthorizedPaymentRenewalIdempotency1797984000000 } from '../../src/database/migrations/1797984000000-AddAuthorizedPaymentRenewalIdempotency';
import { assertSafeTestDatabase } from '../helpers/assert-safe-test-database';

describe('authorized payment renewal concurrency (synthetic PostgreSQL)', () => {
  jest.setTimeout(30_000);

  const now = new Date();
  const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const expectedRenewalEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 1));
  const approvedAt = now.toISOString();

  const schemaName = `op44_renewal_${randomUUID().replace(/-/g, '')}`;
  let dataSource: DataSource | undefined;
  let cleanupClient: Client | undefined;
  let previousSignatureRequirement: string | undefined;

  beforeAll(async () => {
    assertSafeTestDatabase({
      nodeEnv: process.env.NODE_ENV,
      host: process.env.DB_HOST,
      database: process.env.DB_DATABASE,
      databaseUrl: process.env.DATABASE_URL,
    });
    previousSignatureRequirement = process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE;
    process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE = 'false';

    const connection = {
      host: process.env.DB_HOST,
      port: Number.parseInt(process.env.DB_PORT ?? '5432', 10),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_DATABASE,
      ssl: false as const,
    };

    cleanupClient = new Client(connection);
    await cleanupClient.connect();
    await cleanupClient.query(`CREATE SCHEMA "${schemaName}"`);

    const entities = [
      new EntitySchema<Subscription>({
        name: 'Subscription',
        target: Subscription,
        schema: schemaName,
        tableName: 'subscriptions',
        columns: {
          id: { type: 'uuid', primary: true },
          tenantId: { type: 'uuid' },
          gateway: { type: 'varchar' },
          externalSubscriptionId: { type: 'varchar', nullable: true },
          status: { type: 'varchar' },
          billingCycle: { type: 'varchar' },
          price: { type: 'decimal', precision: 10, scale: 2 },
          planIdSnapshot: { type: 'uuid', nullable: true },
          planCodeSnapshot: { type: 'varchar', length: 50, nullable: true },
          planNameSnapshot: { type: 'varchar', length: 100, nullable: true },
          billingCycleSnapshot: { type: 'varchar', length: 16, nullable: true },
          unitAmountSnapshot: { type: 'decimal', precision: 10, scale: 2, nullable: true },
          currencySnapshot: { type: 'varchar', nullable: true },
          catalogUpdatedAtSnapshot: { type: 'timestamp', nullable: true },
          currentPeriodStart: { type: 'timestamp', nullable: true },
          currentPeriodEnd: { type: 'timestamp', nullable: true },
          metadata: { type: 'jsonb', nullable: true },
          cancelledAt: { type: 'timestamp', nullable: true },
          cancellationReason: { type: 'varchar', nullable: true },
          createdAt: { type: 'timestamp', default: () => 'now()' },
          updatedAt: { type: 'timestamp', default: () => 'now()' },
        },
      }),
      new EntitySchema<PaymentTransaction>({
        name: 'PaymentTransaction',
        target: PaymentTransaction,
        schema: schemaName,
        tableName: 'payment_transactions',
        columns: {
          id: { type: 'uuid', primary: true, default: () => 'gen_random_uuid()' },
          subscriptionId: { type: 'uuid', nullable: true },
          tenantId: { type: 'uuid' },
          gateway: { type: 'varchar' },
          type: { type: 'varchar' },
          status: { type: 'varchar' },
          amount: { type: 'decimal', precision: 10, scale: 2 },
          currency: { type: 'varchar', default: 'BRL' },
          planIdSnapshot: { type: 'uuid', nullable: true },
          planCodeSnapshot: { type: 'varchar', length: 50, nullable: true },
          planNameSnapshot: { type: 'varchar', length: 100, nullable: true },
          billingCycleSnapshot: { type: 'varchar', length: 16, nullable: true },
          unitAmountSnapshot: { type: 'decimal', precision: 10, scale: 2, nullable: true },
          currencySnapshot: { type: 'varchar', nullable: true },
          externalPaymentId: { type: 'varchar', nullable: true },
          externalTransactionId: { type: 'varchar', nullable: true },
          clientIdempotencyKey: { type: 'varchar', length: 128, nullable: true },
          idempotencyRequestHash: { type: 'varchar', length: 64, nullable: true },
          checkoutIntentHash: { type: 'varchar', length: 64, nullable: true },
          checkoutCreationToken: { type: 'uuid', nullable: true },
          checkoutCreationStartedAt: { type: 'timestamptz', nullable: true },
          checkoutCreationState: { type: 'varchar', length: 16, nullable: true },
          failureReason: { type: 'text', nullable: true },
          description: { type: 'text', nullable: true },
          gatewayResponse: { type: 'jsonb', nullable: true },
          metadata: { type: 'jsonb', nullable: true },
          createdAt: { type: 'timestamp', default: () => 'now()' },
          updatedAt: { type: 'timestamp', default: () => 'now()' },
        },
      }),
    ];

    dataSource = new DataSource({
      type: 'postgres',
      host: connection.host,
      port: connection.port,
      username: connection.user,
      password: connection.password,
      database: connection.database,
      entities,
      synchronize: true,
      logging: false,
    });
    await dataSource.initialize();

    const migrationRunner = dataSource.createQueryRunner();
    try {
      await migrationRunner.connect();
      await migrationRunner.query(`SET search_path TO "${schemaName}"`);
      await new AddAuthorizedPaymentRenewalIdempotency1797984000000().up(migrationRunner);
    } finally {
      await migrationRunner.release();
    }
  });

  afterAll(async () => {
    if (previousSignatureRequirement === undefined) delete process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE;
    else process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE = previousSignatureRequirement;
    if (dataSource?.isInitialized) await dataSource.destroy();
    if (cleanupClient) {
      try {
        await cleanupClient.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
      } finally {
        await cleanupClient.end();
      }
    }
  });

  it('serializes two identical approved webhook handlers into one renewal and one period extension', async () => {
    if (!dataSource) throw new Error('Synthetic PostgreSQL test context was not initialized');

    const tenantId = '11111111-1111-4111-8111-111111111111';
    const subscriptionId = '22222222-2222-4222-8222-222222222222';
    const subscriptions = dataSource.getRepository(Subscription);
    const transactions = dataSource.getRepository(PaymentTransaction);
    await subscriptions.save({
      id: subscriptionId,
      tenantId,
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'synthetic-preapproval-concurrency',
      status: SubscriptionStatus.ACTIVE,
      billingCycle: BillingCycle.MONTHLY,
      price: 199,
      unitAmountSnapshot: 199,
      currencySnapshot: 'BRL',
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
    });

    const gateway = {
      initialize: jest.fn(),
      processWebhook: jest.fn().mockResolvedValue({
        gateway: PaymentGateway.MERCADO_PAGO,
        event: 'updated',
        subscriptionId: 'synthetic-preapproval-concurrency',
        status: 'processed',
        authorizedPayment: {
          id: 'synthetic-authorized-payment-concurrency',
          status: 'processed',
          summarized: 'done',
          paymentId: 'synthetic-payment-concurrency',
          paymentStatus: 'approved',
          amount: 199,
          currency: 'BRL',
        },
      }),
      getPaymentStatus: jest.fn().mockResolvedValue({
        status: 'approved',
        rawResponse: {
          id: 'synthetic-payment-concurrency',
          date_approved: approvedAt,
        },
      }),
    };
    const service = new PaymentService(
      { findOne: jest.fn().mockResolvedValue(null) } as any,
      subscriptions,
      transactions,
      {} as any,
      {} as any,
      gateway as any,
      {} as any,
      {} as any,
    );
    const payload = {
      type: 'subscription_authorized_payment',
      data: { id: '6114264375' },
    };

    await Promise.all([
      service.processWebhook(PaymentGateway.MERCADO_PAGO, payload),
      service.processWebhook(PaymentGateway.MERCADO_PAGO, payload),
    ]);

    const renewals = await transactions.find({
      where: {
        gateway: PaymentGateway.MERCADO_PAGO,
        type: TransactionType.RENEWAL,
        externalTransactionId: 'synthetic-authorized-payment-concurrency',
      },
    });
    const updated = await subscriptions.findOneByOrFail({ id: subscriptionId });

    expect(renewals).toHaveLength(1);
    expect(renewals[0].status).toBe(TransactionStatus.APPROVED);
    expect(updated.currentPeriodEnd?.toISOString()).toBe(expectedRenewalEnd.toISOString());
  });

  it('persists UNCERTAIN after HTTP 408 and blocks a duplicate checkout without another provider call', async () => {
    if (!dataSource) throw new Error('Synthetic PostgreSQL test context was not initialized');

    const tenantId = '33333333-3333-4333-8333-333333333333';
    const transactions = dataSource.getRepository(PaymentTransaction);
    const gateway = {
      initialize: jest.fn(),
      createPayment: jest.fn().mockRejectedValue(new Error('synthetic HTTP 408 timeout')),
    };
    const service = new PaymentService(
      {
        findOne: jest.fn().mockResolvedValue({
          gateway: PaymentGateway.MERCADO_PAGO,
          enabled: true,
          sandbox: true,
          accessToken: 'synthetic-test-token',
        }),
      } as any,
      dataSource.getRepository(Subscription),
      transactions,
      { findOne: jest.fn().mockResolvedValue({ id: tenantId }) } as any,
      {
        findOne: jest.fn().mockResolvedValue({
          id: '44444444-4444-4444-8444-444444444444',
          code: TenantPlano.PRO,
          name: 'Pro',
          priceMonthly: 199,
          priceYearly: 1990,
          isActive: true,
          updatedAt: new Date('2026-12-01T00:00:00.000Z'),
        }),
      } as any,
      gateway as any,
      {} as any,
      {} as any,
    );
    const createCheckout = () =>
      service.createPlanCheckout(
        tenantId,
        TenantPlano.PRO,
        BillingCycle.MONTHLY,
        PaymentGateway.MERCADO_PAGO,
        { email: 'synthetic@example.test', name: 'Synthetic Pub' },
        {
          success: 'https://example.invalid/success',
          failure: 'https://example.invalid/failure',
          webhook: 'https://example.invalid/webhook',
        },
        'synthetic-checkout-idem',
      );

    await expect(createCheckout()).rejects.toMatchObject({
      response: { code: 'CHECKOUT_CREATION_UNCERTAIN' },
    });
    await expect(createCheckout()).rejects.toMatchObject({
      response: { code: 'CHECKOUT_CREATION_UNCERTAIN' },
    });

    const persisted = await transactions.findOneByOrFail({
      tenantId,
      clientIdempotencyKey: 'synthetic-checkout-idem',
    });
    expect(persisted.checkoutCreationState).toBe(CheckoutCreationState.UNCERTAIN);
    expect(gateway.createPayment).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])('preserves the renewal committed while cancellation is in flight (confirmed=%s)', async (confirmed) => {
    if (!dataSource) throw new Error('Synthetic PostgreSQL test context was not initialized');
    const tenantId = randomUUID();
    const subscriptionId = randomUUID();
    const externalSubscriptionId = `synthetic-preapproval-${subscriptionId}`;
    const authorizedPaymentId = `synthetic-authorized-${subscriptionId}`;
    const paymentId = `synthetic-payment-${subscriptionId}`;
    const subscriptions = dataSource.getRepository(Subscription);
    const transactions = dataSource.getRepository(PaymentTransaction);
    await subscriptions.save({
      id: subscriptionId,
      tenantId,
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId,
      status: SubscriptionStatus.ACTIVE,
      billingCycle: BillingCycle.MONTHLY,
      price: 199,
      unitAmountSnapshot: 199,
      currencySnapshot: 'BRL',
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      metadata: { keep: 'synthetic' },
    });

    let signalProviderEntered: () => void;
    const providerEntered = new Promise<void>((resolve) => { signalProviderEntered = resolve; });
    let releaseProvider: () => void;
    const providerMayComplete = new Promise<void>((resolve) => { releaseProvider = resolve; });
    const gateway = {
      initialize: jest.fn(),
      cancelSubscription: jest.fn(async () => {
        signalProviderEntered();
        await providerMayComplete;
        return { success: confirmed };
      }),
      processWebhook: jest.fn().mockResolvedValue({
        gateway: PaymentGateway.MERCADO_PAGO,
        event: 'updated',
        subscriptionId: externalSubscriptionId,
        status: 'processed',
        authorizedPayment: {
          id: authorizedPaymentId,
          status: 'processed',
          summarized: 'done',
          paymentId,
          paymentStatus: 'approved',
          amount: 199,
          currency: 'BRL',
        },
      }),
      getPaymentStatus: jest.fn().mockResolvedValue({
        status: 'approved',
        rawResponse: { id: paymentId, date_approved: approvedAt },
      }),
    };
    const service = new PaymentService(
      { findOne: jest.fn().mockResolvedValue({ sandbox: true }) } as any,
      subscriptions,
      transactions,
      {} as any,
      {} as any,
      gateway as any,
      {} as any,
      {} as any,
    );
    const cancellation = service.cancelSubscription(tenantId, 'synthetic owner request');
    try {
      await Promise.race([
        providerEntered,
        cancellation.then(() => { throw new Error('Synthetic provider was not called'); }),
      ]);
      await service.processWebhook(PaymentGateway.MERCADO_PAGO, {
        type: 'subscription_authorized_payment',
        data: { id: '6114264375' },
      });
      const renewed = await subscriptions.findOneByOrFail({ id: subscriptionId });
      expect(renewed.currentPeriodEnd?.toISOString()).toBe(expectedRenewalEnd.toISOString());
    } finally {
      releaseProvider();
      await cancellation;
    }

    const renewals = await transactions.find({ where: {
      gateway: PaymentGateway.MERCADO_PAGO,
      type: TransactionType.RENEWAL,
      externalTransactionId: authorizedPaymentId,
    } });
    const updated = await subscriptions.findOneByOrFail({ id: subscriptionId });
    expect(renewals).toHaveLength(1);
    expect(renewals[0].status).toBe(TransactionStatus.APPROVED);
    expect(updated.currentPeriodEnd?.toISOString()).toBe(expectedRenewalEnd.toISOString());
    expect(updated.status).toBe(confirmed ? SubscriptionStatus.CANCELLED : SubscriptionStatus.ACTIVE);
    expect(updated.metadata).toMatchObject({
      keep: 'synthetic', cancellation: { status: confirmed ? 'confirmed' : 'pending' },
    });
  });
});
