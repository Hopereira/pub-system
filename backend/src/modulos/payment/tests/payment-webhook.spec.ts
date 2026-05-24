import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException } from '@nestjs/common';
import { PaymentService } from '../payment.service';
import { PaymentConfig, PaymentGateway, GatewayHomologationStatus } from '../entities/payment-config.entity';
import { Subscription } from '../entities/subscription.entity';
import { PaymentTransaction } from '../entities/payment-transaction.entity';
import { Tenant } from '../../../common/tenant/entities/tenant.entity';
import { MercadoPagoGateway } from '../gateways/mercado-pago.gateway';
import { PagSeguroGateway } from '../gateways/pagseguro.gateway';
import { PicPayGateway } from '../gateways/picpay.gateway';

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

// ─── Gateway mock ─────────────────────────────────────────────────────────────

const makeGatewayMock = (signatureValid = true) => ({
  name: PaymentGateway.MERCADO_PAGO,
  initialize: jest.fn(),
  createPayment: jest.fn(),
  createSubscription: jest.fn(),
  cancelSubscription: jest.fn(),
  getPaymentStatus: jest.fn(),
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
