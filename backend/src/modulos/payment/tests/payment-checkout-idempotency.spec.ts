import { BadRequestException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { PaymentController } from '../payment.controller';
import { PaymentService } from '../payment.service';
import { PaymentConfig, PaymentGateway } from '../entities/payment-config.entity';
import { BillingCycle, Subscription } from '../entities/subscription.entity';
import {
  CheckoutCreationState,
  PaymentTransaction,
} from '../entities/payment-transaction.entity';
import { Tenant, TenantPlano } from '../../../common/tenant/entities/tenant.entity';
import { TenantContextService } from '../../../common/tenant/tenant-context.service';
import { PaymentReconciliationService } from '../payment-reconciliation.service';
import { MercadoPagoGateway } from '../gateways/mercado-pago.gateway';
import { PagSeguroGateway } from '../gateways/pagseguro.gateway';
import { PicPayGateway } from '../gateways/picpay.gateway';
import { Plan } from '../../plan/entities/plan.entity';

const oneTimeGatewayCases = [
  {
    name: 'Mercado Pago',
    create: () => new MercadoPagoGateway(),
    successResponse: {
      id: 'synthetic-mp-preference',
      init_point: 'https://example.invalid/checkout',
      sandbox_init_point: 'https://example.invalid/sandbox-checkout',
    },
    expectedPaymentId: 'synthetic-mp-preference',
    expectedCheckoutUrl: 'https://example.invalid/sandbox-checkout',
    errorResponse: { message: 'Synthetic validation failure' },
    expectedError: 'Synthetic validation failure',
  },
  {
    name: 'PagSeguro',
    create: () => new PagSeguroGateway(),
    successResponse: {
      id: 'synthetic-pagseguro-order',
      status: 'PENDING',
      links: [{ rel: 'PAY', href: 'https://example.invalid/pagseguro-checkout' }],
    },
    expectedPaymentId: 'synthetic-pagseguro-order',
    expectedCheckoutUrl: 'https://example.invalid/pagseguro-checkout',
    errorResponse: { error_messages: [{ description: 'Synthetic validation failure' }] },
    expectedError: 'Synthetic validation failure',
  },
  {
    name: 'PicPay',
    create: () => new PicPayGateway(),
    successResponse: {
      paymentUrl: 'https://example.invalid/picpay-checkout',
      qrcode: { content: 'synthetic-qr' },
    },
    expectedPaymentId: '00000000-0000-4000-8000-000000000001',
    expectedCheckoutUrl: 'https://example.invalid/picpay-checkout',
    errorResponse: { message: 'Synthetic validation failure' },
    expectedError: 'Synthetic validation failure',
  },
] as const;

const syntheticPaymentData = {
  customer: { email: 'synthetic@example.test', name: 'Synthetic Customer' },
  amount: 1,
  description: 'Synthetic checkout transport test',
  metadata: {
    externalReference: '00000000-0000-4000-8000-000000000001',
    webhookUrl: 'https://example.invalid/webhook',
  },
  successUrl: 'https://example.invalid/success',
  failureUrl: 'https://example.invalid/failure',
};

const makeConfigRepo = () => ({
  findOne: jest.fn().mockResolvedValue({
    gateway: PaymentGateway.MERCADO_PAGO,
    enabled: true,
    publicKey: 'pk',
    accessToken: 'token',
    sandbox: true,
  }),
});

const makeTenantRepo = () => ({
  findOne: jest.fn().mockResolvedValue({ id: 'tenant-1', nome: 'Tenant', plano: TenantPlano.FREE }),
  save: jest.fn(),
});

const makePlanRepo = (overrides: Record<string, Partial<Plan> | null> = {}) => ({
  findOne: jest.fn(async ({ where }: any) => {
    const code = where.code as string;
    const catalogUpdatedAt = new Date('2026-01-01T00:00:00.000Z');
    const plan = Object.prototype.hasOwnProperty.call(overrides, code) ? overrides[code] : {
      id: `00000000-0000-4000-8000-${code === TenantPlano.BASIC ? '000000000001' : '000000000002'}`,
      code,
      name: code,
      priceMonthly: code === TenantPlano.BASIC ? 49 : 199,
      priceYearly: code === TenantPlano.BASIC ? 499 : 1990,
      isActive: true,
      updatedAt: catalogUpdatedAt,
    };
    return plan === null ? null : plan;
  }),
});

const makeGateway = () => ({
  name: PaymentGateway.MERCADO_PAGO,
  initialize: jest.fn(),
  createPayment: jest.fn().mockResolvedValue({
    success: true,
    paymentId: 'pref-1',
    status: 'pending',
    checkoutUrl: 'https://checkout.example/pref-1',
  }),
  createSubscription: jest.fn(),
  cancelSubscription: jest.fn(),
  getPaymentStatus: jest.fn(),
  processWebhook: jest.fn(),
  validateWebhookSignature: jest.fn(),
});

const makeTransactionRepo = () => {
  const repo: any = {
    rows: [] as PaymentTransaction[],
    findOne: jest.fn(async ({ where }: any) => {
      return repo.rows.find((row: PaymentTransaction) => {
        return Object.entries(where).every(([key, value]) => {
          if (key === 'status' && value && typeof value === 'object' && '_value' in value) {
            return (value as any)._value.includes(row.status);
          }
          return (row as any)[key] === value;
        });
      }) || null;
    }),
    create: jest.fn((value) => ({ id: `tx-${repo.rows.length + 1}`, ...value })),
    save: jest.fn(async (value) => {
      repo.rows.push(value);
      return value;
    }),
  };
  return repo;
};

const makeSubscriptionRepo = () => ({
  rows: [] as Subscription[],
  create: jest.fn(function (this: any, value) {
    return { id: `sub-${this.rows.length + 1}`, ...value };
  }),
  save: jest.fn(async function (this: any, value) {
    const existingIndex = this.rows.findIndex((row: Subscription) => row.id === value.id);
    if (existingIndex >= 0) {
      this.rows[existingIndex] = value;
    } else {
      this.rows.push(value);
    }
    return value;
  }),
});

async function buildService(
  overrides: Partial<{ transactionRepo: any; subscriptionRepo: any; gateway: any; planRepo: any }> = {},
) {
  const transactionRepo = overrides.transactionRepo || makeTransactionRepo();
  const subscriptionRepo = overrides.subscriptionRepo || makeSubscriptionRepo();
  const gateway = overrides.gateway || makeGateway();
  const planRepo = overrides.planRepo || makePlanRepo();
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      PaymentService,
      { provide: getRepositoryToken(PaymentConfig), useValue: makeConfigRepo() },
      { provide: getRepositoryToken(Subscription), useValue: subscriptionRepo },
      { provide: getRepositoryToken(PaymentTransaction), useValue: transactionRepo },
      { provide: getRepositoryToken(Tenant), useValue: makeTenantRepo() },
      { provide: getRepositoryToken(Plan), useValue: planRepo },
      { provide: MercadoPagoGateway, useValue: gateway },
      { provide: PagSeguroGateway, useValue: makeGateway() },
      { provide: PicPayGateway, useValue: makeGateway() },
    ],
  }).compile();

  return { service: module.get(PaymentService), transactionRepo, subscriptionRepo, gateway, planRepo };
}

describe('Payment checkout idempotency', () => {
  const request = {
    tenantId: 'tenant-1',
    targetPlan: TenantPlano.PRO,
    billingCycle: BillingCycle.MONTHLY,
    gateway: PaymentGateway.MERCADO_PAGO,
    customer: { email: 'a@b.com', name: 'Admin' },
    urls: { success: '/', failure: '/', webhook: '/webhook' },
  };

  it('valida Idempotency-Key no controller e repassa ao service', async () => {
    const paymentService = { createPlanCheckout: jest.fn().mockResolvedValue({ success: true }) };
    const controller = new PaymentController(
      paymentService as any,
      {} as PaymentReconciliationService,
      { getTenantId: () => 'tenant-1' } as TenantContextService,
    );

    await controller.createCheckout(
      {
        targetPlan: TenantPlano.PRO,
        billingCycle: BillingCycle.MONTHLY,
        gateway: PaymentGateway.MERCADO_PAGO,
        customer: { email: 'a@b.com', name: 'Admin' },
      },
      { protocol: 'http', get: () => 'localhost' },
      ' key-123 ',
    );

    expect(paymentService.createPlanCheckout).toHaveBeenCalledWith(
      'tenant-1',
      TenantPlano.PRO,
      BillingCycle.MONTHLY,
      PaymentGateway.MERCADO_PAGO,
      { email: 'a@b.com', name: 'Admin' },
      expect.any(Object),
      'key-123',
    );

    await expect(controller.createCheckout({} as any, { protocol: 'http', get: jest.fn() }, '   '))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.createCheckout({} as any, { protocol: 'http', get: jest.fn() }, 'x'.repeat(129)))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.createCheckout({} as any, { protocol: 'http', get: jest.fn() }, 'bad key'))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('mesma chave e mesmo payload reutiliza o checkout criado', async () => {
    const { service, gateway } = await buildService();

    const first = await service.createPlanCheckout(
      request.tenantId,
      request.targetPlan,
      request.billingCycle,
      request.gateway,
      request.customer,
      request.urls,
      'client-key-1',
    );
    const second = await service.createPlanCheckout(
      request.tenantId,
      request.targetPlan,
      request.billingCycle,
      request.gateway,
      request.customer,
      request.urls,
      'client-key-1',
    );

    expect(gateway.createPayment).toHaveBeenCalledTimes(1);
    expect(second.transactionId).toBe(first.transactionId);
    expect(second.checkoutUrl).toBe(first.checkoutUrl);
  });

  it('mesma chave com payload diferente retorna IDEMPOTENCY_KEY_REUSED', async () => {
    const { service } = await buildService();

    await service.createPlanCheckout(
      request.tenantId,
      TenantPlano.PRO,
      BillingCycle.MONTHLY,
      request.gateway,
      request.customer,
      request.urls,
      'client-key-1',
    );

    await expect(
      service.createPlanCheckout(
        request.tenantId,
        TenantPlano.ENTERPRISE,
        BillingCycle.MONTHLY,
        request.gateway,
        request.customer,
        request.urls,
        'client-key-1',
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'IDEMPOTENCY_KEY_REUSED' }),
    });
  });

  it('usa Plan.priceMonthly e Plan.priceYearly no checkout BASIC, nunca o hardcode antigo', async () => {
    const monthly = await buildService();
    await monthly.service.createPlanCheckout(
      request.tenantId,
      TenantPlano.BASIC,
      BillingCycle.MONTHLY,
      request.gateway,
      request.customer,
      request.urls,
      'basic-monthly',
    );

    expect(monthly.gateway.createPayment).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 49 }),
    );
    expect(monthly.transactionRepo.rows[0]).toEqual(
      expect.objectContaining({ amount: 49 }),
    );

    const yearly = await buildService();
    await yearly.service.createPlanCheckout(
      request.tenantId,
      TenantPlano.BASIC,
      BillingCycle.YEARLY,
      request.gateway,
      request.customer,
      request.urls,
      'basic-yearly',
    );

    expect(yearly.gateway.createPayment).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 499 }),
    );
    expect(yearly.transactionRepo.rows[0]).toEqual(
      expect.objectContaining({ amount: 499 }),
    );
  });

  it('checkout mensal persiste snapshot financeiro completo do plano resolvido', async () => {
    const catalogUpdatedAt = new Date('2026-02-01T10:00:00.000Z');
    const { service, transactionRepo } = await buildService({
      planRepo: makePlanRepo({
        [TenantPlano.BASIC]: {
          id: '11111111-1111-4111-8111-111111111111',
          code: TenantPlano.BASIC,
          name: 'Básico',
          priceMonthly: 49,
          priceYearly: 499,
          isActive: true,
          updatedAt: catalogUpdatedAt,
        },
      }),
    });

    await service.createPlanCheckout(
      request.tenantId,
      TenantPlano.BASIC,
      BillingCycle.MONTHLY,
      request.gateway,
      request.customer,
      request.urls,
      'snapshot-monthly',
    );

    expect(transactionRepo.rows[0]).toEqual(expect.objectContaining({
      planIdSnapshot: '11111111-1111-4111-8111-111111111111',
      planCodeSnapshot: TenantPlano.BASIC,
      planNameSnapshot: 'Básico',
      billingCycleSnapshot: BillingCycle.MONTHLY,
      unitAmountSnapshot: 49,
      currencySnapshot: 'BRL',
      catalogUpdatedAtSnapshot: catalogUpdatedAt,
      amount: 49,
      currency: 'BRL',
    }));
  });

  it('checkout anual persiste snapshot financeiro completo do plano resolvido', async () => {
    const catalogUpdatedAt = new Date('2026-02-02T10:00:00.000Z');
    const { service, transactionRepo } = await buildService({
      planRepo: makePlanRepo({
        [TenantPlano.BASIC]: {
          id: '22222222-2222-4222-8222-222222222222',
          code: TenantPlano.BASIC,
          name: 'Básico Anual',
          priceMonthly: 49,
          priceYearly: 499,
          isActive: true,
          updatedAt: catalogUpdatedAt,
        },
      }),
    });

    await service.createPlanCheckout(
      request.tenantId,
      TenantPlano.BASIC,
      BillingCycle.YEARLY,
      request.gateway,
      request.customer,
      request.urls,
      'snapshot-yearly',
    );

    expect(transactionRepo.rows[0]).toEqual(expect.objectContaining({
      planIdSnapshot: '22222222-2222-4222-8222-222222222222',
      planCodeSnapshot: TenantPlano.BASIC,
      planNameSnapshot: 'Básico Anual',
      billingCycleSnapshot: BillingCycle.YEARLY,
      unitAmountSnapshot: 499,
      currencySnapshot: 'BRL',
      catalogUpdatedAtSnapshot: catalogUpdatedAt,
      amount: 499,
    }));
  });

  it('usa Plan.priceMonthly e Plan.priceYearly na assinatura BASIC', async () => {
    const monthlyGateway = makeGateway();
    monthlyGateway.createSubscription.mockResolvedValue({
      success: true,
      subscriptionId: 'sub-gateway-monthly',
      status: 'pending',
    });
    const monthly = await buildService({ gateway: monthlyGateway });

    await monthly.service.createSubscription(
      request.tenantId,
      TenantPlano.BASIC,
      BillingCycle.MONTHLY,
      request.gateway,
      request.customer,
      { back: '/', webhook: '/webhook' },
    );

    expect(monthlyGateway.createSubscription).toHaveBeenCalledWith(
      expect.objectContaining({ price: 49, billingCycle: 'monthly' }),
    );
    expect(monthly.subscriptionRepo.rows[0]).toEqual(
      expect.objectContaining({ price: 49 }),
    );

    const yearlyGateway = makeGateway();
    yearlyGateway.createSubscription.mockResolvedValue({
      success: true,
      subscriptionId: 'sub-gateway-yearly',
      status: 'pending',
    });
    const yearly = await buildService({ gateway: yearlyGateway });

    await yearly.service.createSubscription(
      request.tenantId,
      TenantPlano.BASIC,
      BillingCycle.YEARLY,
      request.gateway,
      request.customer,
      { back: '/', webhook: '/webhook' },
    );

    expect(yearlyGateway.createSubscription).toHaveBeenCalledWith(
      expect.objectContaining({ price: 499, billingCycle: 'yearly' }),
    );
    expect(yearly.subscriptionRepo.rows[0]).toEqual(
      expect.objectContaining({ price: 499 }),
    );
  });

  it('assinatura mensal persiste snapshot e mantém price igual ao valor contratado', async () => {
    const catalogUpdatedAt = new Date('2026-03-01T10:00:00.000Z');
    const gateway = makeGateway();
    gateway.createSubscription.mockResolvedValue({
      success: true,
      subscriptionId: 'sub-gateway-monthly',
      status: 'pending',
    });
    const { service, subscriptionRepo } = await buildService({
      gateway,
      planRepo: makePlanRepo({
        [TenantPlano.BASIC]: {
          id: '33333333-3333-4333-8333-333333333333',
          code: TenantPlano.BASIC,
          name: 'Básico',
          priceMonthly: 49,
          priceYearly: 499,
          isActive: true,
          updatedAt: catalogUpdatedAt,
        },
      }),
    });

    await service.createSubscription(
      request.tenantId,
      TenantPlano.BASIC,
      BillingCycle.MONTHLY,
      request.gateway,
      request.customer,
      { back: '/', webhook: '/webhook' },
    );

    expect(subscriptionRepo.rows[0]).toEqual(expect.objectContaining({
      price: 49,
      planIdSnapshot: '33333333-3333-4333-8333-333333333333',
      planCodeSnapshot: TenantPlano.BASIC,
      planNameSnapshot: 'Básico',
      billingCycleSnapshot: BillingCycle.MONTHLY,
      unitAmountSnapshot: 49,
      currencySnapshot: 'BRL',
      catalogUpdatedAtSnapshot: catalogUpdatedAt,
    }));
  });

  it('assinatura anual persiste snapshot e mantém price igual ao valor contratado', async () => {
    const catalogUpdatedAt = new Date('2026-03-02T10:00:00.000Z');
    const gateway = makeGateway();
    gateway.createSubscription.mockResolvedValue({
      success: true,
      subscriptionId: 'sub-gateway-yearly',
      status: 'pending',
    });
    const { service, subscriptionRepo } = await buildService({
      gateway,
      planRepo: makePlanRepo({
        [TenantPlano.BASIC]: {
          id: '44444444-4444-4444-8444-444444444444',
          code: TenantPlano.BASIC,
          name: 'Básico Anual',
          priceMonthly: 49,
          priceYearly: 499,
          isActive: true,
          updatedAt: catalogUpdatedAt,
        },
      }),
    });

    await service.createSubscription(
      request.tenantId,
      TenantPlano.BASIC,
      BillingCycle.YEARLY,
      request.gateway,
      request.customer,
      { back: '/', webhook: '/webhook' },
    );

    expect(subscriptionRepo.rows[0]).toEqual(expect.objectContaining({
      price: 499,
      planIdSnapshot: '44444444-4444-4444-8444-444444444444',
      planCodeSnapshot: TenantPlano.BASIC,
      planNameSnapshot: 'Básico Anual',
      billingCycleSnapshot: BillingCycle.YEARLY,
      unitAmountSnapshot: 499,
      currencySnapshot: 'BRL',
      catalogUpdatedAtSnapshot: catalogUpdatedAt,
    }));
  });

  it('rejeita assinatura para plano inexistente ou inativo', async () => {
    await expect(
      (await buildService({ planRepo: makePlanRepo({ [TenantPlano.PRO]: null }) })).service.createSubscription(
        request.tenantId,
        TenantPlano.PRO,
        BillingCycle.MONTHLY,
        request.gateway,
        request.customer,
        { back: '/', webhook: '/webhook' },
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'PLAN_NOT_FOUND' }),
    });

    await expect(
      (await buildService({
        planRepo: makePlanRepo({
          [TenantPlano.PRO]: { code: TenantPlano.PRO, priceMonthly: 199, priceYearly: 1990, isActive: false },
        }),
      })).service.createSubscription(
        request.tenantId,
        TenantPlano.PRO,
        BillingCycle.MONTHLY,
        request.gateway,
        request.customer,
        { back: '/', webhook: '/webhook' },
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'PLAN_INACTIVE' }),
    });
  });

  it('rejeita plano inexistente, plano inativo e preço inválido', async () => {
    await expect(
      (await buildService({ planRepo: makePlanRepo({ [TenantPlano.PRO]: null }) })).service.createPlanCheckout(
        request.tenantId,
        TenantPlano.PRO,
        BillingCycle.MONTHLY,
        request.gateway,
        request.customer,
        request.urls,
        'missing-plan',
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'PLAN_NOT_FOUND' }),
    });

    await expect(
      (await buildService({
        planRepo: makePlanRepo({
          [TenantPlano.PRO]: { code: TenantPlano.PRO, priceMonthly: 199, priceYearly: 1990, isActive: false },
        }),
      })).service.createPlanCheckout(
        request.tenantId,
        TenantPlano.PRO,
        BillingCycle.MONTHLY,
        request.gateway,
        request.customer,
        request.urls,
        'inactive-plan',
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'PLAN_INACTIVE' }),
    });

    await expect(
      (await buildService({
        planRepo: makePlanRepo({
          [TenantPlano.PRO]: { code: TenantPlano.PRO, priceMonthly: -1, priceYearly: 1990, isActive: true },
        }),
      })).service.createPlanCheckout(
        request.tenantId,
        TenantPlano.PRO,
        BillingCycle.MONTHLY,
        request.gateway,
        request.customer,
        request.urls,
        'invalid-price',
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'PLAN_PRICE_INVALID' }),
    });
  });

  it('mesma chave com preço oficial alterado gera conflito de fingerprint', async () => {
    let monthlyPrice = 49;
    let planName = 'Básico';
    let updatedAt = new Date('2026-04-01T10:00:00.000Z');
    const planRepo = makePlanRepo({
      [TenantPlano.BASIC]: {
        id: '55555555-5555-4555-8555-555555555555',
        code: TenantPlano.BASIC,
        name: 'Básico',
        priceMonthly: 49,
        priceYearly: 499,
        isActive: true,
        updatedAt,
      },
    });
    planRepo.findOne.mockImplementation(async ({ where }: any) => ({
      id: '55555555-5555-4555-8555-555555555555',
      code: where.code,
      name: planName,
      priceMonthly: monthlyPrice,
      priceYearly: 499,
      isActive: true,
      updatedAt,
    }));
    const { service, transactionRepo } = await buildService({ planRepo });

    await service.createPlanCheckout(
      request.tenantId,
      TenantPlano.BASIC,
      BillingCycle.MONTHLY,
      request.gateway,
      request.customer,
      request.urls,
      'same-key-price-change',
    );

    const originalTransaction = transactionRepo.rows[0];
    monthlyPrice = 59;
    planName = 'Básico Novo';
    updatedAt = new Date('2026-04-02T10:00:00.000Z');

    await expect(
      service.createPlanCheckout(
        request.tenantId,
        TenantPlano.BASIC,
        BillingCycle.MONTHLY,
        request.gateway,
        request.customer,
        request.urls,
        'same-key-price-change',
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'IDEMPOTENCY_KEY_REUSED' }),
    });

    expect(originalTransaction).toEqual(expect.objectContaining({
      planNameSnapshot: 'Básico',
      unitAmountSnapshot: 49,
      catalogUpdatedAtSnapshot: new Date('2026-04-01T10:00:00.000Z'),
    }));
  });

  it('somente uma instância adquire token e chama provider', async () => {
    const transactionRepo = makeTransactionRepo();
    const owner = await buildService({ transactionRepo });
    const loser = await buildService({ transactionRepo });

    await owner.service.createPlanCheckout(
      request.tenantId,
      request.targetPlan,
      request.billingCycle,
      request.gateway,
      request.customer,
      request.urls,
      'client-key-1',
    );

    await expect(
      loser.service.createPlanCheckout(
        request.tenantId,
        request.targetPlan,
        request.billingCycle,
        request.gateway,
        request.customer,
        request.urls,
        'client-key-2',
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'CHECKOUT_ALREADY_IN_PROGRESS' }),
    });
    expect(owner.gateway.createPayment).toHaveBeenCalledTimes(1);
    expect(loser.gateway.createPayment).not.toHaveBeenCalled();
  });

  it('timeout ambíguo marca UNCERTAIN e retry não chama provider', async () => {
    const gateway = makeGateway();
    gateway.createPayment.mockRejectedValueOnce(new Error('socket timeout'));
    const { service } = await buildService({ gateway });

    await expect(
      service.createPlanCheckout(
        request.tenantId,
        request.targetPlan,
        request.billingCycle,
        request.gateway,
        request.customer,
        request.urls,
        'client-key-1',
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    await expect(
      service.createPlanCheckout(
        request.tenantId,
        request.targetPlan,
        request.billingCycle,
        request.gateway,
        request.customer,
        request.urls,
        'client-key-1',
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'CHECKOUT_CREATION_UNCERTAIN' }),
    });
    expect(gateway.createPayment).toHaveBeenCalledTimes(1);
  });

  it.each(oneTimeGatewayCases)(
    '$name propaga exceção de transporte para a classificação UNCERTAIN do serviço',
    async ({ create }) => {
      const gateway = create();
      gateway.initialize({ sandbox: true });
      const fetchSpy = jest.spyOn(global, 'fetch').mockRejectedValueOnce(
        new Error('synthetic network failure'),
      );

      try {
        await expect(gateway.createPayment(syntheticPaymentData)).rejects.toThrow(
          'Resultado da criação do pagamento indeterminado.',
        );
        expect(fetchSpy).toHaveBeenCalledTimes(1);
      } finally {
        fetchSpy.mockRestore();
      }
    },
  );

  it.each(oneTimeGatewayCases)(
    '$name mantém a resposta de sucesso e respostas HTTP 4xx explícitas',
    async ({ create, successResponse, expectedPaymentId, expectedCheckoutUrl, errorResponse, expectedError }) => {
      const gateway = create();
      gateway.initialize({ sandbox: true });
      const loggerErrorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(successResponse),
      } as any);

      try {
        const result = await gateway.createPayment(syntheticPaymentData);
        expect(result).toEqual(expect.objectContaining({
          success: true,
          paymentId: expectedPaymentId,
          checkoutUrl: expectedCheckoutUrl,
        }));
        expect(fetchSpy).toHaveBeenCalledTimes(1);

        fetchSpy.mockResolvedValueOnce({
          ok: false,
          status: 400,
          json: jest.fn().mockResolvedValue(errorResponse),
        } as any);
        const failedResult = await gateway.createPayment(syntheticPaymentData);
        expect(failedResult).toEqual(expect.objectContaining({
          success: false,
          status: 'error',
          error: expectedError,
        }));
        expect(fetchSpy).toHaveBeenCalledTimes(2);
      } finally {
        fetchSpy.mockRestore();
        loggerErrorSpy.mockRestore();
      }
    },
  );

  it('PaymentService classifica rejeição de rede do adapter real como UNCERTAIN e bloqueia retry', async () => {
    const gateway = new MercadoPagoGateway();
    const { service, transactionRepo } = await buildService({ gateway });
    const fetchSpy = jest.spyOn(global, 'fetch').mockRejectedValueOnce(
      new Error('synthetic network failure'),
    );

    try {
      await expect(
        service.createPlanCheckout(
          request.tenantId,
          request.targetPlan,
          request.billingCycle,
          request.gateway,
          request.customer,
          request.urls,
          'client-key-1',
        ),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'CHECKOUT_CREATION_UNCERTAIN' }),
      });
      expect(transactionRepo.rows[0].checkoutCreationState).toBe(CheckoutCreationState.UNCERTAIN);

      await expect(
        service.createPlanCheckout(
          request.tenantId,
          request.targetPlan,
          request.billingCycle,
          request.gateway,
          request.customer,
          request.urls,
          'client-key-1',
        ),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'CHECKOUT_CREATION_UNCERTAIN' }),
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('PaymentService classifica sucesso HTTP sem dados de checkout como UNCERTAIN e bloqueia retry', async () => {
    const gateway = new MercadoPagoGateway();
    const { service, transactionRepo } = await buildService({ gateway });
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: jest.fn().mockResolvedValue({}),
    } as any);

    try {
      const createCheckout = () => service.createPlanCheckout(
        request.tenantId,
        request.targetPlan,
        request.billingCycle,
        request.gateway,
        request.customer,
        request.urls,
        'client-key-1',
      );

      await expect(createCheckout()).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'CHECKOUT_CREATION_UNCERTAIN' }),
      });
      expect(transactionRepo.rows[0].checkoutCreationState).toBe(CheckoutCreationState.UNCERTAIN);

      await expect(createCheckout()).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'CHECKOUT_CREATION_UNCERTAIN' }),
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it.each([408, 429])(
    'PaymentService classifica HTTP %s do adapter como UNCERTAIN e bloqueia retry com a mesma chave',
    async (httpStatus) => {
      const gateway = new MercadoPagoGateway();
      const { service, transactionRepo } = await buildService({ gateway });
      const responseJson = jest.fn();
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: httpStatus,
        json: responseJson,
      } as any);

      try {
        const createCheckout = () => service.createPlanCheckout(
          request.tenantId,
          request.targetPlan,
          request.billingCycle,
          request.gateway,
          request.customer,
          request.urls,
          `client-key-${httpStatus}`,
        );

        await expect(createCheckout()).rejects.toMatchObject({
          response: expect.objectContaining({ code: 'CHECKOUT_CREATION_UNCERTAIN' }),
        });
        expect(transactionRepo.rows[0].checkoutCreationState).toBe(CheckoutCreationState.UNCERTAIN);

        await expect(createCheckout()).rejects.toMatchObject({
          response: expect.objectContaining({ code: 'CHECKOUT_CREATION_UNCERTAIN' }),
        });
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(responseJson).not.toHaveBeenCalled();
      } finally {
        fetchSpy.mockRestore();
      }
    },
  );

  it('PaymentService keeps an explicit HTTP 4xx with a null body FAILED', async () => {
    const gateway = new MercadoPagoGateway();
    const { service, transactionRepo } = await buildService({ gateway });
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: jest.fn().mockResolvedValue(null),
    } as any);

    try {
      const result = await service.createPlanCheckout(
        request.tenantId,
        request.targetPlan,
        request.billingCycle,
        request.gateway,
        request.customer,
        request.urls,
        'client-key-1',
      );

      expect(result).toMatchObject({ success: false, status: 'rejected' });
      expect(transactionRepo.rows[0].checkoutCreationState).toBe(CheckoutCreationState.FAILED);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('unique violation não relacionada é relançada', async () => {
    const transactionRepo = makeTransactionRepo();
    transactionRepo.save.mockRejectedValueOnce({ code: '23505', constraint: 'unrelated' });
    const { service } = await buildService({ transactionRepo });

    await expect(
      service.createPlanCheckout(
        request.tenantId,
        request.targetPlan,
        request.billingCycle,
        request.gateway,
        request.customer,
        request.urls,
        'client-key-1',
      ),
    ).rejects.toMatchObject({ constraint: 'unrelated' });
  });
});
