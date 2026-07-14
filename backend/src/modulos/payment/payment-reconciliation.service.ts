import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Subscription, SubscriptionStatus, BillingCycle } from './entities/subscription.entity';
import { PaymentTransaction, TransactionStatus } from './entities/payment-transaction.entity';
import { Tenant, TenantStatus } from '../../common/tenant/entities/tenant.entity';
import { Plan } from '../plan/entities/plan.entity';

/**
 * Métrica confiável com metadados de qualidade.
 * status:
 *   'real'          — calculado diretamente de dados reais e completos
 *   'partial'       — calculado, mas com ressalvas (ex.: updatedAt como proxy)
 *   'not_available' — sem dados suficientes para calcular
 */
export interface ReliableMetric<T> {
  value: T;
  status: 'real' | 'partial' | 'not_available';
  reason?: string;
}

/**
 * Resumo financeiro global da plataforma
 */
export interface PaymentSummary {
  mrr: ReliableMetric<number>;
  arr: ReliableMetric<number>;
  faturamentoHoje: ReliableMetric<number>;
  faturamento30dias: ReliableMetric<number>;
  tenantsAdimplentes: ReliableMetric<number>;
  tenantsInadimplentes: ReliableMetric<number>;
  tenantsEmTrial: number;
  tenantsSemAssinatura: number;
  totalTransacoesAprovadas: number;
  gatewaysAtivos: string[];
  calculadoEm: string;
}

/**
 * Status de pagamento de um tenant individual
 */
export type TenantPaymentStatusCode =
  | 'active'           // assinatura ACTIVE e dentro do período
  | 'trial'            // tenant em TRIAL (sem assinatura paga)
  | 'overdue'          // currentPeriodEnd passou e ainda não renovado
  | 'pending_payment'  // assinatura existe mas status=PENDING
  | 'cancelled'        // assinatura cancelada
  | 'no_subscription'; // nenhuma assinatura encontrada

export interface TenantPaymentStatus {
  tenantId: string;
  tenantNome: string;
  tenantSlug: string;
  tenantStatus: TenantStatus;
  paymentStatus: TenantPaymentStatusCode;
  plano: string;
  subscriptionPrice: number | null;
  billingCycle: BillingCycle | null;
  currentPeriodEnd: Date | null;
  nextBillingDate: Date | null;
  lastApprovedAmount: number | null;
  lastApprovedAt: Date | null;
  gateway: string | null;
  mrrContribution: number;
  confiabilidade: 'real' | 'partial' | 'not_available';
}

export interface ListTenantPaymentStatusesOptions {
  page?: number;
  limit?: number;
  paymentStatus?: TenantPaymentStatusCode;
  tenantStatus?: TenantStatus;
}

export interface ListTenantPaymentStatusesResult {
  items: TenantPaymentStatus[];
  total: number;
  page: number;
  limit: number;
}

/**
 * PaymentReconciliationService
 *
 * Calcula MRR, ARR, faturamento e status de pagamento por tenant
 * usando dados reais das tabelas subscriptions, payment_transactions, plans e tenants.
 *
 * Regras de MRR:
 * - Apenas subscriptions com status=ACTIVE são contabilizadas
 * - billingCycle=MONTHLY → contribui subscription.price por mês
 * - billingCycle=YEARLY  → contribui subscription.price / 12 por mês
 * - ARR = MRR × 12
 *
 * Regras de faturamento:
 * - Baseado em payment_transactions WHERE status=APPROVED
 * - "Hoje" usa updatedAt como proxy (data de aprovação não tem campo dedicado)
 * - Confiabilidade = 'partial' com reason explicando o proxy
 *
 * Regras de status por tenant:
 * - Busca a subscription mais recente do tenant
 * - 'active'          → status=ACTIVE e (currentPeriodEnd nulo ou futuro)
 * - 'overdue'         → status=ACTIVE mas currentPeriodEnd < now
 * - 'trial'           → tenant.status=TRIAL sem subscription ativa
 * - 'pending_payment' → subscription com status=PENDING
 * - 'cancelled'       → subscription com status=CANCELLED ou EXPIRED
 * - 'no_subscription' → sem nenhuma subscription
 */
@Injectable()
export class PaymentReconciliationService {
  private readonly logger = new Logger(PaymentReconciliationService.name);

  constructor(
    @InjectRepository(Subscription)
    private readonly subscriptionRepository: Repository<Subscription>,
    @InjectRepository(PaymentTransaction)
    private readonly transactionRepository: Repository<PaymentTransaction>,
    @InjectRepository(Tenant)
    private readonly tenantRepository: Repository<Tenant>,
    @InjectRepository(Plan)
    private readonly planRepository: Repository<Plan>,
  ) {}

  /**
   * Calcula o resumo financeiro global da plataforma.
   */
  async getPaymentSummary(): Promise<PaymentSummary> {
    this.logger.log('💰 Calculando PaymentSummary');

    const [mrrResult, faturamentoResult, faturamento30Result, tenantStatuses, gateways] =
      await Promise.all([
        this.calculateMrr(),
        this.calculateFaturamentoHoje(),
        this.calculateFaturamento30dias(),
        this.calculateTenantPaymentCounts(),
        this.getActiveGateways(),
      ]);

    const totalApproved = await this.transactionRepository.count({
      where: { status: TransactionStatus.APPROVED },
    });

    const arrValue = mrrResult.value * 12;

    return {
      mrr: mrrResult,
      arr: {
        value: arrValue,
        status: mrrResult.status,
        reason: mrrResult.reason ? `ARR = MRR×12. ${mrrResult.reason}` : undefined,
      },
      faturamentoHoje: faturamentoResult,
      faturamento30dias: faturamento30Result,
      tenantsAdimplentes: tenantStatuses.adimplentes,
      tenantsInadimplentes: tenantStatuses.inadimplentes,
      tenantsEmTrial: tenantStatuses.trial,
      tenantsSemAssinatura: tenantStatuses.semAssinatura,
      totalTransacoesAprovadas: totalApproved,
      gatewaysAtivos: gateways,
      calculadoEm: new Date().toISOString(),
    };
  }

  /**
   * Calcula MRR real com base em subscriptions ativas.
   */
  private async calculateMrr(): Promise<ReliableMetric<number>> {
    const activeSubscriptions = await this.subscriptionRepository.find({
      where: { status: SubscriptionStatus.ACTIVE },
    });

    if (activeSubscriptions.length === 0) {
      return {
        value: 0,
        status: 'not_available',
        reason: 'Nenhuma assinatura ativa encontrada. MRR = R$0 por ausência de dados.',
      };
    }

    let mrr = 0;
    for (const sub of activeSubscriptions) {
      const price = Number(sub.price) || 0;
      if (sub.billingCycle === BillingCycle.YEARLY) {
        mrr += price / 12;
      } else {
        mrr += price;
      }
    }

    return {
      value: Math.round(mrr * 100) / 100,
      status: 'real',
      reason: `Calculado sobre ${activeSubscriptions.length} assinatura(s) ativa(s).`,
    };
  }

  /**
   * Calcula faturamento de hoje usando updatedAt como proxy.
   */
  private async calculateFaturamentoHoje(): Promise<ReliableMetric<number>> {
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);

    const rows = await this.transactionRepository
      .createQueryBuilder('t')
      .select('SUM(t.amount)', 'total')
      .addSelect('COUNT(*)', 'count')
      .where('t.status = :status', { status: TransactionStatus.APPROVED })
      .andWhere('t.updatedAt >= :hoje', { hoje })
      .getRawOne();

    const total = parseFloat(rows?.total ?? '0') || 0;
    const count = parseInt(rows?.count ?? '0', 10) || 0;

    if (count === 0) {
      return {
        value: 0,
        status: 'partial',
        reason: 'Nenhuma transação aprovada hoje. Campo paidAt não existe; usa updatedAt como proxy.',
      };
    }

    return {
      value: Math.round(total * 100) / 100,
      status: 'partial',
      reason: `${count} transação(ões) aprovada(s) hoje. Campo paidAt não existe; usa updatedAt como proxy de data de aprovação.`,
    };
  }

  /**
   * Calcula faturamento dos últimos 30 dias.
   */
  private async calculateFaturamento30dias(): Promise<ReliableMetric<number>> {
    const trintaDiasAtras = new Date();
    trintaDiasAtras.setDate(trintaDiasAtras.getDate() - 30);

    const rows = await this.transactionRepository
      .createQueryBuilder('t')
      .select('SUM(t.amount)', 'total')
      .addSelect('COUNT(*)', 'count')
      .where('t.status = :status', { status: TransactionStatus.APPROVED })
      .andWhere('t.updatedAt >= :desde', { desde: trintaDiasAtras })
      .getRawOne();

    const total = parseFloat(rows?.total ?? '0') || 0;
    const count = parseInt(rows?.count ?? '0', 10) || 0;

    if (count === 0) {
      return {
        value: 0,
        status: 'partial',
        reason: 'Nenhuma transação aprovada nos últimos 30 dias.',
      };
    }

    return {
      value: Math.round(total * 100) / 100,
      status: 'partial',
      reason: `${count} transação(ões) aprovada(s) nos últimos 30 dias. Usa updatedAt como proxy.`,
    };
  }

  /**
   * Calcula contagens de tenants por status de pagamento.
   */
  private async calculateTenantPaymentCounts() {
    const tenants = await this.tenantRepository.find({ select: ['id', 'status'] });

    let adimplentes = 0;
    let inadimplentes = 0;
    let trial = 0;
    let semAssinatura = 0;

    for (const tenant of tenants) {
      const status = await this.getTenantPaymentStatusCode(tenant.id, tenant.status);
      if (status === 'active') adimplentes++;
      else if (status === 'trial') trial++;
      else if (status === 'no_subscription') semAssinatura++;
      else inadimplentes++; // overdue, pending_payment, cancelled
    }

    return {
      adimplentes: { value: adimplentes, status: 'real' as const },
      inadimplentes: { value: inadimplentes, status: 'real' as const },
      trial,
      semAssinatura,
    };
  }

  /**
   * Retorna gateways habilitados.
   */
  private async getActiveGateways(): Promise<string[]> {
    const configs = await this.transactionRepository
      .createQueryBuilder('t')
      .select('DISTINCT t.gateway', 'gateway')
      .where('t.status = :status', { status: TransactionStatus.APPROVED })
      .getRawMany();

    return configs.map((c) => c.gateway).filter(Boolean);
  }

  /**
   * Determina o status de pagamento a partir de um objeto Subscription já carregado
   * e do status do tenant, evitando buscas adicionais no banco.
   */
  private resolvePaymentStatusCode(
    subscription: Subscription | null,
    tenantStatus: TenantStatus,
  ): TenantPaymentStatusCode {
    if (!subscription) {
      return tenantStatus === TenantStatus.TRIAL ? 'trial' : 'no_subscription';
    }

    const now = new Date();

    switch (subscription.status) {
      case SubscriptionStatus.ACTIVE:
        if (subscription.currentPeriodEnd && subscription.currentPeriodEnd < now) {
          return 'overdue';
        }
        return 'active';
      case SubscriptionStatus.PENDING:
        return 'pending_payment';
      case SubscriptionStatus.CANCELLED:
      case SubscriptionStatus.EXPIRED:
        return 'cancelled';
      case SubscriptionStatus.TRIAL:
        return 'trial';
      default:
        return tenantStatus === TenantStatus.TRIAL ? 'trial' : 'no_subscription';
    }
  }

  /**
   * @deprecated Use resolvePaymentStatusCode com subscription já carregada.
   * Mantido apenas para compatibilidade de chamadas externas diretas.
   */
  private async getTenantPaymentStatusCode(
    tenantId: string,
    tenantStatus: TenantStatus,
  ): Promise<TenantPaymentStatusCode> {
    const subscription = await this.subscriptionRepository.findOne({
      where: { tenantId },
      order: { createdAt: 'DESC' },
    });
    return this.resolvePaymentStatusCode(subscription, tenantStatus);
  }

  /**
   * Retorna o status de pagamento detalhado de um tenant (por ID).
   */
  async getTenantPaymentStatus(tenantId: string): Promise<TenantPaymentStatus> {
    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
      select: ['id', 'nome', 'slug', 'status', 'plano'],
    });

    if (!tenant) {
      throw new Error(`Tenant ${tenantId} não encontrado`);
    }

    return this.buildTenantPaymentStatus(tenant);
  }

  /**
   * Constrói o status de pagamento para um objeto Tenant já carregado.
   * Usado internamente para evitar busca duplicada em listagens.
   */
  private async buildTenantPaymentStatus(
    tenant: Pick<Tenant, 'id' | 'nome' | 'slug' | 'status' | 'plano'>,
  ): Promise<TenantPaymentStatus> {
    const tenantId = tenant.id;

    const subscription = await this.subscriptionRepository.findOne({
      where: { tenantId },
      order: { createdAt: 'DESC' },
    });

    const lastTransaction = await this.transactionRepository.findOne({
      where: { tenantId, status: TransactionStatus.APPROVED },
      order: { updatedAt: 'DESC' },
    });

    const paymentStatus = this.resolvePaymentStatusCode(subscription, tenant.status);

    let mrrContribution = 0;
    let confiabilidade: 'real' | 'partial' | 'not_available' = 'not_available';

    if (subscription && subscription.status === SubscriptionStatus.ACTIVE) {
      const price = Number(subscription.price) || 0;
      mrrContribution =
        subscription.billingCycle === BillingCycle.YEARLY
          ? Math.round((price / 12) * 100) / 100
          : price;
      confiabilidade = 'real';
    } else if (subscription) {
      confiabilidade = 'partial';
    }

    return {
      tenantId: tenant.id,
      tenantNome: tenant.nome,
      tenantSlug: tenant.slug,
      tenantStatus: tenant.status,
      paymentStatus,
      plano: tenant.plano,
      subscriptionPrice: subscription ? Number(subscription.price) : null,
      billingCycle: subscription ? subscription.billingCycle : null,
      currentPeriodEnd: subscription?.currentPeriodEnd ?? null,
      nextBillingDate: subscription?.currentPeriodEnd ?? null,
      lastApprovedAmount: lastTransaction ? Number(lastTransaction.amount) : null,
      lastApprovedAt: lastTransaction?.updatedAt ?? null,
      gateway: subscription?.gateway ?? null,
      mrrContribution,
      confiabilidade,
    };
  }

  /**
   * Lista status de pagamento de todos os tenants com filtros e paginação.
   */
  async listTenantPaymentStatuses(
    options: ListTenantPaymentStatusesOptions = {},
  ): Promise<ListTenantPaymentStatusesResult> {
    const { page = 1, limit = 20, paymentStatus, tenantStatus } = options;

    const whereClause: any = {};
    if (tenantStatus) whereClause.status = tenantStatus;

    const tenants = await this.tenantRepository.find({
      where: whereClause,
      select: ['id', 'nome', 'slug', 'status', 'plano'],
      order: { createdAt: 'DESC' },
    });

    const statuses: TenantPaymentStatus[] = [];
    for (const tenant of tenants) {
      const status = await this.buildTenantPaymentStatus(tenant);
      statuses.push(status);
    }

    const filtered = paymentStatus
      ? statuses.filter((s) => s.paymentStatus === paymentStatus)
      : statuses;

    const total = filtered.length;
    const startIdx = (page - 1) * limit;
    const items = filtered.slice(startIdx, startIdx + limit);

    return { items, total, page, limit };
  }
}
