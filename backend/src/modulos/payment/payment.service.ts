import { createHash, randomUUID } from 'crypto';
import {
  BadGatewayException,
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  Optional,
  ConflictException,
  InternalServerErrorException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { PaymentConfig, PaymentGateway, GatewayHomologationStatus } from './entities/payment-config.entity';
import { Subscription, SubscriptionStatus, BillingCycle } from './entities/subscription.entity';
import {
  CheckoutCreationState,
  PaymentTransaction,
  TransactionStatus,
  TransactionType,
} from './entities/payment-transaction.entity';
import { LifecycleType, Tenant, TenantPlano, TenantStatus } from '../../common/tenant/entities/tenant.entity';
import { MercadoPagoGateway } from './gateways/mercado-pago.gateway';
import { PagSeguroGateway } from './gateways/pagseguro.gateway';
import { PicPayGateway } from './gateways/picpay.gateway';
import {
  IPaymentGateway,
  CreatePaymentData,
  CreateSubscriptionData,
  PaymentResult,
  SubscriptionResult,
  WebhookData,
} from './interfaces/payment-gateway.interface';
import { SentryService } from '../../common/monitoring/sentry.service';
import { FeatureGuard } from '../../common/tenant/guards/feature.guard';
import { Plan } from '../plan/entities/plan.entity';
import { calculateSubscriptionPeriod, parseProviderDate } from './subscription-period.util';
import { applyTenantStatusTransition } from '../../common/tenant/services/tenant-status-transition.util';
import { TenantTimelineEvent } from '../tenant-timeline/entities/tenant-timeline-event.entity';

const ACTIVE_CHECKOUT_STATUSES = [TransactionStatus.PENDING, TransactionStatus.IN_PROCESS];
const IDEMPOTENCY_KEY_REUSED = 'IDEMPOTENCY_KEY_REUSED';
const CHECKOUT_ALREADY_IN_PROGRESS = 'CHECKOUT_ALREADY_IN_PROGRESS';
const CHECKOUT_CREATION_UNCERTAIN = 'CHECKOUT_CREATION_UNCERTAIN';
const PLAN_NOT_FOUND = 'PLAN_NOT_FOUND';
const PLAN_INACTIVE = 'PLAN_INACTIVE';
const PLAN_PRICE_INVALID = 'PLAN_PRICE_INVALID';
const BILLING_CURRENCY = 'BRL';

type ResolvedPlanPricing = {
  amount: number;
  currency: string;
  plan: Plan;
};

type BillingPlanSnapshot = {
  planIdSnapshot: string | null;
  planCodeSnapshot: string;
  planNameSnapshot: string;
  billingCycleSnapshot: BillingCycle;
  unitAmountSnapshot: number;
  currencySnapshot: string;
  catalogUpdatedAtSnapshot: Date | null;
};

class RenewalApprovalDateRequiredError extends Error {}

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);
  private gateways: Map<PaymentGateway, IPaymentGateway> = new Map();

  constructor(
    @InjectRepository(PaymentConfig)
    private readonly configRepository: Repository<PaymentConfig>,
    @InjectRepository(Subscription)
    private readonly subscriptionRepository: Repository<Subscription>,
    @InjectRepository(PaymentTransaction)
    private readonly transactionRepository: Repository<PaymentTransaction>,
    @InjectRepository(Tenant)
    private readonly tenantRepository: Repository<Tenant>,
    @InjectRepository(Plan)
    private readonly planRepository: Repository<Plan>,
    private readonly mercadoPagoGateway: MercadoPagoGateway,
    private readonly pagSeguroGateway: PagSeguroGateway,
    private readonly picPayGateway: PicPayGateway,
    @Optional() private readonly sentryService?: SentryService,
    @Optional() @InjectRepository(TenantTimelineEvent)
    private readonly timelineRepository?: Repository<TenantTimelineEvent>,
  ) {
    this.gateways.set(PaymentGateway.MERCADO_PAGO, mercadoPagoGateway);
    this.gateways.set(PaymentGateway.PAGSEGURO, pagSeguroGateway);
    this.gateways.set(PaymentGateway.PICPAY, picPayGateway);
  }

  /**
   * Inicializa os gateways com as configurações do banco
   */
  async initializeGateways(): Promise<void> {
    try {
      const configs = await this.configRepository.find({ where: { enabled: true } });
      
      for (const config of configs) {
        const gateway = this.gateways.get(config.gateway);
        if (gateway) {
          gateway.initialize({
            publicKey: config.publicKey,
            accessToken: config.accessToken,
            secretKey: config.secretKey,
            webhookSecret: config.webhookSecret,
            sandbox: config.sandbox,
          });
        }
      }
      
      this.logger.log(`✅ ${configs.length} gateway(s) de pagamento inicializado(s)`);
    } catch (error) {
      // Gracefully handle missing table in test environments
      this.logger.warn(`⚠️ Não foi possível inicializar gateways de pagamento: ${error.message}`);
    }
  }

  /**
   * Retorna gateways disponíveis para o tenant (habilitados e homologados).
   * Gateways com status UI_DISABLED, BACKEND_DISABLED ou NOT_IMPLEMENTED
   * não são retornados para evitar apresentar opções de cobrança não operacionais.
   */
  async getAvailableGateways(): Promise<PaymentConfig[]> {
    const all = await this.configRepository.find({
      where: { enabled: true },
      select: ['id', 'gateway', 'displayName', 'logoUrl', 'sandbox', 'homologationStatus'],
    });

    const hiddenStatuses = new Set<GatewayHomologationStatus | null>([
      GatewayHomologationStatus.UI_DISABLED,
      GatewayHomologationStatus.BACKEND_DISABLED,
      GatewayHomologationStatus.NOT_IMPLEMENTED,
    ]);

    return all.filter(
      (c) => !hiddenStatuses.has(c.homologationStatus),
    );
  }

  /**
   * Retorna todas as configurações (Super Admin) com secrets mascarados.
   * Campos sensíveis (accessToken, secretKey, webhookSecret) são mascarados.
   * publicKey é seguro para exibição parcial.
   */
  async getAllConfigs(): Promise<PaymentConfig[]> {
    const configs = await this.configRepository.find();
    return configs.map((c) => this.maskConfigSecrets(c));
  }

  /**
   * Mascara campos sensíveis de uma configuração de gateway.
   * Retorna objeto com secrets substituídos por '••••••••xxxx'.
   * Usado apenas para exibição — nunca para uso interno do gateway.
   */
  maskConfigSecrets(config: PaymentConfig): PaymentConfig {
    const masked = { ...config };
    if (masked.accessToken) {
      masked.accessToken = '••••••••' + masked.accessToken.slice(-4);
    }
    if (masked.secretKey) {
      masked.secretKey = '••••••••' + masked.secretKey.slice(-4);
    }
    if (masked.webhookSecret) {
      masked.webhookSecret = '••••••••' + masked.webhookSecret.slice(-4);
    }
    return masked;
  }

  /**
   * Atualiza configuração de um gateway (Super Admin)
   */
  async updateConfig(
    gateway: PaymentGateway,
    data: Partial<PaymentConfig>,
  ): Promise<PaymentConfig> {
    let config = await this.configRepository.findOne({ where: { gateway } });
    
    if (!config) {
      config = this.configRepository.create({ gateway });
    }

    Object.assign(config, data);
    const saved = await this.configRepository.save(config);

    // Reinicializar gateway se estiver habilitado
    if (saved.enabled) {
      const gatewayInstance = this.gateways.get(gateway);
      if (gatewayInstance) {
        gatewayInstance.initialize({
          publicKey: saved.publicKey,
          accessToken: saved.accessToken,
          secretKey: saved.secretKey,
          webhookSecret: saved.webhookSecret,
          sandbox: saved.sandbox,
        });
      }
    }

    this.logger.log(`✅ Configuração do gateway ${gateway} atualizada`);
    return saved;
  }

  /**
   * Cria checkout para upgrade de plano
   */
  async createPlanCheckout(
    tenantId: string,
    targetPlan: TenantPlano,
    billingCycle: BillingCycle,
    gateway: PaymentGateway,
    customerData: { email: string; name: string; document?: string },
    urls: { success: string; failure: string; webhook: string },
    clientIdempotencyKey?: string | null,
  ): Promise<PaymentResult> {
    // Validar tenant
    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException('Tenant não encontrado');
    }

    // Validar gateway
    const config = await this.configRepository.findOne({
      where: { gateway, enabled: true },
    });
    if (!config) {
      throw new BadRequestException(`Gateway ${gateway} não está disponível`);
    }

    // Bloquear gateways não homologados para produção
    const blockedStatuses: GatewayHomologationStatus[] = [
      GatewayHomologationStatus.BACKEND_DISABLED,
      GatewayHomologationStatus.NOT_IMPLEMENTED,
    ];
    if (config.homologationStatus && blockedStatuses.includes(config.homologationStatus)) {
      this.logger.warn(`🚫 Tentativa de checkout com gateway não homologado: ${gateway} (${config.homologationStatus})`);
      throw new BadRequestException(
        `Gateway ${gateway} não está disponível para cobranças neste momento (status: ${config.homologationStatus}).`,
      );
    }

    const pricing = await this.resolvePlanPricing(targetPlan, billingCycle);
    const price = pricing.amount;

    if (price === 0) {
      if (targetPlan !== TenantPlano.FREE) {
        throw new InternalServerErrorException({
          code: PLAN_PRICE_INVALID,
          message: 'Preço do plano inválido.',
        });
      }
      throw new BadRequestException('Plano FREE não requer pagamento');
    }

    const gatewayInstance = this.gateways.get(gateway);
    if (!gatewayInstance) {
      throw new BadRequestException('Gateway não configurado');
    }

    gatewayInstance.initialize({
      publicKey: config.publicKey,
      accessToken: config.accessToken,
      secretKey: config.secretKey,
      webhookSecret: config.webhookSecret,
      sandbox: config.sandbox,
    });

    const currency = pricing.currency;
    const planSnapshot = this.buildPlanSnapshot(pricing.plan, billingCycle, price, currency);
    const idempotencyRequestHash = this.buildCheckoutRequestHash(
      tenantId,
      targetPlan,
      billingCycle,
      gateway,
      price,
      currency,
    );
    const checkoutIntentHash = this.buildCheckoutIntentHash(tenantId);

    if (clientIdempotencyKey) {
      const transactionByClientKey = await this.findCheckoutByClientKey(tenantId, clientIdempotencyKey);
      if (transactionByClientKey) {
        this.assertSameIdempotencyRequest(transactionByClientKey, idempotencyRequestHash);
        return this.responseForExistingCheckout(transactionByClientKey, true);
      }
    }

    let transaction = await this.findActiveTenantCheckout(tenantId);
    if (transaction) {
      return this.responseForExistingCheckout(transaction, false);
    }

    try {
      transaction = this.transactionRepository.create({
        tenantId,
        gateway,
        type: TransactionType.UPGRADE,
        status: TransactionStatus.PENDING,
        amount: price,
        currency,
        ...planSnapshot,
        description: `Upgrade para plano ${targetPlan} (${billingCycle})`,
        clientIdempotencyKey: clientIdempotencyKey || null,
        idempotencyRequestHash,
        checkoutIntentHash,
        checkoutCreationState: CheckoutCreationState.RESERVED,
        metadata: { targetPlan, billingCycle, idempotencyRequestHash, checkoutIntentHash },
      });
      await this.transactionRepository.save(transaction);
    } catch (error) {
      if (!this.isExpectedCheckoutUniqueViolation(error)) {
        throw error;
      }

      transaction = clientIdempotencyKey
        ? await this.findCheckoutByClientKey(tenantId, clientIdempotencyKey)
        : await this.findActiveTenantCheckout(tenantId);
      if (!transaction) {
        throw new ConflictException({
          code: CHECKOUT_ALREADY_IN_PROGRESS,
          message: 'Checkout já está em criação. Tente novamente em instantes.',
        });
      }
      if (clientIdempotencyKey) {
        this.assertSameIdempotencyRequest(transaction, idempotencyRequestHash);
      }
      return this.responseForExistingCheckout(transaction, false);
    }

    const checkoutCreationToken = randomUUID();
    const ownsCreation = await this.acquireCheckoutCreationOwnership(transaction, checkoutCreationToken);
    if (!ownsCreation) {
      const current = await this.findTransactionByIdForTenant(tenantId, transaction.id);
      return this.responseForExistingCheckout(current || transaction, false);
    }

    const paymentData: CreatePaymentData = {
      customer: customerData,
      amount: price,
      description: `PubSystem - Plano ${targetPlan} (${billingCycle === 'monthly' ? 'Mensal' : 'Anual'})`,
      metadata: {
        externalReference: transaction.id,
        clientIdempotencyKey: this.maskIdempotencyKey(clientIdempotencyKey),
        idempotencyRequestHash,
        checkoutIntentHash,
        tenantId,
        targetPlan,
        billingCycle,
        planCode: pricing.plan.code,
        planName: pricing.plan.name,
        catalogUpdatedAt: pricing.plan.updatedAt?.toISOString(),
        webhookUrl: urls.webhook,
      },
      successUrl: urls.success,
      failureUrl: urls.failure,
    };

    let result: PaymentResult;
    try {
      result = await gatewayInstance.createPayment(paymentData);
    } catch (error) {
      await this.markCheckoutCreationUncertain(transaction, checkoutCreationToken, error);
      throw new ServiceUnavailableException({
        code: CHECKOUT_CREATION_UNCERTAIN,
        message: 'Criação do checkout ficou incerta. Aguarde reconciliação antes de tentar novamente.',
      });
    }

    if (!result.success) {
      await this.markCheckoutCreationFailed(transaction, checkoutCreationToken, result.error || 'Gateway não criou checkout');
      return {
        ...result,
        transactionId: transaction.id,
        status: TransactionStatus.REJECTED,
        error: result.error || 'Gateway não criou checkout',
      };
    }

    await this.markCheckoutCreationCreated(transaction, checkoutCreationToken, result, gateway);
    return { ...result, transactionId: transaction.id };
  }

  private async resolvePlanPricing(
    targetPlan: TenantPlano,
    billingCycle: BillingCycle,
  ): Promise<ResolvedPlanPricing> {
    const plan = await this.planRepository.findOne({
      where: { code: targetPlan },
    });

    if (!plan) {
      throw new NotFoundException({
        code: PLAN_NOT_FOUND,
        message: 'Plano não encontrado.',
      });
    }

    if (!plan.isActive) {
      throw new ConflictException({
        code: PLAN_INACTIVE,
        message: 'Plano inativo não pode ser contratado.',
      });
    }

    const rawAmount = billingCycle === BillingCycle.MONTHLY
      ? plan.priceMonthly
      : plan.priceYearly;

    return {
      amount: this.normalizePlanAmount(rawAmount),
      currency: BILLING_CURRENCY,
      plan,
    };
  }

  private buildPlanSnapshot(
    plan: Plan,
    billingCycle: BillingCycle,
    amount: number,
    currency: string,
  ): BillingPlanSnapshot {
    return {
      planIdSnapshot: plan.id ?? null,
      planCodeSnapshot: plan.code,
      planNameSnapshot: plan.name,
      billingCycleSnapshot: billingCycle,
      unitAmountSnapshot: amount,
      currencySnapshot: currency,
      catalogUpdatedAtSnapshot: plan.updatedAt ?? null,
    };
  }

  private normalizePlanAmount(value: unknown): number {
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount < 0) {
      throw new InternalServerErrorException({
        code: PLAN_PRICE_INVALID,
        message: 'Preço do plano inválido.',
      });
    }

    const cents = amount * 100;
    if (Math.abs(cents - Math.round(cents)) > 1e-6) {
      throw new InternalServerErrorException({
        code: PLAN_PRICE_INVALID,
        message: 'Preço do plano inválido.',
      });
    }

    return Math.round(cents) / 100;
  }

  private buildCheckoutRequestHash(
    tenantId: string,
    targetPlan: TenantPlano,
    billingCycle: BillingCycle,
    gateway: PaymentGateway,
    amount: number,
    currency: string,
  ): string {
    return this.sha256({
      amount,
      billingCycle,
      currency,
      gateway,
      operation: 'UPGRADE_CHECKOUT',
      targetPlan,
      tenantId,
    });
  }

  private buildCheckoutIntentHash(tenantId: string): string {
    return this.sha256({
      operation: 'UPGRADE_CHECKOUT',
      tenantId,
    });
  }

  private sha256(value: Record<string, unknown>): string {
    return createHash('sha256').update(JSON.stringify(value, Object.keys(value).sort())).digest('hex');
  }

  private async findCheckoutByClientKey(
    tenantId: string,
    clientIdempotencyKey: string,
  ): Promise<PaymentTransaction | null> {
    return this.transactionRepository.findOne({
      where: {
        tenantId,
        clientIdempotencyKey,
        type: TransactionType.UPGRADE,
      },
      order: { createdAt: 'DESC' },
    });
  }

  private async findActiveTenantCheckout(tenantId: string): Promise<PaymentTransaction | null> {
    return this.transactionRepository.findOne({
      where: {
        tenantId,
        type: TransactionType.UPGRADE,
        status: In(ACTIVE_CHECKOUT_STATUSES),
      },
      order: { createdAt: 'DESC' },
    });
  }

  private async findTransactionByIdForTenant(tenantId: string, id: string): Promise<PaymentTransaction | null> {
    return this.transactionRepository.findOne({
      where: { id, tenantId, type: TransactionType.UPGRADE },
    });
  }

  private assertSameIdempotencyRequest(transaction: PaymentTransaction, idempotencyRequestHash: string): void {
    if (
      transaction.idempotencyRequestHash &&
      transaction.idempotencyRequestHash !== idempotencyRequestHash
    ) {
      throw new ConflictException({
        code: IDEMPOTENCY_KEY_REUSED,
        message: 'Idempotency-Key já foi usada com outro payload.',
      });
    }
  }

  private responseForExistingCheckout(transaction: PaymentTransaction, reused: boolean): PaymentResult {
    const canReuseCreatedCheckout = reused || !transaction.clientIdempotencyKey;
    if (
      canReuseCreatedCheckout &&
      transaction.checkoutCreationState === CheckoutCreationState.CREATED &&
      transaction.metadata?.checkoutUrl
    ) {
      return this.paymentResultFromTransaction(transaction, reused);
    }

    if (transaction.checkoutCreationState === CheckoutCreationState.FAILED) {
      return {
        success: false,
        paymentId: transaction.externalPaymentId,
        transactionId: transaction.id,
        status: transaction.status,
        error: transaction.failureReason || 'Checkout não foi criado',
      };
    }

    if (transaction.checkoutCreationState === CheckoutCreationState.UNCERTAIN) {
      throw new ServiceUnavailableException({
        code: CHECKOUT_CREATION_UNCERTAIN,
        message: 'Criação do checkout ficou incerta. Aguarde reconciliação antes de tentar novamente.',
      });
    }

    throw new ConflictException({
      code: CHECKOUT_ALREADY_IN_PROGRESS,
      message: 'Checkout já está em criação. Tente novamente em instantes.',
    });
  }

  private paymentResultFromTransaction(transaction: PaymentTransaction, reused: boolean): PaymentResult & { reused?: boolean } {
    return {
      success: true,
      paymentId: transaction.externalPaymentId,
      transactionId: transaction.id,
      status: transaction.status,
      checkoutUrl: transaction.metadata?.checkoutUrl,
      qrCode: transaction.metadata?.qrCode,
      qrCodeBase64: transaction.metadata?.qrCodeBase64,
      pixCode: transaction.metadata?.pixCode,
      boletoUrl: transaction.metadata?.boletoUrl,
      boletoBarcode: transaction.metadata?.boletoBarcode,
      rawResponse: transaction.gatewayResponse,
      reused,
    };
  }

  private async acquireCheckoutCreationOwnership(
    transaction: PaymentTransaction,
    checkoutCreationToken: string,
  ): Promise<boolean> {
    const manager = (this.transactionRepository as any).manager;
    if (manager?.createQueryBuilder) {
      const result = await manager
        .createQueryBuilder()
        .update(PaymentTransaction)
        .set({
          checkoutCreationToken,
          checkoutCreationStartedAt: new Date(),
          checkoutCreationState: CheckoutCreationState.CREATING,
        })
        .where('id = :id', { id: transaction.id })
        .andWhere('tenantId = :tenantId', { tenantId: transaction.tenantId })
        .andWhere('checkoutCreationToken IS NULL')
        .andWhere('checkoutCreationState = :checkoutCreationState', {
          checkoutCreationState: CheckoutCreationState.RESERVED,
        })
        .returning(['id'])
        .execute();

      return Array.isArray(result.raw) && result.raw.length === 1;
    }

    if (transaction.checkoutCreationToken || transaction.checkoutCreationState !== CheckoutCreationState.RESERVED) {
      return false;
    }
    transaction.checkoutCreationToken = checkoutCreationToken;
    transaction.checkoutCreationStartedAt = new Date();
    transaction.checkoutCreationState = CheckoutCreationState.CREATING;
    await this.transactionRepository.save(transaction);
    return true;
  }

  private async markCheckoutCreationCreated(
    transaction: PaymentTransaction,
    checkoutCreationToken: string,
    result: PaymentResult,
    gateway: PaymentGateway,
  ): Promise<void> {
    const metadata = {
      ...(transaction.metadata || {}),
      ...(gateway === PaymentGateway.MERCADO_PAGO && result.paymentId
        ? { mercadoPagoPreferenceId: result.paymentId }
        : {}),
      checkoutUrl: result.checkoutUrl,
      qrCode: result.qrCode,
      qrCodeBase64: result.qrCodeBase64,
      pixCode: result.pixCode,
      boletoUrl: result.boletoUrl,
      boletoBarcode: result.boletoBarcode,
    };
    await this.finalizeCheckoutCreation(transaction, checkoutCreationToken, {
      externalPaymentId: result.paymentId,
      gatewayResponse: result.rawResponse,
      metadata,
      checkoutCreationState: CheckoutCreationState.CREATED,
      checkoutCreationToken: null,
    });
  }

  private async markCheckoutCreationFailed(
    transaction: PaymentTransaction,
    checkoutCreationToken: string,
    failureReason: string,
  ): Promise<void> {
    await this.finalizeCheckoutCreation(transaction, checkoutCreationToken, {
      status: TransactionStatus.REJECTED,
      checkoutCreationState: CheckoutCreationState.FAILED,
      checkoutCreationToken: null,
      failureReason: this.sanitizeFailureReason(failureReason),
    });
  }

  private async markCheckoutCreationUncertain(
    transaction: PaymentTransaction,
    checkoutCreationToken: string,
    error: unknown,
  ): Promise<void> {
    await this.finalizeCheckoutCreation(transaction, checkoutCreationToken, {
      checkoutCreationState: CheckoutCreationState.UNCERTAIN,
      failureReason: this.sanitizeFailureReason(error instanceof Error ? error.message : String(error)),
    });
  }

  private async finalizeCheckoutCreation(
    transaction: PaymentTransaction,
    checkoutCreationToken: string,
    patch: Partial<PaymentTransaction>,
  ): Promise<void> {
    const manager = (this.transactionRepository as any).manager;
    if (manager?.createQueryBuilder) {
      const result = await manager
        .createQueryBuilder()
        .update(PaymentTransaction)
        .set(patch)
        .where('id = :id', { id: transaction.id })
        .andWhere('tenantId = :tenantId', { tenantId: transaction.tenantId })
        .andWhere('checkoutCreationToken = :checkoutCreationToken', { checkoutCreationToken })
        .returning(['id'])
        .execute();

      if (!Array.isArray(result.raw) || result.raw.length !== 1) {
        throw new ConflictException({
          code: CHECKOUT_ALREADY_IN_PROGRESS,
          message: 'Checkout foi atualizado por outra requisição.',
        });
      }
      return;
    }

    Object.assign(transaction, patch);
    await this.transactionRepository.save(transaction);
  }

  private sanitizeFailureReason(value: string): string {
    return value.replace(/\s+/g, ' ').slice(0, 240);
  }

  private maskIdempotencyKey(clientIdempotencyKey?: string | null): string | undefined {
    if (!clientIdempotencyKey) return undefined;
    return `${clientIdempotencyKey.slice(0, 8)}...${clientIdempotencyKey.slice(-4)}`;
  }

  private isExpectedCheckoutUniqueViolation(error: any): boolean {
    const code = error?.code || error?.driverError?.code;
    const constraint = String(error?.constraint || error?.driverError?.constraint || '');
    return (
      code === '23505' &&
      [
        'ux_payment_transactions_client_idempotency',
        'ux_payment_transactions_active_upgrade_per_tenant',
      ].includes(constraint)
    );
  }

  /**
   * Cria assinatura recorrente
   */
  async createSubscription(
    tenantId: string,
    targetPlan: TenantPlano,
    billingCycle: BillingCycle,
    gateway: PaymentGateway,
    customerData: { email: string; name: string; document?: string },
    urls: { back: string; webhook: string },
  ): Promise<SubscriptionResult> {
    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException('Tenant não encontrado');
    }

    const config = await this.configRepository.findOne({
      where: { gateway, enabled: true },
    });
    if (!config) {
      throw new BadRequestException(`Gateway ${gateway} não está disponível`);
    }

    // Bloquear gateways não homologados
    const blockedSubscriptionStatuses: GatewayHomologationStatus[] = [
      GatewayHomologationStatus.BACKEND_DISABLED,
      GatewayHomologationStatus.NOT_IMPLEMENTED,
    ];
    if (config.homologationStatus && blockedSubscriptionStatuses.includes(config.homologationStatus)) {
      this.logger.warn(`🚫 Tentativa de assinatura com gateway não homologado: ${gateway} (${config.homologationStatus})`);
      throw new BadRequestException(
        `Gateway ${gateway} não está disponível para assinaturas neste momento (status: ${config.homologationStatus}).`,
      );
    }

    const pricing = await this.resolvePlanPricing(targetPlan, billingCycle);
    const price = pricing.amount;
    const currency = pricing.currency;
    const planSnapshot = this.buildPlanSnapshot(pricing.plan, billingCycle, price, currency);

    if (price === 0) {
      if (targetPlan !== TenantPlano.FREE) {
        throw new InternalServerErrorException({
          code: PLAN_PRICE_INVALID,
          message: 'Preço do plano inválido.',
        });
      }
      throw new BadRequestException('Plano FREE não requer assinatura');
    }

    // Criar registro de assinatura
    const subscription = this.subscriptionRepository.create({
      tenantId,
      plano: targetPlan,
      status: SubscriptionStatus.PENDING,
      billingCycle,
      gateway,
      price,
      ...planSnapshot,
    });
    await this.subscriptionRepository.save(subscription);

    // Criar assinatura no gateway
    const gatewayInstance = this.gateways.get(gateway);
    if (!gatewayInstance) {
      throw new BadRequestException('Gateway não configurado');
    }

    gatewayInstance.initialize({
      publicKey: config.publicKey,
      accessToken: config.accessToken,
      secretKey: config.secretKey,
      webhookSecret: config.webhookSecret,
      sandbox: config.sandbox,
    });

    const subscriptionData: CreateSubscriptionData = {
      customer: customerData,
      planId: targetPlan,
      planName: `PubSystem - Plano ${pricing.plan.name}`,
      price,
      billingCycle: billingCycle === BillingCycle.MONTHLY ? 'monthly' : 'yearly',
      metadata: {
        externalReference: subscription.id,
        tenantId,
        planCode: pricing.plan.code,
        planName: pricing.plan.name,
        catalogUpdatedAt: pricing.plan.updatedAt?.toISOString(),
        backUrl: urls.back,
        webhookUrl: urls.webhook,
      },
    };

    const result = await gatewayInstance.createSubscription(subscriptionData);

    if (result.success && result.subscriptionId) {
      subscription.externalSubscriptionId = result.subscriptionId;
      subscription.externalCustomerId = result.customerId;
      await this.subscriptionRepository.save(subscription);
    }

    return result;
  }

  private canTransitionPaymentStatus(
    current: TransactionStatus,
    next: TransactionStatus,
  ): boolean {
    if (current === next) return false;

    const allowedTransitions: Partial<Record<TransactionStatus, TransactionStatus[]>> = {
      [TransactionStatus.PENDING]: [
        TransactionStatus.IN_PROCESS,
        TransactionStatus.APPROVED,
        TransactionStatus.REJECTED,
        TransactionStatus.CANCELLED,
      ],
      [TransactionStatus.IN_PROCESS]: [
        TransactionStatus.APPROVED,
        TransactionStatus.REJECTED,
        TransactionStatus.CANCELLED,
      ],
      [TransactionStatus.APPROVED]: [TransactionStatus.REFUNDED],
    };

    return allowedTransitions[current]?.includes(next) ?? false;
  }

  private canTransitionSubscriptionStatus(
    current: SubscriptionStatus,
    next: SubscriptionStatus,
  ): boolean {
    if (current === next) return false;

    const allowedTransitions: Partial<Record<SubscriptionStatus, SubscriptionStatus[]>> = {
      [SubscriptionStatus.PENDING]: [
        SubscriptionStatus.ACTIVE,
        SubscriptionStatus.CANCELLED,
        SubscriptionStatus.EXPIRED,
      ],
      [SubscriptionStatus.TRIAL]: [
        SubscriptionStatus.ACTIVE,
        SubscriptionStatus.CANCELLED,
        SubscriptionStatus.EXPIRED,
      ],
      [SubscriptionStatus.ACTIVE]: [
        SubscriptionStatus.CANCELLED,
        SubscriptionStatus.EXPIRED,
      ],
    };

    return allowedTransitions[current]?.includes(next) ?? false;
  }

  private resolveActivationPeriod(
    subscription: Subscription,
    webhookData: WebhookData,
    activatedAt: Date,
  ): { currentPeriodStart: Date; currentPeriodEnd: Date } | null {
    if (subscription.currentPeriodStart && subscription.currentPeriodEnd) {
      return null;
    }

    const existingStart = parseProviderDate(subscription.currentPeriodStart);
    const existingEnd = parseProviderDate(subscription.currentPeriodEnd);
    const providerStart = parseProviderDate(webhookData.periodStart);
    const providerEnd =
      parseProviderDate(webhookData.periodEnd) ||
      parseProviderDate(webhookData.nextBillingDate);

    const currentPeriodStart = existingStart || providerStart || new Date(activatedAt.getTime());
    let currentPeriodEnd = existingEnd || providerEnd;

    if (currentPeriodEnd && currentPeriodEnd <= currentPeriodStart) {
      this.logger.warn(
        `Período oficial ignorado para subscription=${subscription.id}: fim <= início`,
      );
      currentPeriodEnd = null;
    }

    if (!currentPeriodEnd) {
      currentPeriodEnd = calculateSubscriptionPeriod(
        currentPeriodStart,
        subscription.billingCycle,
      ).currentPeriodEnd;
    }

    if (existingEnd && currentPeriodEnd < existingEnd) {
      this.logger.warn(
        `Período oficial ignorado para subscription=${subscription.id}: fim regressivo`,
      );
      currentPeriodEnd = existingEnd;
    }

    return {
      currentPeriodStart,
      currentPeriodEnd,
    };
  }

  private applyActivationPeriodIfMissing(
    subscription: Subscription,
    webhookData: WebhookData,
    activatedAt: Date,
  ): void {
    const period = this.resolveActivationPeriod(subscription, webhookData, activatedAt);
    if (!period) return;

    if (!subscription.currentPeriodStart) {
      subscription.currentPeriodStart = period.currentPeriodStart;
    }
    if (!subscription.currentPeriodEnd) {
      subscription.currentPeriodEnd = period.currentPeriodEnd;
    }
  }

  private shouldSyncMercadoPagoPaymentId(
    transaction: PaymentTransaction,
    nextStatus: TransactionStatus,
    incomingPaymentId: string,
  ): boolean {
    if (!incomingPaymentId) return false;
    if (transaction.externalPaymentId === incomingPaymentId) return false;
    if (!transaction.externalPaymentId) return true;

    const knownPaymentId = transaction.metadata?.mercadoPagoPaymentId;
    if (typeof knownPaymentId === 'string' && knownPaymentId && knownPaymentId !== incomingPaymentId) {
      return false;
    }

    return transaction.status !== nextStatus;
  }

  private isLocalTransactionId(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  }

  private async findTransactionForWebhook(
    gateway: PaymentGateway,
    webhookData: WebhookData,
  ): Promise<PaymentTransaction | null> {
    if (webhookData.externalReference) {
      if (!this.isLocalTransactionId(webhookData.externalReference)) {
        this.logger.warn(`Webhook ${gateway} ignorado: externalReference inválido`);
        return null;
      }

      const transaction = await this.transactionRepository.findOne({
        where: { id: webhookData.externalReference },
      });

      if (!transaction) {
        this.logger.warn(`Webhook ${gateway} ignorado: transação não encontrada por externalReference`);
        return null;
      }

      if (transaction.gateway !== gateway || transaction.type !== TransactionType.UPGRADE || !transaction.tenantId) {
        this.logger.warn(`Webhook ${gateway} ignorado: transação incompatível`);
        return null;
      }

      return transaction;
    }

    if (!webhookData.paymentId) return null;

    const transaction = await this.transactionRepository.findOne({
      where: { externalPaymentId: webhookData.paymentId },
    });

    if (!transaction || transaction.gateway !== gateway || transaction.type !== TransactionType.UPGRADE || !transaction.tenantId) {
      if (transaction) this.logger.warn(`Webhook ${gateway} ignorado: transação legada incompatível`);
      return null;
    }

    return transaction;
  }

  /**
   * Processa webhook de pagamento
   */
  async processWebhook(
    gateway: PaymentGateway,
    payload: any,
    signature?: string,
  ): Promise<void> {
    const gatewayInstance = this.gateways.get(gateway);
    if (!gatewayInstance) {
      throw new BadRequestException('Gateway não encontrado');
    }

    // Inicializar gateway com todas as credenciais (incluindo webhookSecret para validação)
    const config = await this.configRepository.findOne({ where: { gateway } });
    if (config) {
      gatewayInstance.initialize({
        publicKey: config.publicKey,
        accessToken: config.accessToken,
        secretKey: config.secretKey,
        webhookSecret: config.webhookSecret,
        sandbox: config.sandbox,
      });
    }

    // Validar assinatura do webhook
    //
    // Quando PAYMENT_WEBHOOK_REQUIRE_SIGNATURE=true (padrão em produção):
    //   1. Gateway sem webhookSecret configurado → MISCONFIGURED (rejeitado)
    //   2. Sem header de assinatura → rejeitado
    //   3. Assinatura inválida → rejeitado
    //   4. Assinatura válida → processado
    //
    // ⚠️ IMPORTANTE: a condição NÃO usa hasWebhookSecret para "escapar" a validação.
    //   Isso evita o bug onde hasWebhookSecret=false permitia bypass silencioso.
    const requireSignature = process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE !== 'false';
    const hasWebhookSecret = !!(config?.webhookSecret);

    if (requireSignature) {
      if (!hasWebhookSecret) {
        this.logger.warn(`🚨 Webhook ${gateway} rejeitado: gateway sem webhookSecret configurado (MISCONFIGURED)`);
        throw new BadRequestException(
          `Gateway ${gateway} não está configurado corretamente para receber webhooks (webhookSecret ausente).`,
        );
      }

      if (!signature) {
        this.logger.warn(`🚨 Webhook ${gateway} rejeitado: assinatura ausente`);
        throw new BadRequestException('Assinatura do webhook obrigatória mas não fornecida');
      }

      if (!gatewayInstance.validateWebhookSignature(payload, signature)) {
        this.logger.warn(`🚨 Webhook ${gateway} rejeitado: assinatura inválida`);
        throw new BadRequestException('Assinatura do webhook inválida');
      }
    } else if (signature) {
      // requireSignature=false mas assinatura presente: validar se possível (best-effort)
      if (!gatewayInstance.validateWebhookSignature(payload, signature)) {
        this.logger.warn(`🚨 Webhook ${gateway}: assinatura fornecida mas inválida (requireSignature=false — registrando aviso)`);
      }
    }

    // Processar webhook
    let webhookData: WebhookData;
    try {
      webhookData = await gatewayInstance.processWebhook(payload);
    } catch (err) {
      this.sentryService?.captureWebhookException(err as Error, {
        gateway: String(gateway),
        eventType: payload?.type || payload?.action || 'unknown',
      });
      throw err;
    }
    this.logger.log(`📥 Webhook ${gateway}: ${webhookData.event} - ${webhookData.status}`);

    if (webhookData.authorizedPayment) {
      await this.processAuthorizedPaymentRenewal(gateway, webhookData);
      return;
    }

    // Atualizar transação se existir
    if (webhookData.paymentId) {
      const transaction = await this.findTransactionForWebhook(gateway, webhookData);
      const statusResolution = webhookData.statusResolution;
      const statusMap: Record<string, TransactionStatus> = {
        approved: TransactionStatus.APPROVED,
        rejected: TransactionStatus.REJECTED,
        pending: TransactionStatus.PENDING,
        in_process: TransactionStatus.IN_PROCESS,
        refunded: TransactionStatus.REFUNDED,
        cancelled: TransactionStatus.CANCELLED,
      };
      const nextStatus =
        statusResolution?.kind === 'mapped'
          ? (statusResolution.status as TransactionStatus)
          : statusMap[webhookData.status];

      if (transaction && statusResolution?.kind && statusResolution.kind !== 'mapped') {
        const rawStatus = webhookData.rawStatus || webhookData.status;
        const message =
          statusResolution.kind === 'unsupported'
            ? `Webhook ${gateway} recebeu status oficial não suportado localmente: ${rawStatus}`
            : `Webhook ${gateway} recebeu status não reconhecido: ${rawStatus}`;

        this.logger.warn(`${message} | transaction=${transaction.id}`);
        this.sentryService?.captureMessage(message, 'warning', {
          gateway: String(gateway),
          transactionId: transaction.id,
          status: rawStatus,
        });
      }

      if (transaction && nextStatus) {
        const canTransition = this.canTransitionPaymentStatus(transaction.status, nextStatus);
        const hasPaymentIdConflict =
          typeof transaction.metadata?.mercadoPagoPaymentId === 'string' &&
          transaction.metadata.mercadoPagoPaymentId !== webhookData.paymentId;
        const hasConflictingCurrentPaymentId =
          transaction.externalPaymentId !== undefined &&
          transaction.externalPaymentId !== webhookData.paymentId &&
          transaction.status === nextStatus;
        const shouldSyncPaymentId = this.shouldSyncMercadoPagoPaymentId(
          transaction,
          nextStatus,
          webhookData.paymentId,
        );

        if (hasPaymentIdConflict || hasConflictingCurrentPaymentId) {
          this.logger.warn(
            `Webhook ${gateway} ignorado: conflito de paymentId para transaction=${transaction.id}`,
          );
          this.sentryService?.captureMessage('Mercado Pago paymentId conflitante no webhook', 'warning', {
            gateway: String(gateway),
            transactionId: transaction.id,
            status: webhookData.rawStatus || webhookData.status,
          });
          return;
        }

        if (!canTransition && !shouldSyncPaymentId) {
          this.logger.log(`Webhook ${gateway} ignorado: transição ${transaction.status} -> ${nextStatus}`);
        } else {
          const previousExternalPaymentId = transaction.externalPaymentId;
          transaction.status = nextStatus;
          transaction.externalPaymentId = webhookData.paymentId;
          transaction.metadata = {
            ...(transaction.metadata || {}),
            ...(previousExternalPaymentId && previousExternalPaymentId !== webhookData.paymentId
              ? { mercadoPagoPreferenceId: previousExternalPaymentId }
              : {}),
            mercadoPagoPaymentId: webhookData.paymentId,
          };
          transaction.gatewayResponse = {
            event: webhookData.event,
            status: webhookData.status,
            rawStatus: webhookData.rawStatus,
            paymentId: webhookData.paymentId,
          };
          await this.transactionRepository.save(transaction);

          // Se aprovado, atualizar plano do tenant
          if (canTransition && nextStatus === TransactionStatus.APPROVED && transaction.metadata?.targetPlan) {
            await this.activatePlan(
              transaction.tenantId,
              transaction.metadata.targetPlan as TenantPlano,
            );
          }
        }
      }
    }

    // Atualizar assinatura se existir
    if (webhookData.subscriptionId) {
      const subscription = await this.subscriptionRepository.findOne({
        where: { externalSubscriptionId: webhookData.subscriptionId },
      });

      if (subscription?.gateway === gateway) {
        if (webhookData.statusResolution?.kind && webhookData.statusResolution.kind !== 'mapped') {
          const rawStatus = webhookData.rawStatus || webhookData.status;
          const message =
            webhookData.statusResolution.kind === 'unsupported'
              ? `Webhook ${gateway} recebeu status oficial de assinatura não suportado localmente: ${rawStatus}`
              : `Webhook ${gateway} recebeu status de assinatura não reconhecido: ${rawStatus}`;

          this.logger.warn(`${message} | subscription=${subscription.id}`);
          this.sentryService?.captureMessage(message, 'warning', {
            gateway: String(gateway),
            transactionId: subscription.id,
            status: rawStatus,
          });
        }

        const statusMap: Record<string, SubscriptionStatus> = {
          active: SubscriptionStatus.ACTIVE,
          authorized: SubscriptionStatus.ACTIVE,
          pending: SubscriptionStatus.PENDING,
          cancelled: SubscriptionStatus.CANCELLED,
          paused: SubscriptionStatus.CANCELLED,
        };
        const nextStatus =
          webhookData.statusResolution?.kind === 'mapped'
            ? (webhookData.statusResolution.status as unknown as SubscriptionStatus)
            : statusMap[webhookData.status];

        if (nextStatus && this.canTransitionSubscriptionStatus(subscription.status, nextStatus)) {
          if (nextStatus === SubscriptionStatus.ACTIVE) {
            await this.activatePaidSubscription(subscription, webhookData);
          } else {
            subscription.status = nextStatus;
            await this.subscriptionRepository.save(subscription);
          }
        } else if (nextStatus) {
          this.logger.log(`Webhook ${gateway} ignorado: transição de assinatura ${subscription.status} -> ${nextStatus}`);
        }
      } else if (subscription) {
        this.logger.warn(`Webhook ${gateway} ignorado: assinatura de gateway divergente`);
      }
    }
  }

  private async processAuthorizedPaymentRenewal(
    gateway: PaymentGateway,
    webhookData: WebhookData,
  ): Promise<void> {
    // Only a fully summarized approved charge extends the paid period. Pending
    // and rejected attempts leave the subscription period and access unchanged.
    // Lifecycle status remains controlled by subscription_preapproval events.
    const authorizedPayment = webhookData.authorizedPayment;
    if (
      !authorizedPayment ||
      authorizedPayment.summarized !== 'done' ||
      authorizedPayment.paymentStatus !== 'approved' ||
      !authorizedPayment.id ||
      !authorizedPayment.paymentId ||
      !webhookData.subscriptionId
    ) {
      return;
    }

    const subscription = await this.subscriptionRepository.findOne({
      where: {
        externalSubscriptionId: webhookData.subscriptionId,
        gateway,
      },
    });
    if (!subscription) {
      this.logger.warn(`Webhook ${gateway}: authorized payment sem assinatura local correspondente`);
      return;
    }

    // Both Subscription.price snapshots and Mercado Pago transaction_amount are
    // major currency units; compare exact integer cents before applying renewal.
    const toCents = (value: unknown): number | null => {
      const amount = Number(value);
      const cents = amount * 100;
      if (
        !Number.isFinite(amount) ||
        amount <= 0 ||
        !Number.isFinite(cents) ||
        Math.abs(cents - Math.round(cents)) > 1e-6
      ) {
        return null;
      }
      return Math.round(cents);
    };
    const chargeAmountCents = toCents(authorizedPayment.amount);
    const expectedAmountCents = toCents(
      subscription.unitAmountSnapshot ?? subscription.price,
    );
    const chargeCurrency = authorizedPayment.currency?.trim().toUpperCase();
    const expectedCurrency = (subscription.currencySnapshot || BILLING_CURRENCY).trim().toUpperCase();
    if (
      chargeAmountCents === null ||
      expectedAmountCents === null ||
      chargeAmountCents !== expectedAmountCents ||
      !chargeCurrency ||
      chargeCurrency !== expectedCurrency
    ) {
      this.logger.warn(`Webhook ${gateway}: cobrança autorizada diverge do preço/moeda esperados`);
      return;
    }

    const existingRenewal = await this.transactionRepository.findOne({
      where: {
        gateway,
        externalTransactionId: authorizedPayment.id,
        type: TransactionType.RENEWAL,
      },
    });
    if (existingRenewal) return;

    let effectiveChargeDate: Date | null = null;
    const getApprovedChargeDate = async (): Promise<Date | null> => {
      // debit_date is the attempted charge date. Use date_approved to reject
      // delayed notifications for charges that predate the current period; it
      // anchors the next period only when the stored period has expired.
      const gatewayInstance = this.gateways.get(gateway);
      if (!gatewayInstance) {
        throw new BadRequestException('Gateway não encontrado');
      }

      const payment = await gatewayInstance.getPaymentStatus(authorizedPayment.paymentId);
      const providerPaymentId =
        typeof payment.rawResponse?.id === 'string' || typeof payment.rawResponse?.id === 'number'
          ? String(payment.rawResponse.id)
          : '';
      if (providerPaymentId !== authorizedPayment.paymentId) {
        throw new BadGatewayException('Resposta inválida do Mercado Pago ao confirmar pagamento da renovação');
      }
      if (payment.status !== 'approved') {
        return null;
      }

      const paymentApprovedAt = parseProviderDate(payment.rawResponse?.date_approved);
      if (!paymentApprovedAt) {
        throw new BadGatewayException('Data de aprovação ausente no pagamento da renovação');
      }
      return paymentApprovedAt;
    };
    effectiveChargeDate = await getApprovedChargeDate();
    if (!effectiveChargeDate) return;
    const currentPeriodStart = parseProviderDate(subscription.currentPeriodStart);
    if (currentPeriodStart && effectiveChargeDate < currentPeriodStart) {
      this.logger.warn(`Webhook ${gateway}: cobrança aprovada anterior ao período atual ignorada`);
      return;
    }

    const applyRenewal = async (
      subscriptionRepository: Repository<Subscription>,
      transactionRepository: Repository<PaymentTransaction>,
      transactionManager?: EntityManager,
    ): Promise<boolean> => {
      const findExistingRenewal = () => transactionRepository.findOne({
        where: {
          gateway,
          externalTransactionId: authorizedPayment.id,
          type: TransactionType.RENEWAL,
        },
      });
      if (await findExistingRenewal()) return false;

      const currentSubscription = transactionManager
        ? await subscriptionRepository.findOne({
            where: { id: subscription.id },
            lock: { mode: 'pessimistic_write' },
          })
        : subscription;
      if (!currentSubscription) return false;
      if (await findExistingRenewal()) return false;

      const currentEnd = parseProviderDate(currentSubscription.currentPeriodEnd);
      const lockedPeriodStart = parseProviderDate(currentSubscription.currentPeriodStart);
      if (lockedPeriodStart && effectiveChargeDate && effectiveChargeDate < lockedPeriodStart) {
        return false;
      }
      const anchor = currentEnd && currentEnd > new Date() ? currentEnd : effectiveChargeDate;
      if (!anchor) {
        throw new RenewalApprovalDateRequiredError();
      }

      const nextPeriod = calculateSubscriptionPeriod(anchor, currentSubscription.billingCycle);
      const renewal = transactionRepository.create({
        subscriptionId: currentSubscription.id,
        tenantId: currentSubscription.tenantId,
        gateway,
        type: TransactionType.RENEWAL,
        status: TransactionStatus.APPROVED,
        amount: authorizedPayment.amount,
        currency: authorizedPayment.currency,
        planIdSnapshot: currentSubscription.planIdSnapshot,
        planCodeSnapshot: currentSubscription.planCodeSnapshot,
        planNameSnapshot: currentSubscription.planNameSnapshot,
        billingCycleSnapshot: currentSubscription.billingCycleSnapshot || currentSubscription.billingCycle,
        unitAmountSnapshot: authorizedPayment.amount,
        currencySnapshot: authorizedPayment.currency,
        externalTransactionId: authorizedPayment.id,
        externalPaymentId: authorizedPayment.paymentId,
        gatewayResponse: {
          chargeStatus: authorizedPayment.status,
          summarized: authorizedPayment.summarized,
          paymentStatus: authorizedPayment.paymentStatus,
          paymentApprovedAt: effectiveChargeDate?.toISOString() || null,
        },
      });
      await transactionRepository.save(renewal);

      currentSubscription.currentPeriodStart = anchor;
      currentSubscription.currentPeriodEnd = nextPeriod.currentPeriodEnd;
      await subscriptionRepository.save(currentSubscription);
      return true;
    };

    const manager = (this.transactionRepository as any).manager;
    const dataSource = manager?.connection || manager?.dataSource;
    const runRenewal = async (): Promise<'done' | 'needs_approval_date'> => {
      try {
        if (dataSource?.options?.type === 'postgres') {
          await dataSource.transaction(async (transactionManager: EntityManager) =>
            applyRenewal(
              transactionManager.getRepository(Subscription),
              transactionManager.getRepository(PaymentTransaction),
              transactionManager,
            ),
          );
        } else {
          await applyRenewal(this.subscriptionRepository, this.transactionRepository);
        }
        return 'done';
      } catch (error) {
        if (error instanceof RenewalApprovalDateRequiredError) return 'needs_approval_date';
        const databaseError = (error as any)?.driverError || error;
        if (
          databaseError?.code === '23505' &&
          databaseError?.constraint === 'ux_payment_transactions_gateway_renewal_charge'
        ) {
          this.logger.log(`Webhook ${gateway}: cobrança de renovação duplicada ignorada`);
          return 'done';
        }
        throw error;
      }
    };

    if (await runRenewal() === 'needs_approval_date') {
      effectiveChargeDate = await getApprovedChargeDate();
      if (!effectiveChargeDate) return;
      await runRenewal();
    }
  }

  /**
   * The subscription activation boundary: the paid period, the tenant plan and
   * the prospective trial conversion are committed under the existing tenant
   * advisory lock.  This deliberately does not inspect or repair old tenants.
   */
  private async activatePaidSubscription(
    subscription: Subscription,
    webhookData: WebhookData,
  ): Promise<void> {
    const manager = (this.tenantRepository as any).manager;
    const dataSource = manager?.connection || manager?.dataSource;
    const activate = async (
      subscriptionRepository: Repository<Subscription>,
      tenantRepository: Repository<Tenant>,
      transactionManager?: EntityManager,
    ) => {
      const lockedSubscription =
        (await subscriptionRepository.findOne({ where: { id: subscription.id } })) || subscription;
      this.applyActivationPeriodIfMissing(lockedSubscription, webhookData, new Date());
      lockedSubscription.status = SubscriptionStatus.ACTIVE;

      const plan = await this.planRepository.findOne({
        where: { code: lockedSubscription.plano, isActive: true },
      });
      if (!plan || plan.code !== lockedSubscription.plano) {
        this.logger.warn({
          event: 'paid_trial_conversion_skipped',
          reason: 'INVALID_SUBSCRIPTION_PLAN',
          tenantId: lockedSubscription.tenantId,
          subscriptionId: lockedSubscription.id,
        });
        await subscriptionRepository.save(lockedSubscription);
        return;
      }

      const hasInvalidPaidPeriod =
        !lockedSubscription.currentPeriodStart ||
        !lockedSubscription.currentPeriodEnd ||
        lockedSubscription.currentPeriodEnd <= new Date();
      if (hasInvalidPaidPeriod) {
        this.logger.warn({
          event: 'paid_trial_conversion_skipped',
          reason: 'INVALID_SUBSCRIPTION_PERIOD',
          tenantId: lockedSubscription.tenantId,
          subscriptionId: lockedSubscription.id,
        });
      }

      const tenant = await tenantRepository.findOne({ where: { id: lockedSubscription.tenantId } });
      if (!tenant) {
        await subscriptionRepository.save(lockedSubscription);
        return;
      }

      // Payment and subscription webhooks may arrive independently.  Re-check
      // the durable final payment state here, after the subscription period is
      // complete, before changing a TRIAL tenant's lifecycle semantics.
      const approvedPayment = await this.transactionRepository.findOne({
        where: {
          tenantId: lockedSubscription.tenantId,
          status: TransactionStatus.APPROVED,
        },
      });

      await subscriptionRepository.save(lockedSubscription);
      const previousPlanCode = tenant.plano;
      tenant.plano = lockedSubscription.plano;

      if (tenant.lifecycleType === LifecycleType.DEMO_INTERNAL) {
        this.logger.log({
          event: 'paid_trial_conversion_skipped',
          reason: 'LIFECYCLE_OVERRIDE',
          tenantId: tenant.id,
          subscriptionId: lockedSubscription.id,
        });
      } else if (tenant.status === TenantStatus.TRIAL && approvedPayment && !hasInvalidPaidPeriod) {
        const transition = applyTenantStatusTransition(tenant, TenantStatus.ATIVO);
        await this.recordPaidSubscriptionActivation(transactionManager, {
          operationId: `paid-subscription-activated:${tenant.id}:${lockedSubscription.id}`,
          tenantId: tenant.id,
          subscriptionId: lockedSubscription.id,
          paymentTransactionId: approvedPayment.id,
          previousStatus: transition.previousStatus,
          previousTrialEndsAt: transition.previousTrialEndsAt,
          previousPlanCode,
          newPlanCode: lockedSubscription.plano,
          currentPeriodStart: lockedSubscription.currentPeriodStart,
          currentPeriodEnd: lockedSubscription.currentPeriodEnd,
        });
        this.logger.log({
          event: 'paid_trial_conversion_applied',
          tenantId: tenant.id,
          subscriptionId: lockedSubscription.id,
          previousStatus: transition.previousStatus,
          newStatus: tenant.status,
        });
      } else {
        this.logger.log({
          event: 'paid_trial_conversion_not_required',
          reason: !approvedPayment
            ? 'PAYMENT_NOT_APPROVED'
            : hasInvalidPaidPeriod
              ? 'INVALID_SUBSCRIPTION_PERIOD'
              : 'TENANT_NOT_IN_TRIAL',
          tenantId: tenant.id,
          subscriptionId: lockedSubscription.id,
        });
      }

      await tenantRepository.save(tenant);
      return tenant.id;
    };

    if (dataSource?.options?.type === 'postgres') {
      let updatedTenantId: string | undefined;
      await dataSource.transaction(async (transactionManager) => {
        await transactionManager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `payment:activate-plan:${subscription.tenantId}`,
        ]);
        updatedTenantId = await activate(
          transactionManager.getRepository(Subscription),
          transactionManager.getRepository(Tenant),
          transactionManager,
        );
      });
      if (updatedTenantId) FeatureGuard.invalidateCache(updatedTenantId);
      return;
    }

    const updatedTenantId = await activate(this.subscriptionRepository, this.tenantRepository);
    if (updatedTenantId) FeatureGuard.invalidateCache(updatedTenantId);
  }

  private async recordPaidSubscriptionActivation(
    manager: EntityManager | undefined,
    data: {
      operationId: string;
      tenantId: string;
      subscriptionId: string;
      paymentTransactionId: string;
      previousStatus: TenantStatus;
      previousTrialEndsAt: Date | null;
      previousPlanCode: TenantPlano;
      newPlanCode: TenantPlano;
      currentPeriodStart: Date;
      currentPeriodEnd: Date;
    },
  ): Promise<void> {
    const repository = manager?.getRepository(TenantTimelineEvent) || this.timelineRepository;
    if (!repository) {
      throw new InternalServerErrorException('Repositório de timeline indisponível para ativação paga');
    }
    const existing = manager
      ? await manager.findOne(TenantTimelineEvent, {
          where: {
            tenantId: data.tenantId,
            type: 'paid_subscription_activated',
            sourceId: data.subscriptionId,
          },
        })
      : await repository.findOne({
      where: {
        tenantId: data.tenantId,
        type: 'paid_subscription_activated',
        sourceId: data.subscriptionId,
      },
      });
    if (existing) return;

    const occurredAt = new Date();
    const eventData: Partial<TenantTimelineEvent> = {
      tenantId: data.tenantId,
      type: 'paid_subscription_activated',
      severity: 'success',
      title: 'Assinatura paga ativada durante trial',
      actorType: 'system',
      source: 'PAYMENT_WEBHOOK',
      sourceId: data.subscriptionId,
      metadata: {
        operationId: data.operationId,
        tenantId: data.tenantId,
        subscriptionId: data.subscriptionId,
        paymentTransactionId: data.paymentTransactionId,
        source: 'PAYMENT_WEBHOOK',
        previousStatus: data.previousStatus,
        newStatus: TenantStatus.ATIVO,
        previousTrialEndsAt: data.previousTrialEndsAt?.toISOString() ?? null,
        newTrialEndsAt: null,
        previousPlanCode: data.previousPlanCode,
        newPlanCode: data.newPlanCode,
        currentPeriodStart: data.currentPeriodStart.toISOString(),
        currentPeriodEnd: data.currentPeriodEnd.toISOString(),
        occurredAt: occurredAt.toISOString(),
      },
    };
    if (manager) {
      await manager.save(TenantTimelineEvent, eventData);
      return;
    }
    await repository.save(repository.create(eventData));
  }

  /**
   * Ativa plano do tenant após pagamento aprovado
   */
  private async activatePlan(tenantId: string, plano: TenantPlano): Promise<void> {
    const manager = (this.tenantRepository as any).manager;
    const dataSource = manager?.connection || manager?.dataSource;

    if (dataSource?.options?.type === 'postgres') {
      await dataSource.transaction(async (transactionManager) => {
        await transactionManager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `payment:activate-plan:${tenantId}`,
        ]);
        const tenantRepository = transactionManager.getRepository(Tenant);
        const tenant = await tenantRepository.findOne({ where: { id: tenantId } });
        if (tenant) {
          tenant.plano = plano;
          await tenantRepository.save(tenant);
          FeatureGuard.invalidateCache(tenantId);
          this.logger.log(`✅ Plano ${plano} ativado para tenant ${tenant.nome}`);
        }
      });
      return;
    }

    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (tenant) {
      tenant.plano = plano;
      await this.tenantRepository.save(tenant);
      FeatureGuard.invalidateCache(tenantId);
      this.logger.log(`✅ Plano ${plano} ativado para tenant ${tenant.nome}`);
    }
  }

  /**
   * Retorna assinatura ativa do tenant
   */
  async getActiveSubscription(tenantId: string): Promise<Subscription | null> {
    return this.subscriptionRepository.findOne({
      where: { tenantId, status: SubscriptionStatus.ACTIVE },
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Retorna histórico de transações do tenant
   */
  async getTransactionHistory(tenantId: string): Promise<PaymentTransaction[]> {
    return this.transactionRepository.find({
      where: { tenantId },
      order: { createdAt: 'DESC' },
      take: 50,
    });
  }

  /**
   * Cancela assinatura
   */
  async cancelSubscription(
    tenantId: string,
    reason?: string,
  ): Promise<'confirmed' | 'pending' | 'stale'> {
    const subscription = await this.getActiveSubscription(tenantId);
    if (!subscription) {
      throw new NotFoundException('Nenhuma assinatura ativa encontrada');
    }

    let confirmationSource: 'provider' | 'local' = 'local';
    if (subscription.externalSubscriptionId) {
      if (!subscription.gateway) {
        return this.persistPendingSubscriptionCancellation(subscription, reason);
      }
      const gatewayInstance = this.gateways.get(subscription.gateway);
      if (gatewayInstance) {
        const config = await this.configRepository.findOne({
          where: { gateway: subscription.gateway },
        });
        if (config) {
          gatewayInstance.initialize({
            publicKey: config.publicKey,
            accessToken: config.accessToken,
            secretKey: config.secretKey,
            webhookSecret: config.webhookSecret,
            sandbox: config.sandbox,
          });
          let result: { success: boolean; error?: string } | null = null;
          try {
            result = await gatewayInstance.cancelSubscription(subscription.externalSubscriptionId);
          } catch {
            result = null;
          }
          if (!result?.success) {
            return this.persistPendingSubscriptionCancellation(subscription, reason);
          }
          confirmationSource = 'provider';
        } else {
          return this.persistPendingSubscriptionCancellation(subscription, reason);
        }
      } else {
        return this.persistPendingSubscriptionCancellation(subscription, reason);
      }
    }

    const result = await this.mutateCurrentSubscriptionCancellation(subscription, (current) => {
      const now = new Date();
      const previous = current.metadata?.cancellation || {};
      current.status = SubscriptionStatus.CANCELLED;
      current.cancelledAt = now;
      current.cancellationReason = reason;
      current.metadata = {
        ...(current.metadata || {}),
        cancellation: {
          ...previous,
          status: 'confirmed',
          confirmationSource,
          requestedAt: previous.requestedAt || now.toISOString(),
          confirmedAt: now.toISOString(),
          attemptCount: Number(previous.attemptCount) || (confirmationSource === 'provider' ? 1 : 0),
          nextAttemptAt: null,
          leaseUntil: null,
          lastError: null,
        },
      };
    });
    if (result === 'updated') {
      this.logger.log(`✅ Assinatura cancelada localmente para tenant ${tenantId} (${confirmationSource})`);
    }
    return result === 'stale' ? 'stale' : 'confirmed';
  }

  private async persistPendingSubscriptionCancellation(
    subscription: Subscription,
    reason?: string,
  ): Promise<'confirmed' | 'pending' | 'stale'> {
    const result = await this.mutateCurrentSubscriptionCancellation(subscription, (current) => {
      const now = new Date();
      const previous = current.metadata?.cancellation || {};
      const attemptCount = Number(previous.attemptCount) || 0;
      current.cancellationReason = reason;
      current.metadata = {
        ...(current.metadata || {}),
        cancellation: {
          ...previous,
          status: 'pending',
          confirmationSource: null,
          requestedAt: previous.requestedAt || now.toISOString(),
          confirmedAt: null,
          attemptCount: attemptCount + 1,
          nextAttemptAt: new Date(now.getTime() + 5 * 60_000).toISOString(),
          leaseUntil: null,
          lastError: 'provider_not_confirmed',
        },
      };
    });
    if (result === 'updated') {
      this.logger.warn(`Cancelamento externo pendente para tenant ${subscription.tenantId}`);
    }
    if (result === 'confirmed') {
      return 'confirmed';
    }
    return result === 'stale' ? 'stale' : 'pending';
  }

  private async mutateCurrentSubscriptionCancellation(
    subscription: Subscription,
    mutate: (current: Subscription) => void,
  ): Promise<'updated' | 'confirmed' | 'stale'> {
    // The provider call has already completed outside this transaction. Re-read
    // the same tenant and subscription under the renewal row lock before saving,
    // so a concurrent approved charge or confirmed cancellation is not overwritten.
    const persist = async (
      repository: Repository<Subscription>,
      transactional: boolean,
    ): Promise<'updated' | 'confirmed' | 'stale'> => {
      const where = { id: subscription.id, tenantId: subscription.tenantId };
      const current = await repository.findOne(transactional
        ? { where, lock: { mode: 'pessimistic_write' } }
        : { where });
      if (
        !current ||
        current.tenantId !== subscription.tenantId ||
        current.externalSubscriptionId !== subscription.externalSubscriptionId ||
        current.gateway !== subscription.gateway
      ) {
        return 'stale';
      }
      if (
        current.status === SubscriptionStatus.CANCELLED &&
        current.metadata?.cancellation?.status === 'confirmed'
      ) {
        return 'confirmed';
      }
      if (current.status !== SubscriptionStatus.ACTIVE) {
        return 'stale';
      }
      mutate(current);
      await repository.save(current);
      return 'updated';
    };

    const dataSource = this.subscriptionRepository.manager?.connection;
    if (dataSource?.options?.type === 'postgres') {
      return dataSource.transaction(async (manager: EntityManager) => {
        await manager.query("SELECT set_config('app.current_tenant_id', $1, true)", [subscription.tenantId]);
        return persist(manager.getRepository(Subscription), true);
      });
    }
    return persist(this.subscriptionRepository, false);
  }
}
