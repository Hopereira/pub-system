import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadGatewayException, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { PaymentService } from '../payment.service';
import { PaymentConfig, PaymentGateway, GatewayHomologationStatus } from '../entities/payment-config.entity';
import { BillingCycle, Subscription, SubscriptionStatus } from '../entities/subscription.entity';
import {
  CheckoutCreationState,
  PaymentTransaction,
  TransactionStatus,
  TransactionType,
} from '../entities/payment-transaction.entity';
import { LifecycleType, Tenant, TenantStatus } from '../../../common/tenant/entities/tenant.entity';
import { MercadoPagoGateway } from '../gateways/mercado-pago.gateway';
import { PagSeguroGateway } from '../gateways/pagseguro.gateway';
import { PicPayGateway } from '../gateways/picpay.gateway';
import { Plan } from '../../plan/entities/plan.entity';
import { TenantTimelineEvent } from '../../tenant-timeline/entities/tenant-timeline-event.entity';
import { FeatureGuard } from '../../../common/tenant/guards/feature.guard';

// ─── Mocks de repositório ─────────────────────────────────────────────────────

const makeConfigRepo = (configOverride?: Partial<PaymentConfig>) => ({
  find: jest.fn().mockResolvedValue([]),
  findOne: jest.fn().mockResolvedValue(
    configOverride !== undefined
      ? { gateway: PaymentGateway.MERCADO_PAGO, enabled: true, ...configOverride }
      : null,
  ),
  create: jest.fn(),
  save: jest.fn(),
});

const mockSubscriptionRepo = () => ({
  find: jest.fn().mockResolvedValue([]),
  findOne: jest.fn().mockResolvedValue(null),
  create: jest.fn(),
  save: jest.fn(),
});

const mockTransactionRepo = () => ({
  find: jest.fn().mockResolvedValue([]),
  findOne: jest.fn().mockResolvedValue(null),
  create: jest.fn(),
  save: jest.fn(),
});

const mockTenantRepo = () => ({
  find: jest.fn().mockResolvedValue([]),
  findOne: jest.fn().mockResolvedValue(null),
  save: jest.fn(),
});

const mockPlanRepo = () => ({
  findOne: jest.fn().mockResolvedValue({
    code: 'PRO',
    name: 'Pro',
    priceMonthly: 199,
    priceYearly: 1990,
    isActive: true,
  }),
});

const mockTimelineRepo = () => ({
  findOne: jest.fn().mockResolvedValue(null),
  create: jest.fn((event) => event),
  save: jest.fn(),
});

// ─── Gateway mock ─────────────────────────────────────────────────────────────

const makeGatewayMock = (signatureValid = true) => ({
  name: PaymentGateway.MERCADO_PAGO,
  initialize: jest.fn(),
  createPayment: jest.fn(),
  createSubscription: jest.fn(),
  cancelSubscription: jest.fn(),
  getPaymentStatus: jest.fn().mockResolvedValue({
    status: 'approved',
    rawResponse: { id: 'payment-789', status: 'approved', date_approved: '2027-01-15T10:15:00.000Z' },
  }),
  processWebhook: jest.fn().mockResolvedValue({
    gateway: PaymentGateway.MERCADO_PAGO,
    event: 'payment',
    status: 'approved',
    rawData: {},
  }),
  validateWebhookSignature: jest.fn().mockReturnValue(signatureValid),
});

// ─── Builder do módulo ────────────────────────────────────────────────────────

async function buildModule(configOverride?: Partial<PaymentConfig>) {
  const configRepo = makeConfigRepo(configOverride);

  const module: TestingModule = await Test.createTestingModule({
    providers: [
      PaymentService,
      { provide: getRepositoryToken(PaymentConfig), useValue: configRepo },
      { provide: getRepositoryToken(Subscription), useValue: mockSubscriptionRepo() },
      { provide: getRepositoryToken(PaymentTransaction), useValue: mockTransactionRepo() },
      { provide: getRepositoryToken(Tenant), useValue: mockTenantRepo() },
      { provide: getRepositoryToken(Plan), useValue: mockPlanRepo() },
      { provide: getRepositoryToken(TenantTimelineEvent), useValue: mockTimelineRepo() },
      { provide: MercadoPagoGateway, useValue: makeGatewayMock(true) },
      { provide: PagSeguroGateway, useValue: makeGatewayMock(true) },
      { provide: PicPayGateway, useValue: makeGatewayMock(true) },
    ],
  }).compile();

  return { service: module.get<PaymentService>(PaymentService), configRepo };
}

// ─── Testes ──────────────────────────────────────────────────────────────────

describe('PaymentService — processWebhook — validação de assinatura', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  // ── Cenário 1: requireSignature=true, gateway sem webhookSecret ───────────

  it('deve rejeitar webhook quando PAYMENT_WEBHOOK_REQUIRE_SIGNATURE=true e gateway sem webhookSecret (MISCONFIGURED)', async () => {
    process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE = 'true';

    const { service } = await buildModule({ webhookSecret: null as any });

    await expect(
      service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment', data: { id: '1' } }, 'any-sig'),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment', data: { id: '1' } }, 'any-sig'),
    ).rejects.toThrow('webhookSecret ausente');
  });

  // ── Cenário 2: requireSignature=true, sem header de assinatura ────────────

  it('deve rejeitar webhook sem assinatura quando requireSignature=true', async () => {
    process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE = 'true';

    const { service } = await buildModule({ webhookSecret: 'my-secret' });

    await expect(
      service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' }, undefined),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' }, undefined),
    ).rejects.toThrow('Assinatura do webhook obrigatória');
  });

  // ── Cenário 3: requireSignature=true, assinatura inválida ─────────────────

  it('deve rejeitar webhook com assinatura inválida quando requireSignature=true', async () => {
    process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE = 'true';

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentService,
        {
          provide: getRepositoryToken(PaymentConfig),
          useValue: makeConfigRepo({ webhookSecret: 'correct-secret' }),
        },
        { provide: getRepositoryToken(Subscription), useValue: mockSubscriptionRepo() },
        { provide: getRepositoryToken(PaymentTransaction), useValue: mockTransactionRepo() },
        { provide: getRepositoryToken(Tenant), useValue: mockTenantRepo() },
        { provide: getRepositoryToken(Plan), useValue: mockPlanRepo() },
        { provide: getRepositoryToken(TenantTimelineEvent), useValue: mockTimelineRepo() },
        { provide: MercadoPagoGateway, useValue: makeGatewayMock(false) },
        { provide: PagSeguroGateway, useValue: makeGatewayMock(false) },
        { provide: PicPayGateway, useValue: makeGatewayMock(false) },
      ],
    }).compile();

    const service = module.get<PaymentService>(PaymentService);

    await expect(
      service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' }, 'wrong-signature'),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' }, 'wrong-signature'),
    ).rejects.toThrow('Assinatura do webhook inválida');
  });

  // ── Cenário 4: requireSignature=true, assinatura válida ───────────────────

  it('deve processar webhook com assinatura válida quando requireSignature=true', async () => {
    process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE = 'true';

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentService,
        {
          provide: getRepositoryToken(PaymentConfig),
          useValue: makeConfigRepo({ webhookSecret: 'correct-secret' }),
        },
        { provide: getRepositoryToken(Subscription), useValue: mockSubscriptionRepo() },
        { provide: getRepositoryToken(PaymentTransaction), useValue: mockTransactionRepo() },
        { provide: getRepositoryToken(Tenant), useValue: mockTenantRepo() },
        { provide: getRepositoryToken(Plan), useValue: mockPlanRepo() },
        { provide: MercadoPagoGateway, useValue: makeGatewayMock(true) },
        { provide: PagSeguroGateway, useValue: makeGatewayMock(true) },
        { provide: PicPayGateway, useValue: makeGatewayMock(true) },
      ],
    }).compile();

    const service = module.get<PaymentService>(PaymentService);

    await expect(
      service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' }, 'valid-signature'),
    ).resolves.not.toThrow();
  });

  // ── Cenário 5: requireSignature=false (dev/fallback) ──────────────────────

  it('não deve bloquear webhook quando PAYMENT_WEBHOOK_REQUIRE_SIGNATURE=false', async () => {
    process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE = 'false';

    const { service } = await buildModule({ webhookSecret: null as any });

    await expect(
      service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' }, undefined),
    ).resolves.not.toThrow();
  });

  // ── Cenário 6: log não deve expor payload completo ────────────────────────

  it('não deve expor payload completo nos logs ao rejeitar webhook', async () => {
    process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE = 'true';

    const { service } = await buildModule({ webhookSecret: 'secret' });
    const loggerWarnSpy = jest.spyOn((service as any).logger, 'warn');

    try {
      await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment', sensitiveData: 'SECRET_VALUE' }, undefined);
    } catch {
      // esperado
    }

    const logMessages = loggerWarnSpy.mock.calls.map((c) => JSON.stringify(c));
    for (const msg of logMessages) {
      expect(msg).not.toContain('SECRET_VALUE');
      expect(msg).not.toContain('sensitiveData');
    }
  });
});

describe('PaymentService — processWebhook — correlação Mercado Pago e transições', () => {
  const originalEnv = process.env;
  const transactionId = '11111111-1111-4111-8111-111111111111';

  beforeEach(() => {
    process.env = { ...originalEnv, PAYMENT_WEBHOOK_REQUIRE_SIGNATURE: 'false' };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  async function buildCorrelationModule() {
    const configRepo = makeConfigRepo();
    const transactionRepo = mockTransactionRepo();
    const subscriptionRepo = mockSubscriptionRepo();
    const tenantRepo = mockTenantRepo();
    const timelineRepo = mockTimelineRepo();
    const mercadoPagoGateway = makeGatewayMock(true);

    const module = await Test.createTestingModule({
      providers: [
        PaymentService,
        { provide: getRepositoryToken(PaymentConfig), useValue: configRepo },
        { provide: getRepositoryToken(Subscription), useValue: subscriptionRepo },
        { provide: getRepositoryToken(PaymentTransaction), useValue: transactionRepo },
        { provide: getRepositoryToken(Tenant), useValue: tenantRepo },
        { provide: getRepositoryToken(Plan), useValue: mockPlanRepo() },
        { provide: getRepositoryToken(TenantTimelineEvent), useValue: timelineRepo },
        { provide: MercadoPagoGateway, useValue: mercadoPagoGateway },
        { provide: PagSeguroGateway, useValue: makeGatewayMock(true) },
        { provide: PicPayGateway, useValue: makeGatewayMock(true) },
      ],
    }).compile();

    return {
      service: module.get<PaymentService>(PaymentService),
      transactionRepo,
      subscriptionRepo,
      tenantRepo,
      timelineRepo,
      mercadoPagoGateway,
    };
  }

  function makeTransaction(overrides: Partial<PaymentTransaction> = {}) {
    return {
      id: transactionId,
      tenantId: 'tenant-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      type: TransactionType.UPGRADE,
      status: TransactionStatus.PENDING,
      externalPaymentId: 'pref-123',
      metadata: { targetPlan: 'PRO' },
      ...overrides,
    } as PaymentTransaction;
  }

  it('renova a partir do fim do período atual apenas para cobrança concluída e aprovada', async () => {
    const { service, subscriptionRepo, transactionRepo, tenantRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const subscription = {
      id: 'subscription-local-1',
      tenantId: 'tenant-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'preapproval-456',
      status: SubscriptionStatus.ACTIVE,
      billingCycle: BillingCycle.MONTHLY,
      price: 199,
      planIdSnapshot: '55555555-5555-4555-8555-555555555555',
      planCodeSnapshot: 'PRO',
      planNameSnapshot: 'Pro Snapshot',
      billingCycleSnapshot: BillingCycle.MONTHLY,
      unitAmountSnapshot: 199,
      currencySnapshot: 'BRL',
      currentPeriodStart: new Date('2027-01-01T00:00:00.000Z'),
      currentPeriodEnd: new Date('2027-02-01T00:00:00.000Z'),
    } as unknown as Subscription;
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    transactionRepo.create.mockImplementation((transaction) => transaction);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'created',
      providerEventId: 'authorized-payment-456',
      subscriptionId: 'preapproval-456',
      status: 'processed',
      authorizedPayment: {
        id: 'authorized-payment-456',
        status: 'processed',
        summarized: 'done',
        paymentId: 'payment-789',
        paymentStatus: 'approved',
        amount: 199,
        currency: 'BRL',
      },
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {
      type: 'subscription_authorized_payment',
      data: { id: 'authorized-payment-456' },
    });

    expect(mercadoPagoGateway.getPaymentStatus).toHaveBeenCalledWith('payment-789');
    expect(transactionRepo.create).toHaveBeenCalledWith(expect.objectContaining({
      subscriptionId: 'subscription-local-1',
      tenantId: 'tenant-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      type: TransactionType.RENEWAL,
      status: TransactionStatus.APPROVED,
      externalTransactionId: 'authorized-payment-456',
      externalPaymentId: 'payment-789',
      planIdSnapshot: '55555555-5555-4555-8555-555555555555',
      planCodeSnapshot: 'PRO',
      planNameSnapshot: 'Pro Snapshot',
      billingCycleSnapshot: BillingCycle.MONTHLY,
      unitAmountSnapshot: 199,
      currencySnapshot: 'BRL',
      amount: 199,
      currency: 'BRL',
    }));
    expect(transactionRepo.save).toHaveBeenCalledTimes(1);
    expect(subscriptionRepo.save).toHaveBeenCalledTimes(1);
    expect(subscription.status).toBe(SubscriptionStatus.ACTIVE);
    expect(subscription.currentPeriodStart).toEqual(new Date('2027-02-01T00:00:00.000Z'));
    expect(subscription.currentPeriodEnd).toEqual(new Date('2027-03-01T00:00:00.000Z'));
    expect(tenantRepo.save).not.toHaveBeenCalled();
  });

  it('ignora cobrança aprovada anterior ao período atual mesmo se a notificação chegar atrasada', async () => {
    const { service, subscriptionRepo, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const subscription = {
      id: 'subscription-local-1',
      tenantId: 'tenant-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'preapproval-456',
      status: SubscriptionStatus.ACTIVE,
      billingCycle: BillingCycle.MONTHLY,
      price: 199,
      unitAmountSnapshot: 199,
      currencySnapshot: 'BRL',
      currentPeriodStart: new Date('2027-01-01T00:00:00.000Z'),
      currentPeriodEnd: new Date('2027-02-01T00:00:00.000Z'),
    } as Subscription;
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'updated',
      subscriptionId: 'preapproval-456',
      authorizedPayment: {
        id: 'authorized-payment-456',
        status: 'processed',
        summarized: 'done',
        paymentId: 'payment-789',
        paymentStatus: 'approved',
        amount: 199,
        currency: 'BRL',
      },
    });
    mercadoPagoGateway.getPaymentStatus.mockResolvedValue({
      status: 'approved',
      rawResponse: {
        id: 'payment-789',
        status: 'approved',
        date_approved: '2026-12-15T10:15:00.000Z',
      },
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {
      type: 'subscription_authorized_payment',
      data: { id: 'authorized-payment-456' },
    });

    expect(mercadoPagoGateway.getPaymentStatus).toHaveBeenCalledWith('payment-789');
    expect(transactionRepo.save).not.toHaveBeenCalled();
    expect(subscriptionRepo.save).not.toHaveBeenCalled();
    expect(subscription.currentPeriodEnd).toEqual(new Date('2027-02-01T00:00:00.000Z'));
  });

  it('persists an approved charge without clearing a pending cancellation request', async () => {
    const { service, subscriptionRepo, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const pendingCancellation = {
      status: 'pending',
      requestedAt: '2027-01-10T00:00:00.000Z',
      attemptCount: 1,
    };
    const subscription = {
      id: 'subscription-local-1',
      tenantId: 'tenant-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'preapproval-456',
      status: SubscriptionStatus.ACTIVE,
      billingCycle: BillingCycle.MONTHLY,
      price: 199,
      unitAmountSnapshot: 199,
      currencySnapshot: 'BRL',
      currentPeriodStart: new Date('2027-01-01T00:00:00.000Z'),
      currentPeriodEnd: new Date('2027-02-01T00:00:00.000Z'),
      metadata: { cancellation: pendingCancellation },
    } as unknown as Subscription;
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    transactionRepo.create.mockImplementation((transaction) => transaction);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'updated',
      subscriptionId: 'preapproval-456',
      authorizedPayment: {
        id: 'authorized-payment-456',
        status: 'processed',
        summarized: 'done',
        paymentId: 'payment-789',
        paymentStatus: 'approved',
        amount: 199,
        currency: 'BRL',
      },
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {
      type: 'subscription_authorized_payment',
      data: { id: 'authorized-payment-456' },
    });

    expect(transactionRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      type: TransactionType.RENEWAL,
      status: TransactionStatus.APPROVED,
      externalTransactionId: 'authorized-payment-456',
    }));
    expect(subscription.status).toBe(SubscriptionStatus.ACTIVE);
    expect(subscription.metadata.cancellation).toEqual(pendingCancellation);
    expect(subscriptionRepo.save).toHaveBeenCalledTimes(1);
  });

  it('records a charge that transitions from pending to approved exactly once', async () => {
    const { service, subscriptionRepo, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const subscription = {
      id: 'subscription-local-1',
      tenantId: 'tenant-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'preapproval-456',
      status: SubscriptionStatus.ACTIVE,
      billingCycle: BillingCycle.MONTHLY,
      price: 199,
      unitAmountSnapshot: 199,
      currencySnapshot: 'BRL',
      currentPeriodStart: new Date('2027-01-01T00:00:00.000Z'),
      currentPeriodEnd: new Date('2027-02-01T00:00:00.000Z'),
    } as Subscription;
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    const savedRenewals: PaymentTransaction[] = [];
    transactionRepo.findOne.mockImplementation((options) =>
      savedRenewals.find((renewal) =>
        renewal.gateway === options?.where?.gateway &&
        renewal.externalTransactionId === options?.where?.externalTransactionId &&
        renewal.type === options?.where?.type,
      ) || null,
    );
    transactionRepo.create.mockImplementation((transaction) => transaction);
    transactionRepo.save.mockImplementation(async (renewal) => {
      savedRenewals.push(renewal);
      return renewal;
    });
    subscriptionRepo.save.mockImplementation(async (saved) => saved);
    mercadoPagoGateway.processWebhook
      .mockResolvedValueOnce({
        gateway: PaymentGateway.MERCADO_PAGO,
        event: 'updated',
        subscriptionId: 'preapproval-456',
        authorizedPayment: {
          id: 'authorized-payment-456',
          status: 'processed',
          summarized: 'pending',
          paymentId: 'payment-789',
          paymentStatus: 'pending',
          amount: 199,
          currency: 'BRL',
        },
      })
      .mockResolvedValueOnce({
        gateway: PaymentGateway.MERCADO_PAGO,
        event: 'updated',
        subscriptionId: 'preapproval-456',
        authorizedPayment: {
          id: 'authorized-payment-456',
          status: 'processed',
          summarized: 'done',
          paymentId: 'payment-789',
          paymentStatus: 'approved',
          amount: 199,
          currency: 'BRL',
        },
      });

    const payload = {
      type: 'subscription_authorized_payment',
      data: { id: 'authorized-payment-456' },
    };
    await service.processWebhook(PaymentGateway.MERCADO_PAGO, payload);
    expect(transactionRepo.save).not.toHaveBeenCalled();
    expect(subscriptionRepo.save).not.toHaveBeenCalled();

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, payload);

    expect(transactionRepo.save).toHaveBeenCalledTimes(1);
    expect(subscriptionRepo.save).toHaveBeenCalledTimes(1);
    expect(savedRenewals).toHaveLength(1);
    expect(savedRenewals[0]).toMatchObject({
      status: TransactionStatus.APPROVED,
      externalTransactionId: 'authorized-payment-456',
    });
  });

  it('não altera estado quando não encontra assinatura local para o gateway', async () => {
    const { service, subscriptionRepo, transactionRepo, tenantRepo, mercadoPagoGateway } = await buildCorrelationModule();
    subscriptionRepo.findOne.mockResolvedValue(null);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'updated',
      providerEventId: 'authorized-payment-456',
      subscriptionId: 'preapproval-456',
      status: 'processed',
      authorizedPayment: {
        id: 'authorized-payment-456',
        status: 'processed',
        summarized: 'done',
        paymentId: 'payment-789',
        paymentStatus: 'approved',
        amount: 199,
        currency: 'BRL',
      },
    });

    await expect(
      service.processWebhook(PaymentGateway.MERCADO_PAGO, {
        type: 'subscription_authorized_payment',
        data: { id: 'authorized-payment-456' },
      }),
    ).resolves.toBeUndefined();

    expect(subscriptionRepo.findOne).toHaveBeenCalledWith({
      where: {
        externalSubscriptionId: 'preapproval-456',
        gateway: PaymentGateway.MERCADO_PAGO,
      },
    });
    expect(subscriptionRepo.save).not.toHaveBeenCalled();
    expect(transactionRepo.save).not.toHaveBeenCalled();
    expect(tenantRepo.save).not.toHaveBeenCalled();
  });

  it.each([
    { amount: 198, currency: 'BRL' },
    { amount: 199, currency: 'USD' },
  ])('não renova com valor/moeda divergente $amount/$currency', async ({ amount, currency }) => {
    const { service, subscriptionRepo, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const subscription = {
      id: 'subscription-local-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'preapproval-456',
      status: SubscriptionStatus.ACTIVE,
      billingCycle: BillingCycle.MONTHLY,
      price: 199,
      unitAmountSnapshot: 199,
      currencySnapshot: 'BRL',
      currentPeriodEnd: new Date('2027-02-01T00:00:00.000Z'),
    } as Subscription;
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'updated',
      subscriptionId: 'preapproval-456',
      status: 'processed',
      authorizedPayment: {
        id: 'authorized-payment-456',
        status: 'processed',
        summarized: 'done',
        paymentId: 'payment-789',
        paymentStatus: 'approved',
        amount,
        currency,
      },
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {
      type: 'subscription_authorized_payment',
      data: { id: 'authorized-payment-456' },
    });

    expect(mercadoPagoGateway.getPaymentStatus).not.toHaveBeenCalled();
    expect(transactionRepo.save).not.toHaveBeenCalled();
    expect(subscriptionRepo.save).not.toHaveBeenCalled();
    expect(subscription.currentPeriodEnd).toEqual(new Date('2027-02-01T00:00:00.000Z'));
  });

  it.each([
    { summarized: 'pending', paymentStatus: 'approved' },
    { summarized: 'done', paymentStatus: 'rejected' },
    { summarized: 'done', paymentStatus: 'refunded' },
    { summarized: 'done', paymentStatus: 'charged_back' },
    { summarized: 'pending', paymentStatus: 'rejected' },
  ])('preserva o período para tentativa $summarized/$paymentStatus', async ({ summarized, paymentStatus }) => {
    const { service, subscriptionRepo, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const subscription = {
      id: 'subscription-local-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'preapproval-456',
      status: SubscriptionStatus.ACTIVE,
      billingCycle: BillingCycle.MONTHLY,
      currentPeriodEnd: new Date('2027-02-01T00:00:00.000Z'),
    } as Subscription;
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'updated',
      subscriptionId: 'preapproval-456',
      status: 'recycling',
      authorizedPayment: {
        id: 'authorized-payment-456',
        status: 'recycling',
        summarized,
        paymentId: 'payment-789',
        paymentStatus,
        amount: 199,
        currency: 'BRL',
      },
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {
      type: 'subscription_authorized_payment',
      data: { id: 'authorized-payment-456' },
    });

    expect(mercadoPagoGateway.getPaymentStatus).not.toHaveBeenCalled();
    expect(transactionRepo.save).not.toHaveBeenCalled();
    expect(subscriptionRepo.save).not.toHaveBeenCalled();
    expect(subscription.currentPeriodEnd).toEqual(new Date('2027-02-01T00:00:00.000Z'));
  });

  it('ancora pagamento atrasado em date_approved e renova a partir dessa data', async () => {
    const { service, subscriptionRepo, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const subscription = {
      id: 'subscription-local-1',
      tenantId: 'tenant-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'preapproval-456',
      status: SubscriptionStatus.ACTIVE,
      billingCycle: BillingCycle.MONTHLY,
      price: 199,
      unitAmountSnapshot: 199,
      currencySnapshot: 'BRL',
      currentPeriodEnd: new Date('2026-10-31T00:00:00.000Z'),
    } as Subscription;
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    transactionRepo.create.mockImplementation((transaction) => transaction);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'updated',
      subscriptionId: 'preapproval-456',
      status: 'processed',
      authorizedPayment: {
        id: 'authorized-payment-456',
        status: 'processed',
        summarized: 'done',
        paymentId: 'payment-789',
        paymentStatus: 'approved',
        amount: 199,
        currency: 'BRL',
      },
    });
    mercadoPagoGateway.getPaymentStatus.mockResolvedValue({
      status: 'approved',
      rawResponse: {
        id: 'payment-789',
        status: 'approved',
        date_approved: '2026-12-15T10:15:00.000Z',
      },
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {
      type: 'subscription_authorized_payment',
      data: { id: 'authorized-payment-456' },
    });

    expect(mercadoPagoGateway.getPaymentStatus).toHaveBeenCalledWith('payment-789');
    expect(subscription.currentPeriodStart).toEqual(new Date('2026-12-15T10:15:00.000Z'));
    expect(subscription.currentPeriodEnd).toEqual(new Date('2027-01-15T10:15:00.000Z'));
    expect(transactionRepo.save).toHaveBeenCalledTimes(1);
    expect(subscriptionRepo.save).toHaveBeenCalledTimes(1);
  });

  it('reconsulta date_approved se o período vence entre a leitura e o lock', async () => {
    const { service, subscriptionRepo, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const subscription = {
      id: 'subscription-local-1',
      tenantId: 'tenant-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'preapproval-456',
      status: SubscriptionStatus.ACTIVE,
      billingCycle: BillingCycle.MONTHLY,
      price: 199,
      unitAmountSnapshot: 199,
      currencySnapshot: 'BRL',
      currentPeriodEnd: new Date('2027-01-01T00:00:00.000Z'),
    } as Subscription;
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    transactionRepo.create.mockImplementation((transaction) => transaction);
    let renewalLookupCount = 0;
    transactionRepo.findOne.mockImplementation(() => {
      renewalLookupCount += 1;
      if (renewalLookupCount === 2) {
        subscription.currentPeriodEnd = new Date('2026-10-31T00:00:00.000Z');
      }
      return null;
    });
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'updated',
      subscriptionId: 'preapproval-456',
      status: 'processed',
      authorizedPayment: {
        id: 'authorized-payment-456',
        status: 'processed',
        summarized: 'done',
        paymentId: 'payment-789',
        paymentStatus: 'approved',
        amount: 199,
        currency: 'BRL',
      },
    });
    mercadoPagoGateway.getPaymentStatus.mockResolvedValue({
      status: 'approved',
      rawResponse: {
        id: 'payment-789',
        status: 'approved',
        date_approved: '2026-12-15T10:15:00.000Z',
      },
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {
      type: 'subscription_authorized_payment',
      data: { id: 'authorized-payment-456' },
    });

    expect(mercadoPagoGateway.getPaymentStatus).toHaveBeenCalledWith('payment-789');
    expect(subscription.currentPeriodStart).toEqual(new Date('2026-12-15T10:15:00.000Z'));
    expect(subscription.currentPeriodEnd).toEqual(new Date('2027-01-15T10:15:00.000Z'));
    expect(transactionRepo.save).toHaveBeenCalledTimes(1);
    expect(subscriptionRepo.save).toHaveBeenCalledTimes(1);
  });

  it('rejeita o resultado de pagamento atrasado quando o ID consultado diverge', async () => {
    const { service, subscriptionRepo, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const subscription = {
      id: 'subscription-local-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'preapproval-456',
      status: SubscriptionStatus.ACTIVE,
      billingCycle: BillingCycle.MONTHLY,
      price: 199,
      unitAmountSnapshot: 199,
      currencySnapshot: 'BRL',
      currentPeriodEnd: new Date('2026-10-31T00:00:00.000Z'),
    } as Subscription;
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'updated',
      subscriptionId: 'preapproval-456',
      status: 'processed',
      authorizedPayment: {
        id: 'authorized-payment-456',
        status: 'processed',
        summarized: 'done',
        paymentId: 'payment-789',
        paymentStatus: 'approved',
        amount: 199,
        currency: 'BRL',
      },
    });
    mercadoPagoGateway.getPaymentStatus.mockResolvedValue({
      status: 'approved',
      rawResponse: {
        id: 'another-payment',
        status: 'approved',
        date_approved: '2026-12-15T10:15:00.000Z',
      },
    });

    await expect(
      service.processWebhook(PaymentGateway.MERCADO_PAGO, {
        type: 'subscription_authorized_payment',
        data: { id: 'authorized-payment-456' },
      }),
    ).rejects.toThrow('Resposta inválida do Mercado Pago ao confirmar pagamento da renovação');
    expect(transactionRepo.save).not.toHaveBeenCalled();
    expect(subscriptionRepo.save).not.toHaveBeenCalled();
  });

  it('não renova período vencido se o pagamento consultado deixou de estar aprovado', async () => {
    const { service, subscriptionRepo, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const subscription = {
      id: 'subscription-local-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'preapproval-456',
      status: SubscriptionStatus.ACTIVE,
      billingCycle: BillingCycle.MONTHLY,
      currentPeriodEnd: new Date('2026-10-31T00:00:00.000Z'),
    } as Subscription;
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'updated',
      subscriptionId: 'preapproval-456',
      status: 'processed',
      authorizedPayment: {
        id: 'authorized-payment-456',
        status: 'processed',
        summarized: 'done',
        paymentId: 'payment-789',
        paymentStatus: 'approved',
        amount: 199,
        currency: 'BRL',
      },
    });
    mercadoPagoGateway.getPaymentStatus.mockResolvedValue({
      status: 'rejected',
      rawResponse: { id: 'payment-789', status: 'rejected' },
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {
      type: 'subscription_authorized_payment',
      data: { id: 'authorized-payment-456' },
    });

    expect(transactionRepo.save).not.toHaveBeenCalled();
    expect(subscriptionRepo.save).not.toHaveBeenCalled();
    expect(subscription.currentPeriodEnd).toEqual(new Date('2026-10-31T00:00:00.000Z'));
  });

  it('deduplica cobranças repetidas e fora de ordem pela identidade gateway + charge ID', async () => {
    const { service, subscriptionRepo, transactionRepo, tenantRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const subscription = {
      id: 'subscription-local-1',
      tenantId: 'tenant-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'preapproval-456',
      status: SubscriptionStatus.ACTIVE,
      billingCycle: BillingCycle.MONTHLY,
      price: 199,
      unitAmountSnapshot: 199,
      currencySnapshot: 'BRL',
      currentPeriodEnd: new Date('2027-02-01T00:00:00.000Z'),
    } as Subscription;
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    const savedRenewals: PaymentTransaction[] = [];
    transactionRepo.findOne.mockImplementation((options) => {
      if (options?.where?.type !== TransactionType.RENEWAL) return null;
      return savedRenewals.find(
        (renewal) => renewal.gateway === options.where.gateway &&
          renewal.externalTransactionId === options.where.externalTransactionId,
      ) || null;
    });
    transactionRepo.create.mockImplementation((transaction) => transaction);
    transactionRepo.save.mockImplementation(async (renewal) => {
      savedRenewals.push(renewal);
      return renewal;
    });
    subscriptionRepo.save.mockImplementation(async (saved) => saved);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'created',
      providerEventId: 'authorized-payment-456',
      subscriptionId: 'preapproval-456',
      status: 'processed',
      authorizedPayment: {
        id: 'authorized-payment-456',
        status: 'processed',
        summarized: 'done',
        lastModified: '2026-01-31T10:15:00.000Z',
        paymentId: 'payment-789',
        paymentStatus: 'approved',
        amount: 199,
        currency: 'BRL',
      },
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {
      type: 'subscription_authorized_payment',
      action: 'updated',
      data: { id: 'authorized-payment-456' },
    });
    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {
      type: 'subscription_authorized_payment',
      action: 'created',
      data: { id: 'authorized-payment-456' },
    });

    expect(transactionRepo.save).toHaveBeenCalledTimes(1);
    expect(subscriptionRepo.save).toHaveBeenCalledTimes(1);
    expect(tenantRepo.save).not.toHaveBeenCalled();
    expect(subscription.status).toBe(SubscriptionStatus.ACTIVE);
    expect(subscription.currentPeriodStart).toEqual(new Date('2027-02-01T00:00:00.000Z'));
    expect(subscription.currentPeriodEnd).toEqual(new Date('2027-03-01T00:00:00.000Z'));
  });

  it('correlaciona pelo externalReference, preserva preference ID e salva payment ID real', async () => {
    const { service, transactionRepo, tenantRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const transaction = makeTransaction();
    transactionRepo.findOne.mockResolvedValue(transaction);
    tenantRepo.findOne.mockResolvedValue({ id: 'tenant-1', nome: 'Pub Teste', plano: 'BASIC' });
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'payment',
      paymentId: 'pay-456',
      externalReference: transactionId,
      status: 'approved',
      rawStatus: 'approved',
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' });

    expect(transactionRepo.findOne).toHaveBeenCalledWith({ where: { id: transactionId } });
    expect(transaction.externalPaymentId).toBe('pay-456');
    expect(transaction.metadata).toEqual(expect.objectContaining({
      mercadoPagoPreferenceId: 'pref-123',
      mercadoPagoPaymentId: 'pay-456',
    }));
    expect(transaction.status).toBe(TransactionStatus.APPROVED);
    expect(transaction.gatewayResponse).toEqual({
      event: 'payment',
      status: 'approved',
      rawStatus: 'approved',
      paymentId: 'pay-456',
    });
  });

  it('webhook aprovado não altera snapshot financeiro da transação', async () => {
    const { service, transactionRepo, tenantRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const catalogUpdatedAt = new Date('2026-04-01T10:00:00.000Z');
    const transaction = makeTransaction({
      planIdSnapshot: '55555555-5555-4555-8555-555555555555',
      planCodeSnapshot: 'BASIC',
      planNameSnapshot: 'Básico',
      billingCycleSnapshot: 'monthly',
      unitAmountSnapshot: 49,
      currencySnapshot: 'BRL',
      catalogUpdatedAtSnapshot: catalogUpdatedAt,
    });
    transactionRepo.findOne.mockResolvedValue(transaction);
    tenantRepo.findOne.mockResolvedValue({ id: 'tenant-1', nome: 'Pub Teste', plano: 'FREE' });
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'payment',
      paymentId: 'pay-456',
      externalReference: transactionId,
      status: 'approved',
      rawStatus: 'approved',
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' });

    expect(transaction).toEqual(expect.objectContaining({
      planIdSnapshot: '55555555-5555-4555-8555-555555555555',
      planCodeSnapshot: 'BASIC',
      planNameSnapshot: 'Básico',
      billingCycleSnapshot: 'monthly',
      unitAmountSnapshot: 49,
      currencySnapshot: 'BRL',
      catalogUpdatedAtSnapshot: catalogUpdatedAt,
    }));
  });

  it('preserva metadata de preferência criada no checkout', async () => {
    const transactionRepo = mockTransactionRepo();
    (transactionRepo.create as jest.Mock).mockImplementation((value) => value);
    (transactionRepo.save as jest.Mock).mockImplementation(async (value) => value);
    const tenantRepo = {
      ...mockTenantRepo(),
      findOne: jest.fn().mockResolvedValue({ id: 'tenant-1', nome: 'Pub Teste', plano: 'BASIC' }),
    };
    const gateway = {
      ...makeGatewayMock(true),
      createPayment: jest.fn().mockResolvedValue({
        success: true,
        paymentId: 'pref-789',
        status: 'pending',
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentService,
        { provide: getRepositoryToken(PaymentConfig), useValue: makeConfigRepo({}) },
        { provide: getRepositoryToken(Subscription), useValue: mockSubscriptionRepo() },
        { provide: getRepositoryToken(PaymentTransaction), useValue: transactionRepo },
        { provide: getRepositoryToken(Tenant), useValue: tenantRepo },
        { provide: getRepositoryToken(Plan), useValue: mockPlanRepo() },
        { provide: MercadoPagoGateway, useValue: gateway },
        { provide: PagSeguroGateway, useValue: makeGatewayMock(true) },
        { provide: PicPayGateway, useValue: makeGatewayMock(true) },
      ],
    }).compile();

    const checkoutService = module.get<PaymentService>(PaymentService);

    await checkoutService.createPlanCheckout(
      'tenant-1',
      'PRO' as any,
      'monthly' as any,
      PaymentGateway.MERCADO_PAGO,
      { email: 'a@b.com', name: 'Test' },
      { success: '/', failure: '/', webhook: '/webhook' },
    );

    expect(transactionRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        externalPaymentId: 'pref-789',
        metadata: expect.objectContaining({
          mercadoPagoPreferenceId: 'pref-789',
        }),
      }),
    );
  });

  it('reutiliza checkout criado sem chamar o gateway novamente', async () => {
    const transactionRepo = mockTransactionRepo();
    const existingTransaction = {
      id: 'tx-existing',
      tenantId: 'tenant-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      type: TransactionType.UPGRADE,
      status: TransactionStatus.PENDING,
      amount: 199,
      externalPaymentId: 'pref-existing',
      checkoutCreationState: CheckoutCreationState.CREATED,
      metadata: {
        targetPlan: 'PRO',
        billingCycle: 'monthly',
        checkoutUrl: 'https://checkout.example/pref-existing',
      },
    };
    (transactionRepo.findOne as jest.Mock).mockResolvedValue(existingTransaction);
    const tenantRepo = {
      ...mockTenantRepo(),
      findOne: jest.fn().mockResolvedValue({ id: 'tenant-1', nome: 'Pub Teste', plano: 'BASIC' }),
    };
    const gateway = {
      ...makeGatewayMock(true),
      createPayment: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentService,
        { provide: getRepositoryToken(PaymentConfig), useValue: makeConfigRepo({}) },
        { provide: getRepositoryToken(Subscription), useValue: mockSubscriptionRepo() },
        { provide: getRepositoryToken(PaymentTransaction), useValue: transactionRepo },
        { provide: getRepositoryToken(Tenant), useValue: tenantRepo },
        { provide: getRepositoryToken(Plan), useValue: mockPlanRepo() },
        { provide: MercadoPagoGateway, useValue: gateway },
        { provide: PagSeguroGateway, useValue: makeGatewayMock(true) },
        { provide: PicPayGateway, useValue: makeGatewayMock(true) },
      ],
    }).compile();

    const checkoutService = module.get<PaymentService>(PaymentService);

    const result = await checkoutService.createPlanCheckout(
      'tenant-1',
      'PRO' as any,
      'monthly' as any,
      PaymentGateway.MERCADO_PAGO,
      { email: 'a@b.com', name: 'Test' },
      { success: '/', failure: '/', webhook: '/webhook' },
      'checkout-key-1',
    );

    expect(gateway.createPayment).not.toHaveBeenCalled();
    expect(transactionRepo.create).not.toHaveBeenCalled();
    expect(result).toEqual(
      expect.objectContaining({
        success: true,
        paymentId: 'pref-existing',
        transactionId: 'tx-existing',
        checkoutUrl: 'https://checkout.example/pref-existing',
      }),
    );
  });

  it('retorna em andamento após violação esperada de chave única sem chamar gateway', async () => {
    const transactionRepo = mockTransactionRepo();
    const concurrentTransaction = {
      id: 'tx-concurrent',
      tenantId: 'tenant-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      type: TransactionType.UPGRADE,
      status: TransactionStatus.PENDING,
      amount: 199,
      checkoutCreationState: CheckoutCreationState.CREATING,
      clientIdempotencyKey: 'checkout-key-1',
      idempotencyRequestHash: 'will-be-set',
      metadata: {
        targetPlan: 'PRO',
        billingCycle: 'monthly',
      },
    };
    (transactionRepo.create as jest.Mock).mockImplementation((value) => value);
    (transactionRepo.findOne as jest.Mock)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(concurrentTransaction);
    (transactionRepo.save as jest.Mock).mockRejectedValueOnce({
      code: '23505',
      constraint: 'ux_payment_transactions_active_upgrade_per_tenant',
    });
    const tenantRepo = {
      ...mockTenantRepo(),
      findOne: jest.fn().mockResolvedValue({ id: 'tenant-1', nome: 'Pub Teste', plano: 'BASIC' }),
    };
    const gateway = {
      ...makeGatewayMock(true),
      createPayment: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentService,
        { provide: getRepositoryToken(PaymentConfig), useValue: makeConfigRepo({}) },
        { provide: getRepositoryToken(Subscription), useValue: mockSubscriptionRepo() },
        { provide: getRepositoryToken(PaymentTransaction), useValue: transactionRepo },
        { provide: getRepositoryToken(Tenant), useValue: tenantRepo },
        { provide: getRepositoryToken(Plan), useValue: mockPlanRepo() },
        { provide: MercadoPagoGateway, useValue: gateway },
        { provide: PagSeguroGateway, useValue: makeGatewayMock(true) },
        { provide: PicPayGateway, useValue: makeGatewayMock(true) },
      ],
    }).compile();

    const checkoutService = module.get<PaymentService>(PaymentService);

    await expect(
      checkoutService.createPlanCheckout(
        'tenant-1',
        'PRO' as any,
        'monthly' as any,
        PaymentGateway.MERCADO_PAGO,
        { email: 'a@b.com', name: 'Test' },
        { success: '/', failure: '/', webhook: '/webhook' },
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'CHECKOUT_ALREADY_IN_PROGRESS' }),
    });

    expect(gateway.createPayment).not.toHaveBeenCalled();
  });

  it('ativa o plano e invalida cache somente na transição real para APPROVED', async () => {
    const { service, transactionRepo, tenantRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const transaction = makeTransaction();
    transactionRepo.findOne.mockResolvedValue(transaction);
    const tenant = { id: 'tenant-1', nome: 'Pub Teste', plano: 'BASIC' };
    tenantRepo.findOne.mockResolvedValue(tenant);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'payment',
      paymentId: 'pay-456',
      externalReference: transactionId,
      status: 'approved',
    });
    const invalidateSpy = jest.spyOn(require('../../../common/tenant/guards/feature.guard').FeatureGuard, 'invalidateCache');

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' });
    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' });

    expect(transaction.status).toBe(TransactionStatus.APPROVED);
    expect(tenant.plano).toBe('PRO');
    expect(tenantRepo.save).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
  });

  it('ignora PENDING atrasado após APPROVED', async () => {
    const { service, transactionRepo, tenantRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const transaction = makeTransaction({ status: TransactionStatus.APPROVED, externalPaymentId: 'pay-456' });
    transactionRepo.findOne.mockResolvedValue(transaction);
    tenantRepo.findOne.mockResolvedValue({ id: 'tenant-1', nome: 'Pub Teste', plano: 'PRO' });
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'payment',
      paymentId: 'pay-456',
      externalReference: transactionId,
      status: 'pending',
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' });

    expect(transaction.status).toBe(TransactionStatus.APPROVED);
    expect(transactionRepo.save).not.toHaveBeenCalled();
    expect(tenantRepo.save).not.toHaveBeenCalled();
  });

  it('ignora PENDING atrasado após REJECTED', async () => {
    const { service, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const transaction = makeTransaction({ status: TransactionStatus.REJECTED, externalPaymentId: 'pay-456' });
    transactionRepo.findOne.mockResolvedValue(transaction);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'payment',
      paymentId: 'pay-456',
      externalReference: transactionId,
      status: 'pending',
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' });

    expect(transaction.status).toBe(TransactionStatus.REJECTED);
    expect(transactionRepo.save).not.toHaveBeenCalled();
  });

  it('não altera nada sem correlação válida', async () => {
    const { service, transactionRepo, tenantRepo, mercadoPagoGateway } = await buildCorrelationModule();
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'payment',
      paymentId: 'pay-456',
      externalReference: '22222222-2222-4222-8222-222222222222',
      status: 'approved',
    });

    await expect(service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' })).resolves.toBeUndefined();

    expect(transactionRepo.save).not.toHaveBeenCalled();
    expect(tenantRepo.save).not.toHaveBeenCalled();
  });

  it('não consulta o banco quando externalReference não é um UUID local válido', async () => {
    const { service, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'payment',
      paymentId: 'pay-456',
      externalReference: 'not-a-uuid',
      status: 'approved',
      rawStatus: 'approved',
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' });

    expect(transactionRepo.findOne).not.toHaveBeenCalled();
    expect(transactionRepo.save).not.toHaveBeenCalled();
  });

  it('mantém fallback legado por payment ID sem externalReference', async () => {
    const { service, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const transaction = makeTransaction({ externalPaymentId: 'pay-456' });
    transactionRepo.findOne.mockResolvedValue(transaction);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'payment',
      paymentId: 'pay-456',
      status: 'rejected',
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' });

    expect(transactionRepo.findOne).toHaveBeenCalledWith({ where: { externalPaymentId: 'pay-456' } });
    expect(transaction.status).toBe(TransactionStatus.REJECTED);
  });

  it('não sobrescreve paymentId real já confirmado quando o webhook chega com outro id', async () => {
    const { service, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const transaction = makeTransaction({
      status: TransactionStatus.APPROVED,
      externalPaymentId: 'pay-known',
      metadata: {
        targetPlan: 'PRO',
        mercadoPagoPreferenceId: 'pref-123',
        mercadoPagoPaymentId: 'pay-known',
      },
    });
    transactionRepo.findOne.mockResolvedValue(transaction);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'payment',
      paymentId: 'pay-other',
      externalReference: transactionId,
      status: 'approved',
      rawStatus: 'approved',
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' });

    expect(transaction.externalPaymentId).toBe('pay-known');
    expect(transaction.status).toBe(TransactionStatus.APPROVED);
    expect(transaction.metadata).toEqual(
      expect.objectContaining({
        mercadoPagoPreferenceId: 'pref-123',
        mercadoPagoPaymentId: 'pay-known',
      }),
    );
    expect(transactionRepo.save).not.toHaveBeenCalled();
  });

  it('não processa transação de gateway divergente', async () => {
    const { service, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const transaction = makeTransaction({ gateway: PaymentGateway.PAGSEGURO });
    transactionRepo.findOne.mockResolvedValue(transaction);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'payment',
      paymentId: 'pay-456',
      externalReference: transactionId,
      status: 'approved',
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' });

    expect(transaction.status).toBe(TransactionStatus.PENDING);
    expect(transactionRepo.save).not.toHaveBeenCalled();
  });

  it('ativa somente o tenant vinculado à transação correlacionada', async () => {
    const { service, transactionRepo, tenantRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const transaction = makeTransaction({ tenantId: 'tenant-isolado' });
    transactionRepo.findOne.mockResolvedValue(transaction);
    tenantRepo.findOne.mockResolvedValue({ id: 'tenant-isolado', nome: 'Pub Isolado', plano: 'BASIC' });
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'payment',
      paymentId: 'pay-456',
      externalReference: transactionId,
      status: 'approved',
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' });

    expect(tenantRepo.findOne).toHaveBeenCalledWith({ where: { id: 'tenant-isolado' } });
  });

  it('ativa assinatura local Mercado Pago ao receber status oficial active', async () => {
    const { service, subscriptionRepo, tenantRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const subscription: any = {
      tenantId: 'tenant-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'sub-456',
      status: SubscriptionStatus.PENDING,
      plano: 'PRO',
      billingCycle: BillingCycle.MONTHLY,
    };
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    tenantRepo.findOne.mockResolvedValue({ id: 'tenant-1', nome: 'Pub Teste', plano: 'BASIC' });
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'subscription_preapproval',
      subscriptionId: 'sub-456',
      status: 'active',
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'subscription_preapproval' });

    expect(subscription.status).toBe(SubscriptionStatus.ACTIVE);
    expect(subscription.currentPeriodStart).toBeInstanceOf(Date);
    expect(subscription.currentPeriodEnd).toBeInstanceOf(Date);
    expect(subscriptionRepo.save).toHaveBeenCalledWith(subscription);
    expect(tenantRepo.save).toHaveBeenCalledTimes(1);
  });

  it('converte trial NORMAL para ATIVO somente após assinatura paga ativa com período vigente', async () => {
    const { service, subscriptionRepo, transactionRepo, tenantRepo, timelineRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const subscription: any = {
      id: 'subscription-paid-trial', tenantId: 'tenant-1', gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'sub-paid-trial', status: SubscriptionStatus.PENDING, plano: 'PRO',
      billingCycle: BillingCycle.MONTHLY,
    };
    const tenant: any = {
      id: 'tenant-1', nome: 'Pub Trial', plano: 'FREE', status: TenantStatus.TRIAL,
      lifecycleType: LifecycleType.NORMAL, trialEndsAt: new Date(Date.now() + 86_400_000),
    };
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    transactionRepo.findOne.mockResolvedValue({ id: 'payment-approved', status: TransactionStatus.APPROVED });
    tenantRepo.findOne.mockResolvedValue(tenant);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO, event: 'subscription_preapproval', subscriptionId: 'sub-paid-trial', status: 'active',
      periodStart: new Date().toISOString(), periodEnd: new Date(Date.now() + 2_592_000_000).toISOString(),
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'subscription_preapproval' });

    expect(subscription.status).toBe(SubscriptionStatus.ACTIVE);
    expect(tenant.plano).toBe('PRO');
    expect(tenant.status).toBe(TenantStatus.ATIVO);
    expect(tenant.trialEndsAt).toBeNull();
    expect(tenant.lifecycleType).toBe(LifecycleType.NORMAL);
    expect(timelineRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      type: 'paid_subscription_activated',
      source: 'PAYMENT_WEBHOOK',
      metadata: expect.objectContaining({
        paymentTransactionId: 'payment-approved', previousStatus: TenantStatus.TRIAL,
        newStatus: TenantStatus.ATIVO, newTrialEndsAt: null,
      }),
    }));
  });

  it('não converte DEMO_INTERNAL mesmo com pagamento aprovado e assinatura ativa', async () => {
    const { service, subscriptionRepo, transactionRepo, tenantRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const subscription: any = {
      id: 'subscription-demo', tenantId: 'tenant-1', gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'sub-demo', status: SubscriptionStatus.PENDING, plano: 'PRO', billingCycle: BillingCycle.MONTHLY,
    };
    const tenant: any = {
      id: 'tenant-1', nome: 'Demo', plano: 'FREE', status: TenantStatus.TRIAL,
      lifecycleType: LifecycleType.DEMO_INTERNAL, trialEndsAt: new Date(Date.now() + 86_400_000),
    };
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    transactionRepo.findOne.mockResolvedValue({ id: 'payment-approved', status: TransactionStatus.APPROVED });
    tenantRepo.findOne.mockResolvedValue(tenant);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO, event: 'subscription_preapproval', subscriptionId: 'sub-demo', status: 'active',
      periodStart: new Date().toISOString(), periodEnd: new Date(Date.now() + 2_592_000_000).toISOString(),
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'subscription_preapproval' });

    expect(tenant.status).toBe(TenantStatus.TRIAL);
    expect(tenant.trialEndsAt).not.toBeNull();
    expect(tenant.lifecycleType).toBe(LifecycleType.DEMO_INTERNAL);
  });

  it('faz rollback da ativação se o evento obrigatório falha e recupera no retry sem duplicar evento', async () => {
    const { service, subscriptionRepo, transactionRepo, tenantRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const state: any = {
      subscription: {
        id: 'subscription-atomic', tenantId: 'tenant-1', gateway: PaymentGateway.MERCADO_PAGO,
        externalSubscriptionId: 'sub-atomic', status: SubscriptionStatus.PENDING, plano: 'PRO', billingCycle: BillingCycle.MONTHLY,
        currentPeriodStart: null, currentPeriodEnd: null,
      },
      tenant: {
        id: 'tenant-1', nome: 'Pub Atomic', plano: 'FREE', status: TenantStatus.TRIAL,
        lifecycleType: LifecycleType.NORMAL, trialEndsAt: new Date(Date.now() + 86_400_000),
      },
      events: [] as any[],
    };
    let failEvent = true;
    const clone = <T>(value: T): T => structuredClone(value);
    const dataSource: any = {
      options: { type: 'postgres' },
      transaction: async (work: (manager: any) => Promise<void>) => {
        const staged = clone(state);
        const manager = {
          query: jest.fn(),
          getRepository: (entity: any) => ({
            findOne: jest.fn().mockImplementation(({ where }: any) =>
              entity === Subscription && where.id === staged.subscription.id ? staged.subscription
                : entity === Tenant && where.id === staged.tenant.id ? staged.tenant : null),
            save: jest.fn().mockImplementation((value: any) => value),
          }),
          findOne: jest.fn().mockImplementation((_entity: any, { where }: any) =>
            staged.events.find((event) => event.tenantId === where.tenantId && event.sourceId === where.sourceId) ?? null),
          save: jest.fn().mockImplementation((_entity: any, event: any) => {
            if (failEvent) throw new Error('timeline write failed');
            staged.events.push(event);
          }),
        };
        await work(manager);
        Object.assign(state, staged);
      },
    };
    (tenantRepo as any).manager = { connection: dataSource };
    subscriptionRepo.findOne.mockImplementation(async () => state.subscription);
    transactionRepo.findOne.mockResolvedValue({ id: 'payment-approved', status: TransactionStatus.APPROVED });
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO, event: 'subscription_preapproval', subscriptionId: 'sub-atomic', status: 'active',
      periodStart: new Date().toISOString(), periodEnd: new Date(Date.now() + 2_592_000_000).toISOString(),
    });
    const cacheSpy = jest.spyOn(FeatureGuard, 'invalidateCache');
    cacheSpy.mockClear();

    await expect(service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'subscription_preapproval' })).rejects.toThrow('timeline write failed');
    expect(state.subscription.status).toBe(SubscriptionStatus.PENDING);
    expect(state.subscription.currentPeriodStart).toBeNull();
    expect(state.tenant.status).toBe(TenantStatus.TRIAL);
    expect(state.tenant.trialEndsAt).not.toBeNull();
    expect(state.tenant.plano).toBe('FREE');
    expect(state.events).toHaveLength(0);
    expect(cacheSpy).not.toHaveBeenCalled();

    failEvent = false;
    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'subscription_preapproval' });
    expect(state.subscription.status).toBe(SubscriptionStatus.ACTIVE);
    expect(state.subscription.currentPeriodStart).toBeInstanceOf(Date);
    expect(state.tenant.status).toBe(TenantStatus.ATIVO);
    expect(state.tenant.trialEndsAt).toBeNull();
    expect(state.tenant.plano).toBe('PRO');
    expect(state.events).toHaveLength(1);
    expect(cacheSpy).toHaveBeenCalledTimes(1);

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'subscription_preapproval' });
    expect(state.events).toHaveLength(1);
    expect(cacheSpy).toHaveBeenCalledTimes(1);
  });

  it('usa datas oficiais do provider na primeira ativação quando disponíveis', async () => {
    const { service, subscriptionRepo, tenantRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const subscription: any = {
      id: 'subscription-1',
      tenantId: 'tenant-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'sub-456',
      status: SubscriptionStatus.PENDING,
      plano: 'PRO',
      billingCycle: BillingCycle.MONTHLY,
    };
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    tenantRepo.findOne.mockResolvedValue({ id: 'tenant-1', nome: 'Pub Teste', plano: 'BASIC' });
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'subscription_preapproval',
      subscriptionId: 'sub-456',
      status: 'active',
      periodStart: '2026-01-31T10:15:00.000Z',
      periodEnd: '2026-02-28T10:15:00.000Z',
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'subscription_preapproval' });

    expect(subscription.currentPeriodStart.toISOString()).toBe('2026-01-31T10:15:00.000Z');
    expect(subscription.currentPeriodEnd.toISOString()).toBe('2026-02-28T10:15:00.000Z');
  });

  it('não estende período quando webhook ACTIVE duplicado chega para assinatura já ativa', async () => {
    const { service, subscriptionRepo, tenantRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const currentPeriodStart = new Date('2026-01-31T10:15:00.000Z');
    const currentPeriodEnd = new Date('2026-02-28T10:15:00.000Z');
    const subscription: any = {
      id: 'subscription-1',
      tenantId: 'tenant-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'sub-456',
      status: SubscriptionStatus.ACTIVE,
      plano: 'PRO',
      billingCycle: BillingCycle.MONTHLY,
      currentPeriodStart,
      currentPeriodEnd,
    };
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'subscription_preapproval',
      subscriptionId: 'sub-456',
      status: 'active',
      periodStart: '2026-02-28T10:15:00.000Z',
      periodEnd: '2026-03-28T10:15:00.000Z',
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'subscription_preapproval' });

    expect(subscription.currentPeriodStart).toBe(currentPeriodStart);
    expect(subscription.currentPeriodEnd).toBe(currentPeriodEnd);
    expect(subscriptionRepo.save).not.toHaveBeenCalled();
    expect(tenantRepo.save).not.toHaveBeenCalled();
  });

  it('ignora fim oficial regressivo e calcula fallback local na ativação', async () => {
    const { service, subscriptionRepo, tenantRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const subscription: any = {
      id: 'subscription-1',
      tenantId: 'tenant-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'sub-456',
      status: SubscriptionStatus.PENDING,
      plano: 'PRO',
      billingCycle: BillingCycle.YEARLY,
    };
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    tenantRepo.findOne.mockResolvedValue({ id: 'tenant-1', nome: 'Pub Teste', plano: 'BASIC' });
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'subscription_preapproval',
      subscriptionId: 'sub-456',
      status: 'active',
      periodStart: '2026-03-01T10:15:00.000Z',
      periodEnd: '2026-02-01T10:15:00.000Z',
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'subscription_preapproval' });

    expect(subscription.currentPeriodStart.toISOString()).toBe('2026-03-01T10:15:00.000Z');
    expect(subscription.currentPeriodEnd.toISOString()).toBe('2027-03-01T10:15:00.000Z');
  });

  it('webhook de assinatura não altera snapshot financeiro da assinatura', async () => {
    const { service, subscriptionRepo, tenantRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const catalogUpdatedAt = new Date('2026-04-01T10:00:00.000Z');
    const subscription: any = {
      tenantId: 'tenant-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'sub-456',
      status: SubscriptionStatus.PENDING,
      plano: 'BASIC',
      price: 49,
      planIdSnapshot: '55555555-5555-4555-8555-555555555555',
      planCodeSnapshot: 'BASIC',
      planNameSnapshot: 'Básico',
      billingCycleSnapshot: 'monthly',
      unitAmountSnapshot: 49,
      currencySnapshot: 'BRL',
      catalogUpdatedAtSnapshot: catalogUpdatedAt,
    };
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    tenantRepo.findOne.mockResolvedValue({ id: 'tenant-1', nome: 'Pub Teste', plano: 'FREE' });
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'subscription_preapproval',
      subscriptionId: 'sub-456',
      status: 'active',
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'subscription_preapproval' });

    expect(subscription).toEqual(expect.objectContaining({
      price: 49,
      planIdSnapshot: '55555555-5555-4555-8555-555555555555',
      planCodeSnapshot: 'BASIC',
      planNameSnapshot: 'Básico',
      billingCycleSnapshot: 'monthly',
      unitAmountSnapshot: 49,
      currencySnapshot: 'BRL',
      catalogUpdatedAtSnapshot: catalogUpdatedAt,
    }));
  });

  it('ignora status oficial de pagamento não suportado localmente', async () => {
    const { service, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const transaction = makeTransaction({ status: TransactionStatus.PENDING });
    transactionRepo.findOne.mockResolvedValue(transaction);
    const warnSpy = jest.spyOn((service as any).logger, 'warn');

    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'payment',
      paymentId: 'pay-456',
      externalReference: transactionId,
      status: 'authorized',
      rawStatus: 'authorized',
      statusResolution: {
        kind: 'unsupported',
        rawStatus: 'authorized',
      },
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' });

    expect(transaction.status).toBe(TransactionStatus.PENDING);
    expect(transactionRepo.save).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalled();
  });

  it.each(['charged_back', 'partially_refunded', 'expired'])(
    'ignora status oficial não suportado "%s" sem reclassificar para estado local',
    async (rawStatus) => {
      const { service, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
      const transaction = makeTransaction({ status: TransactionStatus.APPROVED, externalPaymentId: 'pay-456' });
      transactionRepo.findOne.mockResolvedValue(transaction);

      mercadoPagoGateway.processWebhook.mockResolvedValue({
        gateway: PaymentGateway.MERCADO_PAGO,
        event: 'payment',
        paymentId: 'pay-456',
        externalReference: transactionId,
        status: rawStatus,
        rawStatus,
        statusResolution: {
          kind: 'unsupported',
          rawStatus,
        },
      });

      await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' });

      expect(transaction.status).toBe(TransactionStatus.APPROVED);
      expect(transactionRepo.save).not.toHaveBeenCalled();
    },
  );

  it('propaga falha temporária do provider sem alterar estado', async () => {
    const { service, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const transaction = makeTransaction();
    transactionRepo.findOne.mockResolvedValue(transaction);
    mercadoPagoGateway.processWebhook.mockRejectedValue(
      new ServiceUnavailableException('Mercado Pago indisponível ao consultar payment'),
    );

    await expect(
      service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(transactionRepo.save).not.toHaveBeenCalled();
  });

  it('bloqueia regressão de assinatura ACTIVE para PENDING', async () => {
    const { service, subscriptionRepo, tenantRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const subscription = {
      tenantId: 'tenant-1',
      gateway: PaymentGateway.MERCADO_PAGO,
      externalSubscriptionId: 'sub-456',
      status: SubscriptionStatus.ACTIVE,
      plano: 'PRO',
    };
    subscriptionRepo.findOne.mockResolvedValue(subscription);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'subscription_preapproval',
      subscriptionId: 'sub-456',
      status: 'pending',
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'subscription_preapproval' });

    expect(subscription.status).toBe(SubscriptionStatus.ACTIVE);
    expect(subscriptionRepo.save).not.toHaveBeenCalled();
    expect(tenantRepo.save).not.toHaveBeenCalled();
  });

  it('persiste somente campos seguros do webhook de pagamento', async () => {
    const { service, transactionRepo, mercadoPagoGateway } = await buildCorrelationModule();
    const transaction = makeTransaction();
    transactionRepo.findOne.mockResolvedValue(transaction);
    mercadoPagoGateway.processWebhook.mockResolvedValue({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'payment',
      paymentId: 'pay-456',
      externalReference: transactionId,
      status: 'rejected',
      rawData: { access_token: 'secret', card: { cvv: '123' } },
    });

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, { type: 'payment' });

    expect(JSON.stringify(transaction.gatewayResponse)).not.toContain('secret');
    expect(JSON.stringify(transaction.gatewayResponse)).not.toContain('cvv');
  });
});

describe('MercadoPagoGateway — processWebhook', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('consulta o pagamento oficial e retorna IDs e status mínimos para correlação', async () => {
    const gateway = new MercadoPagoGateway();
    gateway.initialize({ accessToken: 'test-token' });
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        id: 'pay-456',
        status: 'approved',
        external_reference: '11111111-1111-4111-8111-111111111111',
      }),
    } as unknown as Response);

    const result = await gateway.processWebhook({ type: 'payment', data: { id: 'pay-456' } });

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.mercadopago.com/v1/payments/pay-456',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer test-token' }) }),
    );
    expect(result).toEqual({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'payment',
      paymentId: 'pay-456',
      externalReference: '11111111-1111-4111-8111-111111111111',
      status: 'approved',
      rawStatus: 'approved',
      statusResolution: {
        kind: 'mapped',
        rawStatus: 'approved',
        status: TransactionStatus.APPROVED,
      },
    });
  });

  it('consulta o preapproval oficial e retorna o status de assinatura', async () => {
    const gateway = new MercadoPagoGateway();
    gateway.initialize({ accessToken: 'test-token' });
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        id: 'sub-456',
        status: 'authorized',
        external_reference: '11111111-1111-4111-8111-111111111111',
        auto_recurring: {
          start_date: '2026-01-31T10:15:00.000Z',
        },
        next_payment_date: '2026-02-28T10:15:00.000Z',
      }),
    } as unknown as Response);

    const result = await gateway.processWebhook({ type: 'subscription_preapproval', data: { id: 'sub-456' } });

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.mercadopago.com/preapproval/sub-456',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer test-token' }) }),
    );
    expect(result).toEqual({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'subscription_preapproval',
      subscriptionId: 'sub-456',
      externalReference: '11111111-1111-4111-8111-111111111111',
      status: 'authorized',
      rawStatus: 'authorized',
      periodStart: '2026-01-31T10:15:00.000Z',
      periodEnd: '2026-02-28T10:15:00.000Z',
      nextBillingDate: '2026-02-28T10:15:00.000Z',
      statusResolution: {
        kind: 'mapped',
        rawStatus: 'authorized',
        status: SubscriptionStatus.ACTIVE,
      },
      rawData: {
        id: 'sub-456',
        status: 'authorized',
        external_reference: '11111111-1111-4111-8111-111111111111',
        auto_recurring: {
          start_date: '2026-01-31T10:15:00.000Z',
        },
        next_payment_date: '2026-02-28T10:15:00.000Z',
      },
    });
  });

  it('consulta authorized payment com token e correlaciona pelo preapproval_id', async () => {
    const gateway = new MercadoPagoGateway();
    gateway.initialize({ accessToken: 'test-token' });
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        id: 6114264375,
        preapproval_id: 'preapproval-456',
        status: 'processed',
        summarized: 'done',
        last_modified: '2026-01-31T10:15:00.000Z',
        transaction_amount: '199.00',
        currency_id: 'BRL',
        payment: { id: 19951521071, status: 'approved' },
      }),
    } as unknown as Response);

    const result = await gateway.processWebhook({
      type: 'subscription_authorized_payment',
      action: 'updated',
      data: { id: '6114264375' },
    });
    const integerIdResult = await gateway.processWebhook({
      type: 'subscription_authorized_payment',
      action: 'updated',
      data: { id: 6114264375 },
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.mercadopago.com/authorized_payments/6114264375',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
      }),
    );
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(result).toEqual({
      gateway: PaymentGateway.MERCADO_PAGO,
      event: 'updated',
      providerEventId: '6114264375',
      subscriptionId: 'preapproval-456',
      status: 'processed',
      statusResolution: { kind: 'unknown', rawStatus: 'processed' },
      authorizedPayment: {
        id: '6114264375',
        status: 'processed',
        summarized: 'done',
        lastModified: '2026-01-31T10:15:00.000Z',
        amount: 199,
        currency: 'BRL',
        paymentId: '19951521071',
        paymentStatus: 'approved',
      },
    });
    expect(integerIdResult).toEqual(result);
  });

  it.each([
    ['object', { id: { value: '6114264375' } }],
    ['oversized decimal string', { id: '61142643751'.repeat(2) }],
    ['zero', { id: 0 }],
    ['unsafe integer', { id: Number.MAX_SAFE_INTEGER + 1 }],
  ])('rejects %s authorized payment ID before provider lookup', async (_description, data) => {
    const gateway = new MercadoPagoGateway();
    gateway.initialize({ accessToken: 'test-token' });
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({}),
    } as unknown as Response);

    await expect(
      gateway.processWebhook({
        type: 'subscription_authorized_payment',
        data,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([
    [{ id: 6114269598, preapproval_id: 'preapproval-456', status: 'processed' }],
    [{ id: 6114264375, status: 'processed' }],
  ])('rejects an authorized payment response that cannot be safely correlated', async (providerResponse) => {
    const gateway = new MercadoPagoGateway();
    gateway.initialize({ accessToken: 'test-token' });
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue(providerResponse),
    } as unknown as Response);

    await expect(
      gateway.processWebhook({
        type: 'subscription_authorized_payment',
        data: { id: '6114264375' },
      }),
    ).rejects.toBeInstanceOf(BadGatewayException);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('usa o estado atual do provider para notificações duplicadas e fora de ordem', async () => {
    const gateway = new MercadoPagoGateway();
    gateway.initialize({ accessToken: 'test-token' });
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        id: 6114264375,
        preapproval_id: 'preapproval-456',
        status: 'processed',
        summarized: 'done',
        last_modified: '2026-01-31T10:15:00.000Z',
        transaction_amount: '199.00',
        currency_id: 'BRL',
        payment: { id: 19951521071, status: 'approved' },
      }),
    } as unknown as Response);

    const updatedDelivery = await gateway.processWebhook({
      type: 'subscription_authorized_payment',
      action: 'updated',
      data: { id: '6114264375' },
    });
    const delayedCreatedDelivery = await gateway.processWebhook({
      type: 'subscription_authorized_payment',
      action: 'created',
      data: { id: '6114264375' },
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(updatedDelivery.authorizedPayment).toEqual(delayedCreatedDelivery.authorizedPayment);
    expect(updatedDelivery.authorizedPayment).toEqual(expect.objectContaining({
      status: 'processed',
      summarized: 'done',
      paymentStatus: 'approved',
    }));
  });

  it.each(['authorized', 'charged_back', 'partially_refunded', 'expired'])(
    'classifica status oficial não suportado "%s" para pagamento',
    async (rawStatus) => {
      const gateway = new MercadoPagoGateway();
      gateway.initialize({ accessToken: 'test-token' });
      jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue({
          id: 'pay-456',
          status: rawStatus,
          external_reference: '11111111-1111-4111-8111-111111111111',
        }),
      } as unknown as Response);

      const result = await gateway.processWebhook({ type: 'payment', data: { id: 'pay-456' } });

      expect(result.status).toBe(rawStatus);
      expect(result.statusResolution).toEqual({
        kind: 'unsupported',
        rawStatus,
      });
    },
  );

  it('lança ServiceUnavailableException quando o provider de pagamento fica indisponível', async () => {
    const gateway = new MercadoPagoGateway();
    gateway.initialize({ accessToken: 'test-token' });
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('timeout'));

    await expect(
      gateway.processWebhook({ type: 'payment', data: { id: 'pay-456' } }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('lança BadGatewayException quando o provider responde 5xx', async () => {
    const gateway = new MercadoPagoGateway();
    gateway.initialize({ accessToken: 'test-token' });
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 503,
      json: jest.fn().mockResolvedValue({
        message: 'temporarily unavailable',
      }),
    } as unknown as Response);

    await expect(
      gateway.processWebhook({ type: 'payment', data: { id: 'pay-456' } }),
    ).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('lança ServiceUnavailableException ao consultar preapproval quando o provider cai', async () => {
    const gateway = new MercadoPagoGateway();
    gateway.initialize({ accessToken: 'test-token' });
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('timeout'));

    await expect(
      gateway.processWebhook({ type: 'subscription_preapproval', data: { id: 'sub-456' } }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('trata 404 do provider como resposta permanente sem erro recuperável', async () => {
    const gateway = new MercadoPagoGateway();
    gateway.initialize({ accessToken: 'test-token' });
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 404,
      json: jest.fn().mockResolvedValue({
        message: 'payment not found',
      }),
    } as unknown as Response);

    const result = await gateway.processWebhook({ type: 'payment', data: { id: 'pay-456' } });

    expect(result.status).toBe('unknown');
    expect(result.statusResolution).toEqual({
      kind: 'unknown',
      rawStatus: 'unknown',
    });
  });
});

// ─── Testes de homologação de gateway ────────────────────────────────────────

describe('PaymentService — homologação de gateway', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE = 'false';
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  async function buildModuleWithTenant(configOverride?: Partial<PaymentConfig>) {
    const configRepo = makeConfigRepo(configOverride);
    const tenantRepo = {
      ...mockTenantRepo(),
      findOne: jest.fn().mockResolvedValue({ id: 'tenant-1', plano: 'FREE', status: 'ACTIVE' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentService,
        { provide: getRepositoryToken(PaymentConfig), useValue: configRepo },
        { provide: getRepositoryToken(Subscription), useValue: mockSubscriptionRepo() },
        { provide: getRepositoryToken(PaymentTransaction), useValue: mockTransactionRepo() },
        { provide: getRepositoryToken(Tenant), useValue: tenantRepo },
        { provide: getRepositoryToken(Plan), useValue: mockPlanRepo() },
        { provide: MercadoPagoGateway, useValue: makeGatewayMock(true) },
        { provide: PagSeguroGateway, useValue: makeGatewayMock(true) },
        { provide: PicPayGateway, useValue: makeGatewayMock(true) },
      ],
    }).compile();

    return { service: module.get<PaymentService>(PaymentService), configRepo };
  }

  it('deve bloquear checkout para gateway com status BACKEND_DISABLED', async () => {
    const { service } = await buildModuleWithTenant({
      homologationStatus: GatewayHomologationStatus.BACKEND_DISABLED,
    });

    await expect(
      service.createPlanCheckout(
        'tenant-1',
        'BASIC' as any,
        'monthly' as any,
        PaymentGateway.MERCADO_PAGO,
        { email: 'a@b.com', name: 'Test' },
        { success: '/', failure: '/', webhook: '/webhook' },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('deve bloquear checkout para gateway com status NOT_IMPLEMENTED', async () => {
    const { service } = await buildModuleWithTenant({
      homologationStatus: GatewayHomologationStatus.NOT_IMPLEMENTED,
    });

    await expect(
      service.createPlanCheckout(
        'tenant-1',
        'BASIC' as any,
        'monthly' as any,
        PaymentGateway.MERCADO_PAGO,
        { email: 'a@b.com', name: 'Test' },
        { success: '/', failure: '/', webhook: '/webhook' },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('getAvailableGateways não deve retornar gateways UI_DISABLED', async () => {
    const configRepo = {
      find: jest.fn().mockResolvedValue([
        { gateway: PaymentGateway.MERCADO_PAGO, enabled: true, homologationStatus: GatewayHomologationStatus.HOMOLOGATED },
        { gateway: PaymentGateway.PAGSEGURO, enabled: true, homologationStatus: GatewayHomologationStatus.UI_DISABLED },
        { gateway: PaymentGateway.PICPAY, enabled: true, homologationStatus: GatewayHomologationStatus.NOT_IMPLEMENTED },
      ]),
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn(),
      save: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentService,
        { provide: getRepositoryToken(PaymentConfig), useValue: configRepo },
        { provide: getRepositoryToken(Subscription), useValue: mockSubscriptionRepo() },
        { provide: getRepositoryToken(PaymentTransaction), useValue: mockTransactionRepo() },
        { provide: getRepositoryToken(Tenant), useValue: mockTenantRepo() },
        { provide: getRepositoryToken(Plan), useValue: mockPlanRepo() },
        { provide: MercadoPagoGateway, useValue: makeGatewayMock(true) },
        { provide: PagSeguroGateway, useValue: makeGatewayMock(true) },
        { provide: PicPayGateway, useValue: makeGatewayMock(true) },
      ],
    }).compile();

    const service = module.get<PaymentService>(PaymentService);
    const gateways = await service.getAvailableGateways();

    expect(gateways).toHaveLength(1);
    expect(gateways[0].gateway).toBe(PaymentGateway.MERCADO_PAGO);
    expect(gateways.find((g) => g.gateway === PaymentGateway.PAGSEGURO)).toBeUndefined();
    expect(gateways.find((g) => g.gateway === PaymentGateway.PICPAY)).toBeUndefined();
  });
});
