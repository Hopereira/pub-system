import { PaymentService } from '../payment.service';
import { PaymentController } from '../payment.controller';
import { PaymentGateway } from '../entities/payment-config.entity';
import { Subscription, SubscriptionStatus } from '../entities/subscription.entity';
import { MercadoPagoGateway } from '../gateways/mercado-pago.gateway';
import { PagSeguroGateway } from '../gateways/pagseguro.gateway';

describe('PaymentService subscription cancellation confirmation', () => {
  const baseSubscription = () => ({
    id: '22222222-2222-4222-8222-222222222222',
    tenantId: '11111111-1111-4111-8111-111111111111',
    gateway: PaymentGateway.MERCADO_PAGO,
    externalSubscriptionId: 'synthetic-preapproval-1',
    status: SubscriptionStatus.ACTIVE,
    currentPeriodEnd: new Date('2027-02-28T10:15:00.000Z'),
    metadata: { keep: 'existing' },
  }) as unknown as Subscription;

  function buildService(subscription = baseSubscription(), config = { sandbox: true }) {
    const configRepository = { findOne: jest.fn().mockResolvedValue(config) };
    const subscriptionRepository = {
      findOne: jest.fn().mockResolvedValue(subscription),
      save: jest.fn().mockImplementation(async (value) => value),
    };
    const gateway = {
      initialize: jest.fn(),
      cancelSubscription: jest.fn(),
    };
    const service = new PaymentService(
      configRepository as any,
      subscriptionRepository as any,
      {} as any,
      {} as any,
      {} as any,
      gateway as any,
      {} as any,
      {} as any,
    );
    return { service, subscription, subscriptionRepository, gateway, configRepository };
  }

  it.each([
    ['provider rejection', { success: false, error: 'not confirmed' }],
    ['provider ambiguity', { success: false, error: 'not confirmed' }],
    ['provider exception', new Error('synthetic provider failure')],
  ])('%s leaves access active and records a pending cancellation', async (_label, result) => {
    const fixture = buildService();
    if (result instanceof Error) {
      fixture.gateway.cancelSubscription.mockRejectedValue(result);
    } else {
      fixture.gateway.cancelSubscription.mockResolvedValue(result);
    }

    await expect(fixture.service.cancelSubscription(fixture.subscription.tenantId, 'owner requested')).resolves.toBe('pending');

    expect(fixture.subscription.status).toBe(SubscriptionStatus.ACTIVE);
    expect(fixture.subscription.cancelledAt).toBeFalsy();
    expect(fixture.subscription.cancellationReason).toBe('owner requested');
    expect(fixture.subscription.metadata).toMatchObject({
      keep: 'existing',
      cancellation: {
        status: 'pending',
        confirmationSource: null,
        attemptCount: 1,
        lastError: 'provider_not_confirmed',
        leaseUntil: null,
      },
    });
    expect(new Date(fixture.subscription.metadata.cancellation.nextAttemptAt).getTime()).toBeGreaterThan(Date.now());
    expect(fixture.subscriptionRepository.save).toHaveBeenCalledTimes(1);
  });

  it('marks the subscription cancelled after the provider explicitly confirms it', async () => {
    const fixture = buildService();
    fixture.gateway.cancelSubscription.mockResolvedValue({ success: true });

    await expect(fixture.service.cancelSubscription(fixture.subscription.tenantId, 'owner requested')).resolves.toBe('confirmed');

    expect(fixture.subscription.status).toBe(SubscriptionStatus.CANCELLED);
    expect(fixture.subscription.metadata.cancellation).toMatchObject({
      status: 'confirmed',
      confirmationSource: 'provider',
      attemptCount: 1,
      nextAttemptAt: null,
    });
    expect(fixture.subscriptionRepository.save).toHaveBeenCalledTimes(1);
  });

  it('allows local cancellation when no provider subscription exists', async () => {
    const localSubscription = { ...baseSubscription(), gateway: null, externalSubscriptionId: null } as Subscription;
    const fixture = buildService(localSubscription);

    await expect(fixture.service.cancelSubscription(localSubscription.tenantId, 'owner requested')).resolves.toBe('confirmed');

    expect(localSubscription.status).toBe(SubscriptionStatus.CANCELLED);
    expect(localSubscription.metadata.cancellation).toMatchObject({
      status: 'confirmed',
      confirmationSource: 'local',
    });
    expect(fixture.gateway.cancelSubscription).not.toHaveBeenCalled();
  });

  it('keeps cancellation pending when provider configuration is unavailable', async () => {
    const fixture = buildService(baseSubscription(), null as any);

    await expect(fixture.service.cancelSubscription(fixture.subscription.tenantId)).resolves.toBe('pending');

    expect(fixture.subscription.status).toBe(SubscriptionStatus.ACTIVE);
    expect(fixture.subscription.metadata.cancellation).toMatchObject({
      status: 'pending',
      lastError: 'provider_not_confirmed',
    });
    expect(fixture.gateway.cancelSubscription).not.toHaveBeenCalled();
  });

  function mockPostgresCancellationTransaction(
    fixture: ReturnType<typeof buildService>,
    current: Subscription,
  ) {
    const repository = {
      findOne: jest.fn().mockResolvedValue(current),
      save: jest.fn().mockImplementation(async (value) => value),
    };
    const manager = { query: jest.fn(), getRepository: jest.fn().mockReturnValue(repository) };
    const transaction = jest.fn(async (callback) => callback(manager));
    Object.assign(fixture.subscriptionRepository, {
      manager: { connection: { options: { type: 'postgres' }, transaction } },
    });
    return { repository, manager, transaction };
  }

  it.each([true, false])('preserves a concurrent renewal while cancellation is in flight (confirmed=%s)', async (confirmed) => {
    const fixture = buildService();
    const current = {
      ...fixture.subscription,
      currentPeriodEnd: new Date('2027-03-28T10:15:00.000Z'),
      metadata: { keep: 'changed during provider call' },
    };
    const locked = mockPostgresCancellationTransaction(fixture, current);
    fixture.gateway.cancelSubscription.mockImplementation(async () => {
      // The provider call must not hold the database lock open.
      expect(locked.transaction).not.toHaveBeenCalled();
      return { success: confirmed };
    });

    await fixture.service.cancelSubscription(fixture.subscription.tenantId, 'owner requested');

    expect(locked.transaction).toHaveBeenCalledTimes(1);
    expect(locked.manager.query).toHaveBeenCalledWith(
      "SELECT set_config('app.current_tenant_id', $1, true)",
      [fixture.subscription.tenantId],
    );
    expect(locked.repository.findOne).toHaveBeenCalledWith({
      where: { id: fixture.subscription.id, tenantId: fixture.subscription.tenantId },
      lock: { mode: 'pessimistic_write' },
    });
    expect(locked.repository.save).toHaveBeenCalledWith(expect.objectContaining({
      currentPeriodEnd: new Date('2027-03-28T10:15:00.000Z'),
      metadata: expect.objectContaining({
        keep: 'changed during provider call',
        cancellation: expect.objectContaining({ status: confirmed ? 'confirmed' : 'pending' }),
      }),
      status: confirmed ? SubscriptionStatus.CANCELLED : SubscriptionStatus.ACTIVE,
    }));
    expect(fixture.subscriptionRepository.save).not.toHaveBeenCalled();
  });

  it('does not overwrite an already confirmed cancellation with a delayed ambiguous outcome', async () => {
    const fixture = buildService();
    const current = {
      ...fixture.subscription,
      status: SubscriptionStatus.CANCELLED,
      metadata: { cancellation: { status: 'confirmed' } },
    };
    const locked = mockPostgresCancellationTransaction(fixture, current);
    fixture.gateway.cancelSubscription.mockResolvedValue({ success: false });

    await expect(
      fixture.service.cancelSubscription(fixture.subscription.tenantId),
    ).resolves.toBe('confirmed');

    expect(locked.repository.findOne).toHaveBeenCalledTimes(1);
    expect(locked.repository.save).not.toHaveBeenCalled();
    expect(fixture.subscriptionRepository.save).not.toHaveBeenCalled();
    expect(current.metadata.cancellation.status).toBe('confirmed');
  });

  it('returns stale when the webhook changed the subscription state without cancellation metadata', async () => {
    const fixture = buildService();
    const current = {
      ...fixture.subscription,
      status: SubscriptionStatus.CANCELLED,
      metadata: { provider: 'webhook' },
    };
    const locked = mockPostgresCancellationTransaction(fixture, current);
    fixture.gateway.cancelSubscription.mockResolvedValue({ success: true });

    await expect(
      fixture.service.cancelSubscription(fixture.subscription.tenantId),
    ).resolves.toBe('stale');

    expect(locked.repository.findOne).toHaveBeenCalledTimes(1);
    expect(locked.repository.save).not.toHaveBeenCalled();
    expect(current.metadata).toEqual({ provider: 'webhook' });
  });

  it('keeps cancellation pending when an external subscription ID has no gateway', async () => {
    const externalWithoutGateway = {
      ...baseSubscription(),
      gateway: null,
      externalSubscriptionId: 'synthetic-preapproval-without-gateway',
    } as unknown as Subscription;
    const fixture = buildService(externalWithoutGateway);

    await expect(fixture.service.cancelSubscription(externalWithoutGateway.tenantId)).resolves.toBe('pending');

    expect(externalWithoutGateway.status).toBe(SubscriptionStatus.ACTIVE);
    expect(externalWithoutGateway.metadata.cancellation).toMatchObject({
      status: 'pending',
      confirmationSource: null,
      lastError: 'provider_not_confirmed',
    });
    expect(fixture.gateway.cancelSubscription).not.toHaveBeenCalled();
  });
});

describe('PaymentController subscription cancellation response', () => {
  function buildController(status: 'confirmed' | 'pending' | 'stale') {
    const paymentService = { cancelSubscription: jest.fn().mockResolvedValue(status) };
    const controller = new PaymentController(
      paymentService as any,
      {} as any,
      { getTenantId: jest.fn().mockReturnValue('synthetic-tenant') } as any,
    );
    return { controller, paymentService };
  }

  it('returns pending without reporting cancellation success', async () => {
    const { controller, paymentService } = buildController('pending');

    await expect(controller.cancelSubscription('synthetic reason')).resolves.toEqual({
      success: false,
      status: 'pending',
      message: 'Solicitação de cancelamento registrada; a assinatura continua ativa até confirmação do gateway.',
    });
    expect(paymentService.cancelSubscription).toHaveBeenCalledWith('synthetic-tenant', 'synthetic reason');
  });

  it('reports success only after cancellation is confirmed', async () => {
    const { controller } = buildController('confirmed');

    await expect(controller.cancelSubscription()).resolves.toEqual({ success: true, status: 'confirmed' });
  });

  it('directs the caller to reread when the subscription state changed', async () => {
    const { controller } = buildController('stale');

    await expect(controller.cancelSubscription()).resolves.toEqual({
      success: false,
      status: 'stale',
      message: 'O estado da assinatura mudou durante a solicitação. Consulte o estado atual antes de tentar cancelar novamente.',
    });
  });
});

describe('MercadoPagoGateway cancellation confirmation', () => {
  afterEach(() => jest.restoreAllMocks());

  it.each(['cancelled', 'canceled'])('accepts explicit provider status %s', async (status) => {
    const gateway = new MercadoPagoGateway();
    gateway.initialize({ accessToken: 'synthetic-test-token' });
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({ status }),
    } as unknown as Response);

    await expect(gateway.cancelSubscription('synthetic-preapproval-1')).resolves.toEqual({ success: true });
  });

  it.each([null, {}, { status: 'authorized' }, { status: 'pending' }])(
    'does not treat ambiguous 2xx response %j as cancellation confirmation',
    async (body) => {
      const gateway = new MercadoPagoGateway();
      gateway.initialize({ accessToken: 'synthetic-test-token' });
      jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue(body),
      } as unknown as Response);

      await expect(gateway.cancelSubscription('synthetic-preapproval-1')).resolves.toMatchObject({
        success: false,
      });
    },
  );
});

describe('PagSeguroGateway cancellation confirmation', () => {
  afterEach(() => jest.restoreAllMocks());

  it.each([
    [true, 'https://sandbox.api.assinaturas.pagseguro.com'],
    [false, 'https://api.assinaturas.pagseguro.com'],
  ] as const)('uses the documented recurring API endpoint in sandbox=%s', async (sandbox, baseUrl) => {
    const gateway = new PagSeguroGateway();
    gateway.initialize({ accessToken: 'synthetic-test-token', sandbox });
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({ status: 200 } as Response);

    await expect(gateway.cancelSubscription('synthetic-subscription')).resolves.toEqual({ success: true });
    expect(fetchMock).toHaveBeenCalledWith(
      `${baseUrl}/subscriptions/synthetic-subscription/cancel`,
      expect.objectContaining({ method: 'PUT' }),
    );
  });

  it.each([201, 202, 204])('keeps cancellation pending for undocumented HTTP %i response', async (status) => {
    const gateway = new PagSeguroGateway();
    gateway.initialize({ accessToken: 'synthetic-test-token' });
    jest.spyOn(global, 'fetch').mockResolvedValue({ status } as Response);

    await expect(gateway.cancelSubscription('synthetic-subscription')).resolves.toMatchObject({ success: false });
  });
});
