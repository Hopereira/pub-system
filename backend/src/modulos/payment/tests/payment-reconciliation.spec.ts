import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { PaymentReconciliationService } from '../payment-reconciliation.service';
import { PaymentService } from '../payment.service';
import { Subscription, SubscriptionStatus, BillingCycle } from '../entities/subscription.entity';
import { PaymentTransaction } from '../entities/payment-transaction.entity';
import { Tenant, TenantStatus, TenantPlano } from '../../../common/tenant/entities/tenant.entity';
import { Plan } from '../../plan/entities/plan.entity';
import { PaymentConfig, PaymentGateway } from '../entities/payment-config.entity';
import { MercadoPagoGateway } from '../gateways/mercado-pago.gateway';
import { PagSeguroGateway } from '../gateways/pagseguro.gateway';
import { PicPayGateway } from '../gateways/picpay.gateway';

// ─── Factories de mocks ───────────────────────────────────────────────────────

const makeQb = () => ({
  select: jest.fn().mockReturnThis(),
  addSelect: jest.fn().mockReturnThis(),
  where: jest.fn().mockReturnThis(),
  andWhere: jest.fn().mockReturnThis(),
  getRawOne: jest.fn().mockResolvedValue({ total: '0', count: '0' }),
  getRawMany: jest.fn().mockResolvedValue([]),
  getCount: jest.fn().mockResolvedValue(0),
});

const mockSubscriptionRepo = () => ({
  find: jest.fn().mockResolvedValue([]),
  findOne: jest.fn().mockResolvedValue(null),
  count: jest.fn().mockResolvedValue(0),
  createQueryBuilder: jest.fn(() => makeQb()),
});

const mockTransactionRepo = () => ({
  find: jest.fn().mockResolvedValue([]),
  findOne: jest.fn().mockResolvedValue(null),
  count: jest.fn().mockResolvedValue(0),
  createQueryBuilder: jest.fn(() => makeQb()),
});

const mockTenantRepo = () => ({
  find: jest.fn().mockResolvedValue([]),
  findOne: jest.fn().mockResolvedValue(null),
});

const mockPlanRepo = () => ({
  find: jest.fn().mockResolvedValue([]),
});

// ─── PaymentReconciliationService ────────────────────────────────────────────

describe('PaymentReconciliationService', () => {
  let service: PaymentReconciliationService;
  let subscriptionRepo: ReturnType<typeof mockSubscriptionRepo>;
  let transactionRepo: ReturnType<typeof mockTransactionRepo>;
  let tenantRepo: ReturnType<typeof mockTenantRepo>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentReconciliationService,
        { provide: getRepositoryToken(Subscription), useFactory: mockSubscriptionRepo },
        { provide: getRepositoryToken(PaymentTransaction), useFactory: mockTransactionRepo },
        { provide: getRepositoryToken(Tenant), useFactory: mockTenantRepo },
        { provide: getRepositoryToken(Plan), useFactory: mockPlanRepo },
      ],
    }).compile();

    service = module.get(PaymentReconciliationService);
    subscriptionRepo = module.get(getRepositoryToken(Subscription));
    transactionRepo = module.get(getRepositoryToken(PaymentTransaction));
    tenantRepo = module.get(getRepositoryToken(Tenant));
  });

  // ─── MRR ──────────────────────────────────────────────────────────────────

  describe('getPaymentSummary — MRR/ARR', () => {
    it('returns not_available when no active subscriptions', async () => {
      const result = await service.getPaymentSummary();
      expect(result.mrr.status).toBe('not_available');
      expect(result.mrr.value).toBe(0);
    });

    it('calculates MRR correctly for monthly subscriptions', async () => {
      subscriptionRepo.find.mockResolvedValue([
        { status: SubscriptionStatus.ACTIVE, billingCycle: BillingCycle.MONTHLY, price: 199 },
        { status: SubscriptionStatus.ACTIVE, billingCycle: BillingCycle.MONTHLY, price: 99 },
      ]);

      const result = await service.getPaymentSummary();

      expect(result.mrr.status).toBe('real');
      expect(result.mrr.value).toBe(298);
    });

    it('calculates MRR for yearly subscriptions as price/12', async () => {
      subscriptionRepo.find.mockResolvedValue([
        { status: SubscriptionStatus.ACTIVE, billingCycle: BillingCycle.YEARLY, price: 1200 },
      ]);

      const result = await service.getPaymentSummary();

      expect(result.mrr.status).toBe('real');
      expect(result.mrr.value).toBe(100);
    });

    it('calculates ARR as MRR * 12', async () => {
      subscriptionRepo.find.mockResolvedValue([
        { status: SubscriptionStatus.ACTIVE, billingCycle: BillingCycle.MONTHLY, price: 100 },
      ]);

      const result = await service.getPaymentSummary();

      expect(result.arr.value).toBe(1200);
    });

    it('handles mixed billing cycles correctly', async () => {
      subscriptionRepo.find.mockResolvedValue([
        { status: SubscriptionStatus.ACTIVE, billingCycle: BillingCycle.MONTHLY, price: 200 },
        { status: SubscriptionStatus.ACTIVE, billingCycle: BillingCycle.YEARLY, price: 2400 },
      ]);

      const result = await service.getPaymentSummary();

      expect(result.mrr.value).toBe(400); // 200 + 2400/12
    });

    it('counts totalTransacoesAprovadas from repository', async () => {
      transactionRepo.count.mockResolvedValue(42);

      const result = await service.getPaymentSummary();

      expect(result.totalTransacoesAprovadas).toBe(42);
    });

    it('includes calculadoEm as ISO date string', async () => {
      const result = await service.getPaymentSummary();
      expect(result.calculadoEm).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });
  });

  // ─── Faturamento ──────────────────────────────────────────────────────────

  describe('getPaymentSummary — faturamento', () => {
    it('returns partial status with proxy reason when transactions exist', async () => {
      const qb = makeQb();
      qb.getRawOne.mockResolvedValue({ total: '500.00', count: '2' });
      transactionRepo.createQueryBuilder.mockReturnValue(qb);

      const result = await service.getPaymentSummary();

      expect(result.faturamentoHoje.status).toBe('partial');
      expect(result.faturamentoHoje.reason).toContain('proxy');
    });

    it('returns partial with value 0 when no transactions today', async () => {
      const result = await service.getPaymentSummary();
      expect(result.faturamentoHoje.value).toBe(0);
      expect(result.faturamentoHoje.status).toBe('partial');
    });
  });

  // ─── getTenantPaymentStatus ────────────────────────────────────────────────

  describe('getTenantPaymentStatus', () => {
    const baseTenant = {
      id: 'tenant-1',
      nome: 'Bar do João',
      slug: 'bar-joao',
      status: TenantStatus.ATIVO,
      plano: TenantPlano.PRO,
    };

    const futureDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const pastDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);

    it('returns active for ACTIVE subscription within period', async () => {
      tenantRepo.findOne.mockResolvedValue(baseTenant);
      subscriptionRepo.findOne.mockResolvedValue({
        status: SubscriptionStatus.ACTIVE,
        billingCycle: BillingCycle.MONTHLY,
        price: 199,
        currentPeriodEnd: futureDate,
        gateway: PaymentGateway.MERCADO_PAGO,
      });

      const result = await service.getTenantPaymentStatus('tenant-1');

      expect(result.paymentStatus).toBe('active');
      expect(result.mrrContribution).toBe(199);
      expect(result.confiabilidade).toBe('real');
      expect(result.nextBillingDate).toEqual(futureDate);
    });

    it('returns overdue when ACTIVE subscription but currentPeriodEnd in the past', async () => {
      tenantRepo.findOne.mockResolvedValue(baseTenant);
      subscriptionRepo.findOne.mockResolvedValue({
        status: SubscriptionStatus.ACTIVE,
        billingCycle: BillingCycle.MONTHLY,
        price: 199,
        currentPeriodEnd: pastDate,
        gateway: null,
      });

      const result = await service.getTenantPaymentStatus('tenant-1');

      expect(result.paymentStatus).toBe('overdue');
      expect(result.nextBillingDate).toEqual(pastDate);
    });

    it('returns trial for TRIAL tenant without active subscription', async () => {
      tenantRepo.findOne.mockResolvedValue({ ...baseTenant, status: TenantStatus.TRIAL });
      subscriptionRepo.findOne.mockResolvedValue(null);

      const result = await service.getTenantPaymentStatus('tenant-1');

      expect(result.paymentStatus).toBe('trial');
    });

    it('returns no_subscription when no subscription found', async () => {
      tenantRepo.findOne.mockResolvedValue(baseTenant);
      subscriptionRepo.findOne.mockResolvedValue(null);

      const result = await service.getTenantPaymentStatus('tenant-1');

      expect(result.paymentStatus).toBe('no_subscription');
      expect(result.mrrContribution).toBe(0);
    });

    it('returns pending_payment for PENDING subscription', async () => {
      tenantRepo.findOne.mockResolvedValue(baseTenant);
      subscriptionRepo.findOne.mockResolvedValue({
        status: SubscriptionStatus.PENDING,
        billingCycle: BillingCycle.MONTHLY,
        price: 99,
        currentPeriodEnd: null,
        gateway: null,
      });

      const result = await service.getTenantPaymentStatus('tenant-1');

      expect(result.paymentStatus).toBe('pending_payment');
    });

    it('returns cancelled for CANCELLED subscription', async () => {
      tenantRepo.findOne.mockResolvedValue(baseTenant);
      subscriptionRepo.findOne.mockResolvedValue({
        status: SubscriptionStatus.CANCELLED,
        billingCycle: BillingCycle.MONTHLY,
        price: 199,
        currentPeriodEnd: null,
        gateway: null,
      });

      const result = await service.getTenantPaymentStatus('tenant-1');

      expect(result.paymentStatus).toBe('cancelled');
    });

    it('computes yearly MRR contribution as price/12', async () => {
      tenantRepo.findOne.mockResolvedValue(baseTenant);
      subscriptionRepo.findOne.mockResolvedValue({
        status: SubscriptionStatus.ACTIVE,
        billingCycle: BillingCycle.YEARLY,
        price: 2400,
        currentPeriodEnd: futureDate,
        gateway: null,
      });

      const result = await service.getTenantPaymentStatus('tenant-1');

      expect(result.mrrContribution).toBe(200);
    });

    it('includes last approved transaction amount and date', async () => {
      tenantRepo.findOne.mockResolvedValue(baseTenant);
      subscriptionRepo.findOne.mockResolvedValue({
        status: SubscriptionStatus.ACTIVE,
        billingCycle: BillingCycle.MONTHLY,
        price: 199,
        currentPeriodEnd: futureDate,
        gateway: PaymentGateway.MERCADO_PAGO,
      });
      const txDate = new Date('2026-05-01');
      transactionRepo.findOne.mockResolvedValue({ amount: '199.00', updatedAt: txDate });

      const result = await service.getTenantPaymentStatus('tenant-1');

      expect(result.lastApprovedAmount).toBe(199);
      expect(result.lastApprovedAt).toEqual(txDate);
    });
  });

  // ─── listTenantPaymentStatuses ────────────────────────────────────────────

  describe('listTenantPaymentStatuses', () => {
    it('paginates results correctly', async () => {
      tenantRepo.find.mockResolvedValue(
        Array.from({ length: 25 }, (_, i) => ({
          id: `tenant-${i}`,
          nome: `Tenant ${i}`,
          slug: `tenant-${i}`,
          status: TenantStatus.ATIVO,
          plano: TenantPlano.BASIC,
        })),
      );
      subscriptionRepo.findOne.mockResolvedValue(null);

      const result = await service.listTenantPaymentStatuses({ page: 2, limit: 10 });

      expect(result.page).toBe(2);
      expect(result.limit).toBe(10);
      expect(result.total).toBe(25);
      expect(result.items.length).toBe(10);
    });

    it('filters by paymentStatus', async () => {
      tenantRepo.find.mockResolvedValue([
        { id: 'a', nome: 'A', slug: 'a', status: TenantStatus.ATIVO, plano: TenantPlano.PRO },
        { id: 'b', nome: 'B', slug: 'b', status: TenantStatus.ATIVO, plano: TenantPlano.FREE },
      ]);
      const futureDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      subscriptionRepo.findOne
        .mockResolvedValueOnce({
          status: SubscriptionStatus.ACTIVE,
          billingCycle: BillingCycle.MONTHLY,
          price: 99,
          currentPeriodEnd: futureDate,
          gateway: null,
        })
        .mockResolvedValueOnce(null);

      const result = await service.listTenantPaymentStatuses({ paymentStatus: 'active' });

      expect(result.items.length).toBe(1);
      expect(result.items[0].paymentStatus).toBe('active');
    });
  });
});

// ─── PaymentService.maskConfigSecrets ────────────────────────────────────────

describe('PaymentService — maskConfigSecrets', () => {
  let paymentService: PaymentService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentService,
        {
          provide: getRepositoryToken(PaymentConfig),
          useValue: { find: jest.fn(), findOne: jest.fn(), create: jest.fn(), save: jest.fn() },
        },
        {
          provide: getRepositoryToken(Subscription),
          useValue: { find: jest.fn(), findOne: jest.fn() },
        },
        {
          provide: getRepositoryToken(PaymentTransaction),
          useValue: { find: jest.fn(), findOne: jest.fn(), create: jest.fn(), save: jest.fn() },
        },
        {
          provide: getRepositoryToken(Tenant),
          useValue: { findOne: jest.fn() },
        },
        {
          provide: getRepositoryToken(Plan),
          useValue: { findOne: jest.fn() },
        },
        {
          provide: MercadoPagoGateway,
          useValue: { initialize: jest.fn(), name: PaymentGateway.MERCADO_PAGO },
        },
        {
          provide: PagSeguroGateway,
          useValue: { initialize: jest.fn(), name: PaymentGateway.PAGSEGURO },
        },
        {
          provide: PicPayGateway,
          useValue: { initialize: jest.fn(), name: PaymentGateway.PICPAY },
        },
      ],
    }).compile();

    paymentService = module.get(PaymentService);
  });

  it('masks accessToken/secretKey/webhookSecret keeping last 4 chars', () => {
    const config = {
      gateway: PaymentGateway.MERCADO_PAGO,
      accessToken: 'APP_USR-1234567890abcdef-WXYZ',
      secretKey: 'SECRET_KEY_12345678',
      webhookSecret: 'WEBHOOK_ABC',
      publicKey: 'APP_USR-PUBLIC',
      enabled: true,
      sandbox: false,
    } as any;

    const masked = paymentService.maskConfigSecrets(config);

    expect(masked.accessToken).toMatch(/^••••••••/);
    expect(masked.accessToken).toContain('WXYZ');
    expect(masked.secretKey).toMatch(/^••••••••/);
    expect(masked.secretKey).toContain('5678');
    expect(masked.webhookSecret).toMatch(/^••••••••/);
    expect(masked.publicKey).toBe('APP_USR-PUBLIC');
  });

  it('does not mask null/undefined secrets', () => {
    const config = {
      gateway: PaymentGateway.PICPAY,
      accessToken: null,
      secretKey: undefined,
      webhookSecret: null,
      publicKey: null,
      enabled: false,
      sandbox: true,
    } as any;

    const masked = paymentService.maskConfigSecrets(config);

    expect(masked.accessToken).toBeNull();
    expect(masked.secretKey).toBeUndefined();
    expect(masked.webhookSecret).toBeNull();
  });
});
