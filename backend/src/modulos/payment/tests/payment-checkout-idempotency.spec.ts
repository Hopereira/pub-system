import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { PaymentController } from '../payment.controller';
import { PaymentService } from '../payment.service';
import { PaymentConfig, PaymentGateway } from '../entities/payment-config.entity';
import { BillingCycle, Subscription } from '../entities/subscription.entity';
import {
  PaymentTransaction,
} from '../entities/payment-transaction.entity';
import { Tenant, TenantPlano } from '../../../common/tenant/entities/tenant.entity';
import { TenantContextService } from '../../../common/tenant/tenant-context.service';
import { PaymentReconciliationService } from '../payment-reconciliation.service';
import { MercadoPagoGateway } from '../gateways/mercado-pago.gateway';
import { PagSeguroGateway } from '../gateways/pagseguro.gateway';
import { PicPayGateway } from '../gateways/picpay.gateway';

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

async function buildService(overrides: Partial<{ transactionRepo: any; gateway: any }> = {}) {
  const transactionRepo = overrides.transactionRepo || makeTransactionRepo();
  const gateway = overrides.gateway || makeGateway();
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      PaymentService,
      { provide: getRepositoryToken(PaymentConfig), useValue: makeConfigRepo() },
      { provide: getRepositoryToken(Subscription), useValue: {} },
      { provide: getRepositoryToken(PaymentTransaction), useValue: transactionRepo },
      { provide: getRepositoryToken(Tenant), useValue: makeTenantRepo() },
      { provide: MercadoPagoGateway, useValue: gateway },
      { provide: PagSeguroGateway, useValue: makeGateway() },
      { provide: PicPayGateway, useValue: makeGateway() },
    ],
  }).compile();

  return { service: module.get(PaymentService), transactionRepo, gateway };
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
