import { PaymentService } from '../payment.service';
import { PaymentGateway } from '../entities/payment-config.entity';
import { SubscriptionStatus } from '../entities/subscription.entity';
import { MercadoPagoGateway } from '../gateways/mercado-pago.gateway';
import { PagSeguroGateway } from '../gateways/pagseguro.gateway';
import { PicPayGateway } from '../gateways/picpay.gateway';

describe('subscription cancellation policy', () => {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const subscription: any = {
    id: '22222222-2222-4222-8222-222222222222', tenantId,
    gateway: PaymentGateway.MERCADO_PAGO, externalSubscriptionId: 'test-preapproval',
    status: SubscriptionStatus.ACTIVE, plano: 'BASIC', billingCycle: 'monthly', price: 59,
    currentPeriodEnd: new Date('2027-01-01T00:00:00.000Z'), metadata: { retained: true },
  };
  let row: any;
  let gateway: any;
  let service: PaymentService;
  let subscriptionRepository: any;
  let timelineRepository: any;
  let manager: any;
  let configRepository: any;
  let transactionTail: Promise<void>;
  let previousRequireSignature: string | undefined;

  beforeEach(() => {
    row = { ...subscription, metadata: { ...subscription.metadata } };
    transactionTail = Promise.resolve();
    gateway = {
      initialize: jest.fn(),
      cancelSubscription: jest.fn().mockResolvedValue({ success: false }),
      processWebhook: jest.fn(),
      validateWebhookSignature: jest.fn().mockReturnValue(true),
    };
    manager = {
      transaction: jest.fn(async (work) => {
        const previous = transactionTail;
        let release: () => void;
        transactionTail = new Promise<void>((resolve) => { release = resolve; });
        await previous;
        try { return await work(manager); } finally { release(); }
      }),
      findOne: jest.fn(async (_entity, options) => options.where.id ? row : row.tenantId === options.where.tenantId && row.status === options.where.status ? row : null),
      save: jest.fn(async (value) => { row = value; return row; }),
    };
    const queryBuilder: any = {};
    queryBuilder.where = jest.fn(() => queryBuilder);
    queryBuilder.andWhere = jest.fn(() => queryBuilder);
    queryBuilder.orderBy = jest.fn(() => queryBuilder);
    queryBuilder.take = jest.fn(() => queryBuilder);
    queryBuilder.getMany = jest.fn(async () => {
      const cancellation = row.metadata?.cancellation;
      return cancellation?.status === 'pending' && Date.parse(cancellation.nextAttemptAt) <= Date.now() &&
        (!cancellation.leaseUntil || Date.parse(cancellation.leaseUntil) <= Date.now()) ? [row] : [];
    });
    subscriptionRepository = {
      manager,
      findOne: jest.fn(async (options: any = {}) => {
        const where = options.where ?? {};
        if (where.id && row.id !== where.id) return null;
        if (where.tenantId && row.tenantId !== where.tenantId) return null;
        if (where.status && row.status !== where.status) return null;
        return row;
      }),
      save: jest.fn(async (value) => { row = value; return row; }),
      createQueryBuilder: jest.fn(() => queryBuilder),
    };
    timelineRepository = { findOne: jest.fn().mockResolvedValue(null), create: jest.fn((value) => value), save: jest.fn() };
    configRepository = { findOne: jest.fn().mockResolvedValue({ enabled: true, gateway: PaymentGateway.MERCADO_PAGO, sandbox: true, webhookSecret: 'synthetic-secret' }) };
    previousRequireSignature = process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE;
    service = new PaymentService(
      configRepository,
      subscriptionRepository,
      {} as any, {} as any, {} as any,
      gateway as MercadoPagoGateway, {} as PagSeguroGateway, {} as PicPayGateway,
      undefined, timelineRepository,
    );
  });

  afterEach(() => {
    if (previousRequireSignature === undefined) delete process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE;
    else process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE = previousRequireSignature;
  });

  it('keeps access active and reports pending when provider declines cancellation', async () => {
    const result = await service.cancelSubscription(tenantId, 'user request');
    expect(result).toEqual({ status: 'cancellation_pending', accessUntil: row.currentPeriodEnd });
    expect(row.status).toBe(SubscriptionStatus.ACTIVE);
    expect(row.cancelledAt).toBeUndefined();
    expect(row.metadata.retained).toBe(true);
    expect(row.metadata.cancellation).toMatchObject({ status: 'pending', attemptCount: 1, lastError: 'provider_rejected' });
    expect(timelineRepository.save).toHaveBeenCalledWith(expect.objectContaining({ type: 'payment_status_changed', title: 'Cancelamento de assinatura solicitado' }));
  });

  it('exposes only the authenticated tenant subscription cancellation view', async () => {
    row.metadata.cancellation = { status: 'pending', requestedAt: '2026-12-02T12:00:00.000Z', providerSecret: 'never-return' };
    const status = await service.getSubscriptionCancellationStatus(tenantId);

    expect(subscriptionRepository.findOne).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId, status: SubscriptionStatus.ACTIVE },
    }));
    expect(status).toEqual({
      subscriptionId: row.id,
      plan: row.plano,
      billingCycle: row.billingCycle,
      price: row.price,
      status: SubscriptionStatus.ACTIVE,
      currentPeriodEnd: row.currentPeriodEnd,
      cancellation: { status: 'pending', requestedAt: '2026-12-02T12:00:00.000Z', confirmedAt: null },
    });
    expect(JSON.stringify(status)).not.toContain('providerSecret');
  });

  it('returns a confirmed cancelled subscription after reload without exposing provider metadata', async () => {
    row.status = SubscriptionStatus.CANCELLED;
    row.metadata.cancellation = {
      status: 'confirmed',
      requestedAt: '2026-12-01T10:00:00.000Z',
      confirmedAt: '2026-12-02T12:00:00.000Z',
      externalReference: 'provider-private-reference',
    };
    const status = await service.getSubscriptionCancellationStatus(tenantId);

    expect(status).toMatchObject({
      subscriptionId: row.id,
      status: SubscriptionStatus.CANCELLED,
      cancellation: {
        status: 'confirmed',
        requestedAt: '2026-12-01T10:00:00.000Z',
        confirmedAt: '2026-12-02T12:00:00.000Z',
      },
    });
    expect(JSON.stringify(status)).not.toContain('provider-private-reference');
    expect(subscriptionRepository.findOne).toHaveBeenCalledTimes(2);
  });

  it('marks cancellation complete only after a confirmed provider response', async () => {
    gateway.cancelSubscription.mockResolvedValue({ success: true });
    const result = await service.cancelSubscription(tenantId);
    expect(result.status).toBe('cancelled');
    expect(row.status).toBe(SubscriptionStatus.CANCELLED);
    expect(row.metadata.cancellation).toMatchObject({ status: 'confirmed', attemptCount: 1 });
    expect(row.cancelledAt).toBeInstanceOf(Date);
  });

  it('does not retry immediately when an identical request is submitted while pending', async () => {
    row.metadata.cancellation = { status: 'pending', requestedAt: new Date().toISOString(), nextAttemptAt: new Date(Date.now() + 3600000).toISOString(), attemptCount: 1, leaseUntil: null };
    await service.cancelSubscription(tenantId);
    expect(gateway.cancelSubscription).not.toHaveBeenCalled();
  });

  it('serializes duplicate concurrent cancellation requests and sends one provider call', async () => {
    const results = await Promise.all([
      service.cancelSubscription(tenantId, 'duplicate request'),
      service.cancelSubscription(tenantId, 'duplicate request'),
    ]);
    expect(results).toEqual([
      { status: 'cancellation_pending', accessUntil: row.currentPeriodEnd },
      { status: 'cancellation_pending', accessUntil: row.currentPeriodEnd },
    ]);
    expect(gateway.cancelSubscription).toHaveBeenCalledTimes(1);
    expect(row.metadata.cancellation.attemptCount).toBe(1);
  });

  it('recovers a timed-out cancellation after its persisted lease expires', async () => {
    gateway.cancelSubscription.mockRejectedValueOnce(new Error('simulated provider timeout'));
    const firstResult = await service.cancelSubscription(tenantId);
    expect(firstResult.status).toBe('cancellation_pending');
    expect(row.metadata.cancellation.lastError).toBe('provider_request_failed');
    expect(row.metadata.cancellation.attemptCount).toBe(1);

    row.metadata.cancellation.nextAttemptAt = new Date(Date.now() - 60_000).toISOString();
    row.metadata.cancellation.leaseUntil = new Date(Date.now() - 60_000).toISOString();
    gateway.cancelSubscription.mockResolvedValueOnce({ success: true });
    await service.retryPendingSubscriptionCancellations();

    expect(gateway.cancelSubscription).toHaveBeenCalledTimes(2);
    expect(row.metadata.cancellation.attemptCount).toBe(2);
    expect(row.metadata.cancellation.status).toBe('confirmed');
    expect(row.status).toBe(SubscriptionStatus.CANCELLED);
  });

  it('ignores active webhooks during a pending request and after cancellation confirmation', async () => {
    process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE = 'false';
    row.metadata.cancellation = {
      status: 'pending', requestedAt: '2026-06-01T00:00:00.000Z', attemptCount: 1,
      nextAttemptAt: new Date().toISOString(), leaseUntil: null,
    };
    const activeWebhook = {
      event: 'subscription_preapproval', subscriptionId: 'test-preapproval', status: 'active', rawStatus: 'active',
      statusResolution: { kind: 'mapped', status: SubscriptionStatus.ACTIVE, rawStatus: 'active' },
    };
    gateway.processWebhook.mockResolvedValueOnce(activeWebhook).mockResolvedValueOnce({
      ...activeWebhook,
      status: 'cancelled', rawStatus: 'cancelled',
      statusResolution: { kind: 'mapped', status: SubscriptionStatus.CANCELLED, rawStatus: 'cancelled' },
    }).mockResolvedValueOnce(activeWebhook);

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {});
    expect(subscriptionRepository.save).not.toHaveBeenCalled();
    expect(row.metadata.cancellation.status).toBe('pending');

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {});
    expect(row.status).toBe(SubscriptionStatus.CANCELLED);
    expect(row.metadata.cancellation.status).toBe('confirmed');
    expect(row.metadata.cancellation.confirmedAt).toBeTruthy();

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {});
    expect(row.status).toBe(SubscriptionStatus.CANCELLED);
    expect(row.metadata.cancellation.status).toBe('confirmed');
    expect(subscriptionRepository.save).toHaveBeenCalledTimes(1);
  });
});
