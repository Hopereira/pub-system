import { PaymentService } from '../payment.service';
import { PaymentGateway } from '../entities/payment-config.entity';
import { Subscription, SubscriptionStatus } from '../entities/subscription.entity';
import { MercadoPagoGateway } from '../gateways/mercado-pago.gateway';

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

    await fixture.service.cancelSubscription(fixture.subscription.tenantId, 'owner requested');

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

    await fixture.service.cancelSubscription(fixture.subscription.tenantId, 'owner requested');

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

    await fixture.service.cancelSubscription(localSubscription.tenantId, 'owner requested');

    expect(localSubscription.status).toBe(SubscriptionStatus.CANCELLED);
    expect(localSubscription.metadata.cancellation).toMatchObject({
      status: 'confirmed',
      confirmationSource: 'local',
    });
    expect(fixture.gateway.cancelSubscription).not.toHaveBeenCalled();
  });

  it('keeps cancellation pending when provider configuration is unavailable', async () => {
    const fixture = buildService(baseSubscription(), null as any);

    await fixture.service.cancelSubscription(fixture.subscription.tenantId);

    expect(fixture.subscription.status).toBe(SubscriptionStatus.ACTIVE);
    expect(fixture.subscription.metadata.cancellation).toMatchObject({
      status: 'pending',
      lastError: 'provider_not_confirmed',
    });
    expect(fixture.gateway.cancelSubscription).not.toHaveBeenCalled();
  });

  it('keeps cancellation pending when an external subscription ID has no gateway', async () => {
    const externalWithoutGateway = {
      ...baseSubscription(),
      gateway: null,
      externalSubscriptionId: 'synthetic-preapproval-without-gateway',
    } as unknown as Subscription;
    const fixture = buildService(externalWithoutGateway);

    await fixture.service.cancelSubscription(externalWithoutGateway.tenantId);

    expect(externalWithoutGateway.status).toBe(SubscriptionStatus.ACTIVE);
    expect(externalWithoutGateway.metadata.cancellation).toMatchObject({
      status: 'pending',
      confirmationSource: null,
      lastError: 'provider_not_confirmed',
    });
    expect(fixture.gateway.cancelSubscription).not.toHaveBeenCalled();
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
