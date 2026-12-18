import { PaymentService } from '../payment.service';
import { PaymentGateway } from '../entities/payment-config.entity';
import { BillingCycle, SubscriptionStatus } from '../entities/subscription.entity';
import { TransactionStatus, TransactionType } from '../entities/payment-transaction.entity';
import { MercadoPagoGateway } from '../gateways/mercado-pago.gateway';
import { PagSeguroGateway } from '../gateways/pagseguro.gateway';
import { PicPayGateway } from '../gateways/picpay.gateway';

describe('Mercado Pago authorized subscription payment persistence', () => {
  const originalRequireSignature = process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE;
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const localSubscriptionId = '22222222-2222-4222-8222-222222222222';
  const subscription = {
    id: localSubscriptionId,
    tenantId,
    gateway: PaymentGateway.MERCADO_PAGO,
    externalSubscriptionId: 'mp-preapproval-1',
    status: SubscriptionStatus.ACTIVE,
    billingCycle: BillingCycle.MONTHLY,
    currentPeriodStart: new Date('2026-02-28T10:15:00.000Z'),
    currentPeriodEnd: new Date('2026-03-31T10:15:00.000Z'),
  };
  let configRepository: any;
  let subscriptionRepository: any;
  let transactionRepository: any;
  let gateway: any;
  let service: PaymentService;

  const event = (status: TransactionStatus = TransactionStatus.APPROVED) => ({
    gateway: PaymentGateway.MERCADO_PAGO,
    event: 'subscription_authorized_payment',
    subscriptionId: 'mp-preapproval-1',
    externalReference: localSubscriptionId,
    paymentId: 'mp-payment-1',
    providerEventId: 'mp-authorized-1',
    status,
    rawStatus: status,
    amount: 199,
    billingPeriodStart: '2026-03-31T10:15:00.000Z',
    statusResolution: { kind: 'mapped', rawStatus: status, status },
  });

  beforeEach(() => {
    process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE = 'false';
    configRepository = { findOne: jest.fn().mockResolvedValue(null) };
    subscriptionRepository = { findOne: jest.fn().mockResolvedValue({ ...subscription }), save: jest.fn() };
    transactionRepository = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((row) => row),
      save: jest.fn(async (row) => row),
    };
    gateway = {
      initialize: jest.fn(),
      processWebhook: jest.fn().mockResolvedValue(event()),
      validateWebhookSignature: jest.fn().mockReturnValue(true),
    };
    service = new PaymentService(
      configRepository,
      subscriptionRepository,
      transactionRepository,
      {} as any,
      {} as any,
      gateway as MercadoPagoGateway,
      {} as PagSeguroGateway,
      {} as PicPayGateway,
    );
  });

  afterEach(() => {
    if (originalRequireSignature === undefined) delete process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE;
    else process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE = originalRequireSignature;
  });

  it('records an approved renewal under the exactly matched tenant subscription', async () => {
    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {});
    expect(transactionRepository.create).toHaveBeenCalledWith(expect.objectContaining({
      subscriptionId: localSubscriptionId,
      tenantId,
      gateway: PaymentGateway.MERCADO_PAGO,
      type: TransactionType.RENEWAL,
      status: TransactionStatus.APPROVED,
      externalPaymentId: 'mp-payment-1',
      externalTransactionId: 'mp-authorized-1',
      amount: 199,
    }));
    expect(transactionRepository.save).toHaveBeenCalledTimes(1);
    expect(subscriptionRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      currentPeriodStart: new Date('2026-03-31T10:15:00.000Z'),
      currentPeriodEnd: new Date('2026-04-30T10:15:00.000Z'),
    }));
  });

  it('records a real approved charge during pending cancellation and alerts without inventing a refund', async () => {
    const pending = {
      ...subscription,
      metadata: { cancellation: { status: 'pending', requestedAt: '2026-03-30T00:00:00.000Z' } },
    };
    subscriptionRepository.findOne.mockResolvedValue(pending);
    const alert = jest.fn().mockResolvedValue(undefined);
    (service as any).superAdminAlertService = { alert };

    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {});

    expect(transactionRepository.save).toHaveBeenCalledWith(expect.objectContaining({ status: TransactionStatus.APPROVED, type: TransactionType.RENEWAL }));
    expect(subscriptionRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      status: SubscriptionStatus.ACTIVE,
      metadata: { cancellation: expect.objectContaining({ status: 'pending' }) },
    }));
    expect(alert).toHaveBeenCalledWith(expect.objectContaining({
      type: 'billing_charge_after_cancellation_request', severity: 'critical', tenantId,
    }));
  });

  it('records a rejected attempt without canceling the active subscription', async () => {
    gateway.processWebhook.mockResolvedValue(event(TransactionStatus.REJECTED));
    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {});
    expect(transactionRepository.create).toHaveBeenCalledWith(expect.objectContaining({ status: TransactionStatus.REJECTED }));
    expect(subscriptionRepository.save).not.toHaveBeenCalled();
  });

  it('does not advance the period when an approved invoice has no authoritative debit date', async () => {
    gateway.processWebhook.mockResolvedValue({ ...event(), billingPeriodStart: undefined });
    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {});
    expect(transactionRepository.save).toHaveBeenCalledTimes(1);
    expect(subscriptionRepository.save).not.toHaveBeenCalled();
  });

  it('does not advance the period for an older approved invoice', async () => {
    gateway.processWebhook.mockResolvedValue({
      ...event(),
      billingPeriodStart: '2026-03-30T10:15:00.000Z',
    });
    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {});
    expect(transactionRepository.save).toHaveBeenCalledTimes(1);
    expect(subscriptionRepository.save).not.toHaveBeenCalled();
  });

  it('ignores missing provider identifiers and incomplete events', async () => {
    gateway.processWebhook.mockResolvedValue({ ...event(), providerEventId: undefined });
    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {});
    expect(transactionRepository.save).not.toHaveBeenCalled();
  });

  it('rejects cross-tenant or mismatched external references', async () => {
    gateway.processWebhook.mockResolvedValue({ ...event(), externalReference: '33333333-3333-4333-8333-333333333333' });
    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {});
    expect(transactionRepository.save).not.toHaveBeenCalled();
  });

  it('deduplicates repeated authorized-payment notifications', async () => {
    transactionRepository.findOne.mockResolvedValue({ idempotencyRequestHash: 'already-recorded' });
    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {});
    expect(transactionRepository.save).not.toHaveBeenCalled();
  });

  it('advances a repeated provider event from pending to approved without duplicating it', async () => {
    const prior = {
      id: 'renewal-1',
      tenantId,
      subscriptionId: localSubscriptionId,
      gateway: PaymentGateway.MERCADO_PAGO,
      type: TransactionType.RENEWAL,
      externalPaymentId: 'mp-payment-1',
      externalTransactionId: 'mp-authorized-1',
      amount: 199,
      status: TransactionStatus.PENDING,
      idempotencyRequestHash: 'previous-hash',
      gatewayResponse: {},
    };
    transactionRepository.findOne.mockResolvedValue(prior);
    await service.processWebhook(PaymentGateway.MERCADO_PAGO, {});
    expect(transactionRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      id: 'renewal-1',
      status: TransactionStatus.APPROVED,
    }));
    expect(subscriptionRepository.save).toHaveBeenCalledTimes(1);
  });
});
