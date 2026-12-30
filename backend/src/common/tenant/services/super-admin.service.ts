import { Injectable, Logger, ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import * as fs from 'fs';
import * as path from 'path';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { Tenant, TenantStatus, LifecycleType } from '../entities/tenant.entity';
import { Funcionario } from '../../../modulos/funcionario/entities/funcionario.entity';
import { Pedido } from '../../../modulos/pedido/entities/pedido.entity';
import { Comanda } from '../../../modulos/comanda/entities/comanda.entity';
import { Plan } from '../../../modulos/plan/entities/plan.entity';
import { Mesa } from '../../../modulos/mesa/entities/mesa.entity';
import { Produto } from '../../../modulos/produto/entities/produto.entity';
import { Empresa } from '../../../modulos/empresa/entities/empresa.entity';
import { CloudflareDnsService } from './cloudflare-dns.service';
import { AuditService } from '../../../modulos/audit/audit.service';
import { AuditAction } from '../../../modulos/audit/entities/audit-log.entity';
import { TenantTimelineService } from '../../../modulos/tenant-timeline/tenant-timeline.service';
import { Subscription, SubscriptionStatus, BillingCycle } from '../../../modulos/payment/entities/subscription.entity';
import { FeatureGuard } from '../guards/feature.guard';
import { EmailService } from '../../email/email.service';
import { isHardDeleteKillSwitchActive } from './tenant-deletion.service';
import { applyTenantStatusTransition } from './tenant-status-transition.util';

/**
 * Métricas globais da plataforma
 */
export interface PlatformMetrics {
  totalTenants: number;
  tenantsByStatus: Record<TenantStatus, number>;
  tenantsByPlano: Record<string, number>;
  pedidosHoje: number;
  pedidos24h: number;
  comandasAbertas: number;
  faturamentoHoje: number | null; // null = not_available (sem gateway configurado globalmente)
  mrr: number; // Monthly Recurring Revenue — calculado via subscriptions ACTIVE
  novosTrials7dias: number;
  tenantsAtrasados: number | null; // null = not_available (requer reconciliação de pagamentos)
}

/**
 * Resumo de um tenant para listagem
 */
export interface TenantSummary {
  id: string;
  nome: string;
  slug: string;
  status: TenantStatus;
  plano: string;
  lifecycleType: LifecycleType;
  createdAt: Date;
  trialEndsAt?: Date | null;
  trialExpiresAt?: Date;
  suspendedAt?: Date | null;
  scheduledDeletionAt?: Date | null;
  pedidosHoje: number;
  pedidos24h: number;
  comandasAbertas: number;
  totalFuncionarios: number;
  funcionariosAtivos: number;
  mesasTotal: number;
  pagamentoEmDia: boolean;
  gatewaysAtivos: string[];
}

export type TenantAlertCode =
  | 'NO_ADMIN_FOUND'
  | 'NO_EMPRESA_FOUND'
  | 'NO_PRODUCTS'
  | 'NO_TABLES'
  | 'NO_RECENT_ORDERS'
  | 'TRIAL_EXPIRING'
  | 'PAYMENT_UNKNOWN'
  | 'BACKUP_OLD'
  | 'DNS_UNKNOWN';

export type AlertSeverity = 'critical' | 'warning' | 'info';

export interface TenantAlert {
  code: TenantAlertCode;
  severity: AlertSeverity;
  title: string;
  description: string;
  suggestedAction: string;
}

export interface TenantHealth {
  tenantId: string;
  tenantNome: string;
  empresaEncontrada: boolean;
  adminEncontrado: boolean;
  totalFuncionarios: number;
  totalProdutos: number;
  totalMesas: number;
  comandasAbertas: number;
  pedidosHoje: number;
  ultimoPedido: string | null;
  statusPlano: string;
  statusOnboarding: string;
  alerts: TenantAlert[];
  healthScore: number;
}

export interface BackupStatus {
  status: 'ok' | 'warning' | 'critical' | 'unavailable';
  message: string;
  latestBackup?: string;
  ageHours?: number;
  totalBackups?: number;
  maxAgeHours: number;
  backupDir: string;
}

export interface TrialMetrics {
  trialsAtivos: number;
  trialsVencidos: number;
  suspensosPorTrial: number;
  demosInternos: number;
}

export interface DashboardSummary {
  tenants: {
    total: number;
    ativos: number;
    suspensos: number;
    trial: number;
    trialExpirando7d: number;
    comAlertas: number;
  };
  operacao: {
    pedidos24h: number;
    comandasAbertas: number;
    mrr: number;
  };
  backup: BackupStatus;
  infraStatus: {
    database: 'ok' | 'unavailable';
    tenantSecurityMode: string;
  };
}

/**
 * SuperAdminService - Serviço para gestão da plataforma
 * 
 * Este serviço ignora o filtro de tenant e acessa dados de TODOS os bares.
 * Deve ser usado APENAS por usuários com cargo SUPER_ADMIN.
 */
@Injectable()
export class SuperAdminService {
  private readonly logger = new Logger(SuperAdminService.name);

  constructor(
    private readonly timeline: TenantTimelineService,
    @InjectRepository(Tenant)
    private readonly tenantRepository: Repository<Tenant>,
    @InjectRepository(Funcionario)
    private readonly funcionarioRepository: Repository<Funcionario>,
    @InjectRepository(Pedido)
    private readonly pedidoRepository: Repository<Pedido>,
    @InjectRepository(Comanda)
    private readonly comandaRepository: Repository<Comanda>,
    @InjectRepository(Plan)
    private readonly planRepository: Repository<Plan>,
    @InjectRepository(Mesa)
    private readonly mesaRepository: Repository<Mesa>,
    @InjectRepository(Empresa)
    private readonly empresaRepository: Repository<Empresa>,
    @InjectRepository(Produto)
    private readonly produtoRepository: Repository<Produto>,
    @InjectRepository(Subscription)
    private readonly subscriptionRepository: Repository<Subscription>,
    private readonly dataSource: DataSource,
    private readonly cloudflareDnsService: CloudflareDnsService,
    private readonly auditService: AuditService,
    private readonly emailService: EmailService,
  ) {}

  private async getTenantAdminContact(tenant: Tenant): Promise<{ email: string; nome?: string } | null> {
    let admin = await this.funcionarioRepository.findOne({
      where: {
        tenantId: tenant.id,
        cargo: 'ADMIN' as any,
      },
      select: ['id', 'nome', 'email', 'cargo'] as any,
    });

    if (!admin) {
      admin = await this.funcionarioRepository.findOne({
        where: {
          empresaId: tenant.id,
          cargo: 'ADMIN' as any,
        },
        select: ['id', 'nome', 'email', 'cargo'] as any,
      });
    }

    if (!admin) {
      admin = await this.funcionarioRepository
        .createQueryBuilder('f')
        .innerJoin('f.empresa', 'e')
        .where('e.slug = :slug', { slug: tenant.slug })
        .andWhere('f.cargo = :cargo', { cargo: 'ADMIN' })
        .select(['f.id', 'f.nome', 'f.email', 'f.cargo'])
        .getOne();
    }

    if (!admin?.email) {
      return null;
    }

    return { email: admin.email, nome: admin.nome };
  }

  private async notifyTenantLifecycleEmail(
    tenant: Tenant,
    kind: 'suspended' | 'deactivated' | 'scheduled_deletion',
    params: {
      reason: string;
      actor?: { id: string; email: string; ip?: string; userAgent?: string };
      scheduledDeletionAt?: Date;
    },
  ): Promise<void> {
    const admin = await this.getTenantAdminContact(tenant);
    if (!admin) {
      this.logger.warn(`⚠️ E-mail de lifecycle ignorado para ${tenant.slug}: admin do tenant não encontrado`);
      this.timeline.recordEvent({
        tenantId: tenant.id,
        type: 'tenant_updated',
        severity: 'warning',
        title: 'E-mail de lifecycle não enviado',
        description: 'Admin do tenant não encontrado.',
        actorType: 'super_admin',
        actorId: params.actor?.id,
        actorEmail: params.actor?.email,
        metadata: { kind },
      });
      return;
    }

    try {
      const common = {
        to: admin.email,
        nomeEstabelecimento: tenant.nome,
        slug: tenant.slug,
        nomeAdmin: admin.nome,
        reason: params.reason,
        actorEmail: params.actor?.email,
      };

      const result =
        kind === 'suspended'
          ? await this.emailService.sendTenantSuspendedEmail(common)
          : kind === 'deactivated'
          ? await this.emailService.sendTenantDeactivatedEmail(common)
          : await this.emailService.sendTenantScheduledDeletionEmail({
              ...common,
              scheduledDeletionAt: params.scheduledDeletionAt!,
            });

      this.logger.log(`📧 E-mail de lifecycle ${kind} para ${admin.email}: ${result.status}`);
      this.timeline.recordEvent({
        tenantId: tenant.id,
        type: 'tenant_updated',
        severity: result.status === 'SENT' ? 'info' : 'warning',
        title: result.status === 'SENT' ? 'E-mail de lifecycle enviado' : 'E-mail de lifecycle não enviado',
        description: `Evento ${kind}: ${result.status}`,
        actorType: 'super_admin',
        actorId: params.actor?.id,
        actorEmail: params.actor?.email,
        metadata: { kind, email: admin.email, status: result.status },
      });
    } catch (error: any) {
      this.logger.warn(`⚠️ Falha ao enviar e-mail de lifecycle ${kind} para ${tenant.slug}: ${error.message}`);
      this.timeline.recordEvent({
        tenantId: tenant.id,
        type: 'tenant_updated',
        severity: 'warning',
        title: 'Falha ao enviar e-mail de lifecycle',
        description: error.message,
        actorType: 'super_admin',
        actorId: params.actor?.id,
        actorEmail: params.actor?.email,
        metadata: { kind },
      });
    }
  }

  /**
   * Obtém métricas globais da plataforma
   */
  async getPlatformMetrics(): Promise<PlatformMetrics> {
    this.logger.log('📊 Calculando métricas globais da plataforma');

    // Total de tenants
    const totalTenants = await this.tenantRepository.count();

    // Tenants por status
    const tenantsByStatus = {} as Record<TenantStatus, number>;
    for (const status of Object.values(TenantStatus)) {
      tenantsByStatus[status] = await this.tenantRepository.count({
        where: { status },
      });
    }

    // Tenants por plano
    const tenantsWithPlano = await this.tenantRepository
      .createQueryBuilder('tenant')
      .select('tenant.plano', 'plano')
      .addSelect('COUNT(*)', 'count')
      .groupBy('tenant.plano')
      .getRawMany();
    
    const tenantsByPlano: Record<string, number> = {};
    tenantsWithPlano.forEach(t => {
      tenantsByPlano[t.plano] = parseInt(t.count);
    });

    // Pedidos de hoje (todos os tenants)
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    
    const pedidosHoje = await this.pedidoRepository
      .createQueryBuilder('pedido')
      .where('pedido.data >= :hoje', { hoje })
      .getCount();

    // Pedidos últimas 24h
    const ontem = new Date();
    ontem.setHours(ontem.getHours() - 24);
    
    const pedidos24h = await this.pedidoRepository
      .createQueryBuilder('pedido')
      .where('pedido.data >= :ontem', { ontem })
      .getCount();

    // Comandas abertas (todos os tenants)
    const comandasAbertas = await this.comandaRepository.count({
      where: { status: 'ABERTA' as any },
    });

    const faturamentoHoje = null;

    // MRR calculado via subscriptions reais (ACTIVE) — fonte confiável
    const activeSubscriptions = await this.subscriptionRepository.find({
      where: { status: SubscriptionStatus.ACTIVE },
      select: ['price', 'billingCycle'],
    });
    let mrr = 0;
    for (const sub of activeSubscriptions) {
      const price = Number(sub.price) || 0;
      mrr += sub.billingCycle === BillingCycle.YEARLY
        ? Math.round((price / 12) * 100) / 100
        : price;
    }
    mrr = Math.round(mrr * 100) / 100;

    // Novos trials nos últimos 7 dias
    const seteDiasAtras = new Date();
    seteDiasAtras.setDate(seteDiasAtras.getDate() - 7);
    
    // Excluir DEMO_INTERNAL de qualquer contagem de trial
    const novosTrials7dias = await this.tenantRepository
      .createQueryBuilder('tenant')
      .where('tenant.status = :status', { status: TenantStatus.TRIAL })
      .andWhere('tenant.lifecycle_type != :demo', { demo: LifecycleType.DEMO_INTERNAL })
      .andWhere('tenant.createdAt >= :seteDiasAtras', { seteDiasAtras })
      .getCount();

    const tenantsAtrasados = null;

    return {
      totalTenants,
      tenantsByStatus,
      tenantsByPlano,
      pedidosHoje,
      pedidos24h,
      comandasAbertas,
      faturamentoHoje,
      mrr,
      novosTrials7dias,
      tenantsAtrasados,
    };
  }

  /**
   * Lista todos os tenants com resumo
   */
  async listTenants(): Promise<TenantSummary[]> {
    this.logger.log('📋 Listando todos os tenants');

    const tenants = await this.tenantRepository.find({
      order: { createdAt: 'DESC' },
    });

    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);

    const summaries: TenantSummary[] = [];

    // Pedidos últimas 24h
    const ontem = new Date();
    ontem.setHours(ontem.getHours() - 24);

    for (const tenant of tenants) {
      // Pedidos de hoje deste tenant
      const pedidosHoje = await this.pedidoRepository
        .createQueryBuilder('pedido')
        .where('pedido.tenant_id = :tenantId', { tenantId: tenant.id })
        .andWhere('pedido.data >= :hoje', { hoje })
        .getCount();

      // Pedidos últimas 24h deste tenant
      const pedidos24h = await this.pedidoRepository
        .createQueryBuilder('pedido')
        .where('pedido.tenant_id = :tenantId', { tenantId: tenant.id })
        .andWhere('pedido.data >= :ontem', { ontem })
        .getCount();

      // Comandas abertas deste tenant
      const comandasAbertas = await this.comandaRepository
        .createQueryBuilder('comanda')
        .where('comanda.tenant_id = :tenantId', { tenantId: tenant.id })
        .andWhere('comanda.status = :status', { status: 'ABERTA' })
        .getCount();

      // Total de funcionários deste tenant
      const totalFuncionarios = await this.funcionarioRepository
        .createQueryBuilder('funcionario')
        .where('(funcionario.tenantId = :tenantId OR funcionario.empresaId = :tenantId)', { tenantId: tenant.id })
        .getCount();

      // Funcionários ativos deste tenant
      const funcionariosAtivos = await this.funcionarioRepository
        .createQueryBuilder('funcionario')
        .where('(funcionario.tenantId = :tenantId OR funcionario.empresaId = :tenantId)', { tenantId: tenant.id })
        .andWhere('funcionario.status = :status', { status: 'ATIVO' })
        .getCount();

      // Total de mesas deste tenant
      const mesasTotal = await this.mesaRepository
        .createQueryBuilder('mesa')
        .where('mesa.tenant_id = :tenantId', { tenantId: tenant.id })
        .getCount();

      // Verificar gateways ativos (do config do tenant)
      const gatewaysAtivos: string[] = [];
      if (tenant.config?.paymentGateways) {
        const gateways = tenant.config.paymentGateways as any;
        if (gateways.picpay?.enabled) gatewaysAtivos.push('PicPay');
        if (gateways.mercadopago?.enabled) gatewaysAtivos.push('MercadoPago');
        if (gateways.stripe?.enabled) gatewaysAtivos.push('Stripe');
      }

      // Usar trialEndsAt da coluna real (backfill garante que TRIAL terá valor)
      // Manter trialExpiresAt como fallback para compatibilidade de API
      let trialExpiresAt: Date | undefined;
      if (tenant.status === TenantStatus.TRIAL) {
        if (tenant.trialEndsAt) {
          trialExpiresAt = new Date(tenant.trialEndsAt);
        } else {
          trialExpiresAt = new Date(tenant.createdAt);
          trialExpiresAt.setDate(trialExpiresAt.getDate() + 14);
        }
      }

      summaries.push({
        id: tenant.id,
        nome: tenant.nome,
        slug: tenant.slug,
        status: tenant.status,
        plano: tenant.plano,
        lifecycleType: tenant.lifecycleType ?? LifecycleType.NORMAL,
        createdAt: tenant.createdAt,
        trialEndsAt: tenant.trialEndsAt ?? null,
        trialExpiresAt,
        suspendedAt: tenant.suspendedAt ?? null,
        scheduledDeletionAt: tenant.scheduledDeletionAt ?? null,
        pedidosHoje,
        pedidos24h,
        comandasAbertas,
        totalFuncionarios,
        funcionariosAtivos,
        mesasTotal,
        pagamentoEmDia: await this.isTenantPaymentEmDia(tenant.id),
        gatewaysAtivos,
      });
    }

    return summaries;
  }

  /**
   * Verifica se um tenant está com pagamento em dia.
   * Retorna true se tiver assinatura ACTIVE com currentPeriodEnd no futuro,
   * ou se for TRIAL sem assinatura (gratuito).
   * Retorna false se overdue, cancelled, ou sem assinatura (e não TRIAL).
   */
  private async isTenantPaymentEmDia(tenantId: string): Promise<boolean> {
    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
      select: ['status'],
    });

    const subscription = await this.subscriptionRepository.findOne({
      where: { tenantId },
      order: { createdAt: 'DESC' },
    });

    if (!subscription) {
      return tenant?.status === TenantStatus.TRIAL;
    }

    if (subscription.status !== SubscriptionStatus.ACTIVE) {
      return false;
    }

    if (subscription.currentPeriodEnd && subscription.currentPeriodEnd < new Date()) {
      return false;
    }

    return true;
  }

  /**
   * Obtém detalhes de um tenant específico
   */
  async getTenantDetails(tenantId: string) {
    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new ForbiddenException('Tenant não encontrado');
    }

    // Buscar admin do tenant
    // Tenta por tenantId primeiro
    let admin = await this.funcionarioRepository.findOne({
      where: { tenantId: tenantId, cargo: 'ADMIN' as any },
      select: ['id', 'nome', 'email', 'telefone'],
    });
    
    // Fallback: buscar por empresaId = tenantId
    if (!admin) {
      admin = await this.funcionarioRepository.findOne({
        where: { empresaId: tenantId, cargo: 'ADMIN' as any },
        select: ['id', 'nome', 'email', 'telefone'],
      });
    }
    
    // Fallback 2: buscar funcionário ADMIN que pertence a uma empresa com mesmo slug do tenant
    if (!admin) {
      admin = await this.funcionarioRepository
        .createQueryBuilder('f')
        .innerJoin('f.empresa', 'e')
        .where('e.slug = :slug', { slug: tenant.slug })
        .andWhere('f.cargo = :cargo', { cargo: 'ADMIN' })
        .select(['f.id', 'f.nome', 'f.email', 'f.telefone'])
        .getOne();
    }

    // Estatísticas detalhadas
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);

    const [
      totalPedidos,
      pedidosHoje,
      totalComandas,
      comandasAbertas,
      totalFuncionarios,
      funcionariosAtivos,
    ] = await Promise.all([
      this.pedidoRepository.createQueryBuilder('p').where('p.tenant_id = :tenantId', { tenantId }).getCount(),
      this.pedidoRepository.createQueryBuilder('p')
        .where('p.tenant_id = :tenantId', { tenantId })
        .andWhere('p.data >= :hoje', { hoje })
        .getCount(),
      this.comandaRepository.createQueryBuilder('c').where('c.tenant_id = :tenantId', { tenantId }).getCount(),
      this.comandaRepository.createQueryBuilder('c').where('c.tenant_id = :tenantId', { tenantId }).andWhere('c.status = :status', { status: 'ABERTA' }).getCount(),
      this.funcionarioRepository.createQueryBuilder('f').where('f.tenantId = :tenantId OR f.empresaId = :tenantId', { tenantId }).getCount(),
      this.funcionarioRepository.createQueryBuilder('f').where('(f.tenantId = :tenantId OR f.empresaId = :tenantId)', { tenantId }).andWhere('f.status = :status', { status: 'ATIVO' }).getCount(),
    ]);

    return {
      ...tenant,
      admin: admin ? {
        id: admin.id,
        nome: admin.nome,
        email: admin.email,
        telefone: admin.telefone,
      } : null,
      stats: {
        totalPedidos,
        pedidosHoje,
        totalComandas,
        comandasAbertas,
        totalFuncionarios,
        funcionariosAtivos,
      },
    };
  }

  /**
   * Suspende um tenant (bloqueia acesso)
   */
  async suspendTenant(
    tenantId: string,
    motivo: string,
    actor?: { id: string; email: string; ip?: string; userAgent?: string },
  ): Promise<Tenant> {
    this.logger.warn(`⚠️ Suspendendo tenant: ${tenantId} | Motivo: ${motivo}`);

    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new ForbiddenException('Tenant não encontrado');
    }

    if (tenant.lifecycleType === LifecycleType.DEMO_INTERNAL) {
      throw new ForbiddenException(
        'Tenant de demonstração interna não pode ser suspenso. Remova a proteção DEMO_INTERNAL primeiro.',
      );
    }

    const transition = applyTenantStatusTransition(tenant, TenantStatus.SUSPENSO);
    const now = new Date();
    tenant.suspendedAt = now;
    tenant.suspensionReason = motivo;
    (tenant.config as any) = {
      ...tenant.config,
      suspensionReason: motivo,
      suspendedAt: now.toISOString(),
    };

    await this.tenantRepository.save(tenant);

    await this.auditService.log({
      action: AuditAction.TENANT_SUSPENDED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: { status: transition.previousStatus, trialEndsAt: transition.previousTrialEndsAt },
      newData: { status: TenantStatus.SUSPENSO, motivo, trialEndDateCleared: transition.trialEndDateCleared },
      description: `Tenant ${tenant.slug} suspenso. Motivo: ${motivo}`,
      reason: motivo,
      tenantId,
      funcionarioEmail: actor?.email,
      actorId: actor?.id,
      ipAddress: actor?.ip,
      userAgent: actor?.userAgent,
    });

    this.logger.log(`🔒 Tenant ${tenant.slug} suspenso com sucesso`);
    this.timeline.recordEvent({ tenantId, type: 'tenant_suspended', severity: 'warning', title: `Tenant suspenso`, description: motivo, actorType: 'super_admin', actorId: actor?.id, actorEmail: actor?.email, metadata: { motivo, previousTrialEndsAt: transition.previousTrialEndsAt, trialEndDateCleared: transition.trialEndDateCleared } });
    await this.notifyTenantLifecycleEmail(tenant, 'suspended', { reason: motivo, actor });

    return tenant;
  }

  /**
   * Reativa um tenant suspenso
   */
  async reactivateTenant(
    tenantId: string,
    reason: string,
    actor?: { id: string; email: string; ip?: string; userAgent?: string },
  ): Promise<Tenant> {
    this.logger.log(`✅ Reativando tenant: ${tenantId}`);

    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new ForbiddenException('Tenant não encontrado');
    }

    const transition = applyTenantStatusTransition(tenant, TenantStatus.ATIVO);
    tenant.suspendedAt = null;
    tenant.suspensionReason = null;
    tenant.scheduledDeletionAt = null;
    if (tenant.config) {
      delete (tenant.config as any).suspensionReason;
      delete (tenant.config as any).suspendedAt;
      delete (tenant.config as any).scheduledDeletionAt;
    }

    await this.tenantRepository.save(tenant);

    await this.auditService.log({
      action: AuditAction.TENANT_REACTIVATED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: { status: transition.previousStatus, trialEndsAt: transition.previousTrialEndsAt },
      newData: { status: TenantStatus.ATIVO, trialEndDateCleared: transition.trialEndDateCleared },
      description: `Tenant ${tenant.slug} reativado. Motivo: ${reason}`,
      reason,
      tenantId,
      funcionarioEmail: actor?.email,
      actorId: actor?.id,
      ipAddress: actor?.ip,
      userAgent: actor?.userAgent,
    });

    this.logger.log(`🔓 Tenant ${tenant.slug} reativado com sucesso`);
    this.timeline.recordEvent({ tenantId, type: 'tenant_reactivated', severity: 'success', title: `Tenant reativado`, description: reason, actorType: 'super_admin', actorId: actor?.id, actorEmail: actor?.email, metadata: { reason, previousTrialEndsAt: transition.previousTrialEndsAt, trialEndDateCleared: transition.trialEndDateCleared } });

    return tenant;
  }

  /**
   * Altera o plano de um tenant
   */
  async changeTenantPlan(
    tenantId: string,
    novoPlano: string,
    reason: string,
    actor?: { id: string; email: string; ip?: string; userAgent?: string },
  ): Promise<Tenant> {
    this.logger.log(`📦 Alterando plano do tenant ${tenantId} para ${novoPlano}`);

    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new ForbiddenException('Tenant não encontrado');
    }

    const oldPlano = tenant.plano;
    tenant.plano = novoPlano as any;
    await this.tenantRepository.save(tenant);
    FeatureGuard.invalidateCache(tenantId);

    await this.auditService.log({
      action: AuditAction.TENANT_PLAN_CHANGED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: { plano: oldPlano },
      newData: { plano: novoPlano },
      description: `Plano do tenant ${tenant.slug} alterado de ${oldPlano} para ${novoPlano}. Motivo: ${reason}`,
      reason,
      tenantId,
      funcionarioEmail: actor?.email,
      actorId: actor?.id,
      ipAddress: actor?.ip,
      userAgent: actor?.userAgent,
    });
    this.timeline.recordEvent({ tenantId, type: 'tenant_plan_changed', severity: 'info', title: `Plano alterado de ${oldPlano} para ${novoPlano}`, description: reason, actorType: 'super_admin', actorId: actor?.id, actorEmail: actor?.email, metadata: { oldPlano, novoPlano, reason } });

    return tenant;
  }

  /**
   * Atualiza dados de um tenant
   */
  async updateTenant(
    tenantId: string,
    data: { nome?: string; cnpj?: string; config?: any },
    reason?: string,
    actor?: { id: string; email: string; ip?: string; userAgent?: string },
  ): Promise<Tenant> {
    this.logger.log(`✏️ Atualizando tenant ${tenantId}`);

    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new NotFoundException('Tenant não encontrado');
    }

    const oldData = { nome: tenant.nome, cnpj: tenant.cnpj };

    if (data.nome) tenant.nome = data.nome;
    if (data.cnpj) tenant.cnpj = data.cnpj;
    if (data.config) {
      tenant.config = { ...tenant.config, ...data.config };
    }

    await this.tenantRepository.save(tenant);

    await this.auditService.log({
      action: AuditAction.TENANT_UPDATED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData,
      newData: { nome: tenant.nome, cnpj: tenant.cnpj },
      description: `Tenant ${tenant.slug} atualizado.${reason ? ` Motivo: ${reason}` : ''}`,
      reason,
      tenantId,
      funcionarioEmail: actor?.email,
      actorId: actor?.id,
      ipAddress: actor?.ip,
      userAgent: actor?.userAgent,
    });

    this.logger.log(`✅ Tenant ${tenant.slug} atualizado`);
    this.timeline.recordEvent({ tenantId, type: 'tenant_updated', severity: 'info', title: `Tenant atualizado`, description: reason, actorType: 'super_admin', actorId: actor?.id, actorEmail: actor?.email, metadata: { oldData, newData: { nome: tenant.nome, cnpj: tenant.cnpj } } });

    return tenant;
  }

  /**
   * Reseta a senha do admin de um tenant
   */
  async resetAdminPassword(
    tenantId: string,
    novaSenha: string,
    reason: string,
    actor?: { id: string; email: string; ip?: string; userAgent?: string },
  ): Promise<{ success: boolean; email: string }> {
    this.logger.log(`🔑 Resetando senha do admin do tenant ${tenantId}`);

    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new NotFoundException('Tenant não encontrado');
    }

    // Buscar o admin do tenant (funcionário com cargo ADMIN)
    // Tenta primeiro por tenantId
    let admin = await this.funcionarioRepository.findOne({
      where: { 
        tenantId: tenantId,
        cargo: 'ADMIN' as any,
      },
    });

    // Fallback: buscar por empresaId
    if (!admin) {
      admin = await this.funcionarioRepository.findOne({
        where: { 
          empresaId: tenantId,
          cargo: 'ADMIN' as any,
        },
      });
    }

    // Fallback 2: buscar via slug da empresa
    if (!admin) {
      admin = await this.funcionarioRepository
        .createQueryBuilder('f')
        .innerJoin('f.empresa', 'e')
        .where('e.slug = :slug', { slug: tenant.slug })
        .andWhere('f.cargo = :cargo', { cargo: 'ADMIN' })
        .getOne();
    }

    if (!admin) {
      throw new NotFoundException('Admin do tenant não encontrado. Verifique se existe um funcionário com cargo ADMIN vinculado a este tenant.');
    }

    // Hash da nova senha
    const hashedPassword = await bcrypt.hash(novaSenha, 10);
    admin.senha = hashedPassword;

    await this.funcionarioRepository.save(admin);

    await this.auditService.log({
      action: AuditAction.ADMIN_PASSWORD_RESET,
      entityName: 'Funcionario',
      entityId: admin.id,
      description: `Senha do admin ${admin.email} do tenant ${tenantId} resetada pelo Super Admin. Motivo: ${reason}`,
      reason,
      tenantId,
      funcionarioEmail: actor?.email,
      actorId: actor?.id,
      ipAddress: actor?.ip,
      userAgent: actor?.userAgent,
    });

    this.logger.log(`✅ Senha do admin ${admin.email} resetada`);
    this.timeline.recordEvent({ tenantId, type: 'admin_password_reset', severity: 'warning', title: `Senha do administrador resetada`, actorType: 'super_admin', actorId: actor?.id, actorEmail: actor?.email, metadata: { adminEmail: admin.email, reason } });

    return { success: true, email: admin.email };
  }

  /**
   * Lista funcionários de um tenant
   */
  async listTenantFuncionarios(tenantId: string) {
    this.logger.log(`👥 Listando funcionários do tenant ${tenantId}`);

    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
    });

    // Busca por tenantId primeiro
    let funcionarios = await this.funcionarioRepository.find({
      where: { tenantId: tenantId },
      select: ['id', 'nome', 'email', 'cargo', 'status'],
      order: { cargo: 'ASC', nome: 'ASC' },
    });

    // Fallback: buscar por empresaId se não encontrou por tenantId
    if (funcionarios.length === 0) {
      funcionarios = await this.funcionarioRepository.find({
        where: { empresaId: tenantId },
        select: ['id', 'nome', 'email', 'cargo', 'status'],
        order: { cargo: 'ASC', nome: 'ASC' },
      });
    }

    // Fallback 2: buscar via slug da empresa
    if (funcionarios.length === 0 && tenant) {
      funcionarios = await this.funcionarioRepository
        .createQueryBuilder('f')
        .innerJoin('f.empresa', 'e')
        .where('e.slug = :slug', { slug: tenant.slug })
        .select(['f.id', 'f.nome', 'f.email', 'f.cargo', 'f.status'])
        .orderBy('f.cargo', 'ASC')
        .addOrderBy('f.nome', 'ASC')
        .getMany();
    }

    return funcionarios;
  }

  /**
   * Deleta um tenant (soft delete - muda status para INATIVO)
   */
  async deleteTenant(
    tenantId: string,
    reason: string,
    actor?: { id: string; email: string; ip?: string; userAgent?: string },
  ): Promise<{ success: boolean; message: string }> {
    this.logger.warn(`⚠️ Deletando tenant ${tenantId}`);

    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new NotFoundException('Tenant não encontrado');
    }

    if (tenant.lifecycleType === LifecycleType.DEMO_INTERNAL) {
      throw new ForbiddenException(
        'Tenant de demonstração interna não pode ser excluído. Remova a proteção DEMO_INTERNAL primeiro.',
      );
    }

    const transition = applyTenantStatusTransition(tenant, TenantStatus.INATIVO);
    const now = new Date();
    tenant.deletedAt = now;
    (tenant.config as any) = {
      ...tenant.config,
      deletedAt: now.toISOString(),
    };

    await this.tenantRepository.save(tenant);

    await this.auditService.log({
      action: AuditAction.TENANT_SOFT_DELETED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: { status: transition.previousStatus, trialEndsAt: transition.previousTrialEndsAt },
      newData: { status: TenantStatus.INATIVO, trialEndDateCleared: transition.trialEndDateCleared },
      description: `Tenant ${tenant.slug} marcado como INATIVO (soft delete). Motivo: ${reason}`,
      reason,
      tenantId,
      funcionarioEmail: actor?.email,
      actorId: actor?.id,
      ipAddress: actor?.ip,
      userAgent: actor?.userAgent,
    });

    this.logger.log(`🗑️ Tenant ${tenant.slug} marcado como INATIVO`);
    this.timeline.recordEvent({ tenantId, type: 'tenant_soft_deleted', severity: 'error', title: `Tenant excluído (soft delete)`, description: reason, actorType: 'super_admin', actorId: actor?.id, actorEmail: actor?.email, metadata: { reason, previousTrialEndsAt: transition.previousTrialEndsAt, trialEndDateCleared: transition.trialEndDateCleared } });
    await this.notifyTenantLifecycleEmail(tenant, 'deactivated', { reason, actor });

    const dnsRemoved = await this.cloudflareDnsService.deleteSubdomain(tenant.slug);
    if (dnsRemoved) {
      this.logger.log(`🌐 DNS removido: ${tenant.slug}.pubsystem.com.br`);
    } else {
      this.logger.warn(`⚠️ DNS não removido para ${tenant.slug} (Cloudflare não configurado)`);
    }

    return { success: true, message: `Tenant ${tenant.nome} deletado com sucesso` };
  }

  /**
   * Agenda a exclusão permanente de um tenant (INATIVO ou SUSPENSO).
   *
   * NÃO executa deleção de dados.
   * Grava scheduledDeletionAt e deletionNoticeSentAt no tenant.
   * O hard delete real só será possível após a data vencer e com flags ativas.
   *
   * @param tenantId ID do tenant
   * @param reason Motivo (mín. 10 chars)
   * @param daysUntilDeletion Prazo em dias (1–90, padrão 15)
   * @param actor Quem executou a ação
   */
  async scheduleTenantDeletion(
    tenantId: string,
    reason: string,
    daysUntilDeletion: number = 15,
    actor?: { id: string; email: string; ip?: string; userAgent?: string },
  ): Promise<{ success: boolean; scheduledDeletionAt: Date; message: string }> {
    if (typeof reason !== 'string' || reason.trim().length < 10) {
      throw new BadRequestException('O campo "reason" é obrigatório e deve ter no mínimo 10 caracteres.');
    }

    const days = Math.max(1, Math.min(90, Math.round(daysUntilDeletion ?? 15)));

    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant não encontrado');

    if (tenant.lifecycleType === LifecycleType.DEMO_INTERNAL) {
      throw new ForbiddenException('Tenant DEMO_INTERNAL não pode ter exclusão agendada. Remova a proteção DEMO_INTERNAL primeiro.');
    }
    if (tenant.status === TenantStatus.ATIVO) {
      throw new BadRequestException('Tenant está ATIVO. Desative ou suspenda a conta antes de agendar exclusão.');
    }
    if (tenant.status === TenantStatus.TRIAL) {
      throw new BadRequestException('Tenant está em TRIAL. Encerre o trial antes de agendar exclusão.');
    }

    const now = new Date();
    const scheduledDeletionAt = new Date(now);
    scheduledDeletionAt.setDate(scheduledDeletionAt.getDate() + days);

    tenant.scheduledDeletionAt = scheduledDeletionAt;
    tenant.deletionNoticeSentAt = now;
    await this.tenantRepository.save(tenant);

    await this.auditService.log({
      action: AuditAction.TENANT_UPDATED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: { scheduledDeletionAt: null },
      newData: { scheduledDeletionAt, deletionNoticeSentAt: now },
      description: `Exclusão agendada para ${scheduledDeletionAt.toISOString()} (${days} dias). Motivo: ${reason.trim()}`,
      reason: reason.trim(),
      tenantId,
      funcionarioEmail: actor?.email,
      actorId: actor?.id,
      ipAddress: actor?.ip,
      userAgent: actor?.userAgent,
    });

    this.timeline.recordEvent({
      tenantId,
      type: 'tenant_updated',
      severity: 'critical',
      title: `Exclusão agendada para ${scheduledDeletionAt.toLocaleDateString('pt-BR')}`,
      description: `Agendado manualmente pelo Super Admin. Motivo: ${reason.trim()}`,
      actorType: 'super_admin',
      actorId: actor?.id,
      actorEmail: actor?.email,
      metadata: { scheduledDeletionAt, deletionNoticeSentAt: now, daysUntilDeletion: days, reason: reason.trim() },
    });

    this.logger.warn(`🗓️ Exclusão agendada: tenant ${tenant.slug} → ${scheduledDeletionAt.toISOString()} (${days} dias)`);
    await this.notifyTenantLifecycleEmail(tenant, 'scheduled_deletion', { reason: reason.trim(), actor, scheduledDeletionAt });

    return {
      success: true,
      scheduledDeletionAt,
      message: `Exclusão agendada para ${scheduledDeletionAt.toLocaleDateString('pt-BR')} (${days} dias).`,
    };
  }

  /**
   * @deprecated Método legado — NÃO é chamado pelo controller atual.
   * O controller usa TenantDeletionService.executeHardDelete, que contém
   * todas as validações de segurança (scheduledDeletionAt, assinatura ativa,
   * kill switch, confirmação textual, autorização temporária e audit log transacional).
   * Mantido apenas para compatibilidade com código legado que possa chamar
   * superAdminService.hardDeleteTenant() diretamente.
   * TODO: Remover após confirmar que nenhum outro código usa este método.
   */
  async hardDeleteTenant(
    tenantId: string,
    reason: string,
    confirmSlug: string,
    confirmText: string,
    actor?: { id: string; email: string; ip?: string; userAgent?: string },
  ): Promise<{ success: boolean; message: string; deletedData: any }> {
    if (isHardDeleteKillSwitchActive()) {
      throw new ForbiddenException('Hard delete está bloqueado pelo kill switch operacional. HARD_DELETE_KILL_SWITCH_ACTIVE');
    }

    if (confirmText !== 'EXCLUIR DEFINITIVAMENTE') {
      throw new BadRequestException(
        'Confirmação inválida. Digite exatamente: EXCLUIR DEFINITIVAMENTE',
      );
    }

    this.logger.warn(`🔴 HARD DELETE do tenant ${tenantId} - IRREVERSÍVEL!`);

    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new NotFoundException('Tenant não encontrado');
    }

    if (tenant.lifecycleType === LifecycleType.DEMO_INTERNAL) {
      throw new ForbiddenException(
        'Tenant de demonstração interna não pode ser permanentemente excluído. Remova a proteção DEMO_INTERNAL primeiro.',
      );
    }

    if (tenant.slug !== confirmSlug) {
      throw new BadRequestException(
        `Slug de confirmação inválido. O slug do tenant é "${tenant.slug}".`,
      );
    }

    // Snapshot mínimo antes de qualquer deleção
    const tenantSnapshot = {
      id: tenant.id,
      nome: tenant.nome,
      slug: tenant.slug,
      plano: tenant.plano,
      status: tenant.status,
      createdAt: tenant.createdAt,
    };

    // Audit log OBRIGATÓRIO antes da deleção — se falhar, abortar
    const preAudit = await this.auditService.log({
      action: AuditAction.TENANT_HARD_DELETE_REQUESTED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: tenantSnapshot,
      description: `Hard delete SOLICITADO para tenant ${tenant.slug}. Motivo: ${reason}`,
      reason,
      tenantId,
      funcionarioEmail: actor?.email,
      actorId: actor?.id,
      ipAddress: actor?.ip,
      userAgent: actor?.userAgent,
    });

    // Se AuditService retornou null (modo queue async), o log foi enfileirado — prosseguir.
    // Se lançar exceção, a operação é abortada (o catch externo deixa propagar).
    this.logger.warn(`🔴 Audit log de hard delete registrado (id: ${preAudit?.id ?? 'queued'}) para ${tenant.slug}`);

    const deletedData = {
      tenant: tenant.slug,
      funcionarios: 0,
      comandas: 0,
      pedidos: 0,
      mesas: 0,
      ambientes: 0,
      produtos: 0,
      empresa: false,
    };

    // Helper para executar query com tratamento de erro
    const safeQuery = async (query: string, params: any[], errorContext: string) => {
      try {
        return await this.dataSource.query(query, params);
      } catch (error) {
        // Se a tabela não existir, apenas log warning e continua
        if (error.message?.includes('does not exist')) {
          this.logger.warn(`⚠️ ${errorContext}: ${error.message}`);
          return [[], 0];
        }
        throw error;
      }
    };

    // Deletar em ordem para respeitar todas as foreign keys:
    // retiradas_itens → itens_pedido → pedidos → comanda_agregados → avaliacoes → comandas
    // → mesas → produtos → pontos_entrega → ambientes → clientes
    // → turnos → funcionarios → empresa → tenant
    // ATENÇÃO: nomes de colunas camelCase no banco (ex: "ambienteId", "pedidoId") — usar tenant_id sempre que disponível

    // 1. Retiradas de itens (FK: item_pedido_id → itens_pedido — com CASCADE, mas deletamos explicitamente)
    await safeQuery(`
      DELETE FROM retiradas_itens
      WHERE item_pedido_id IN (
        SELECT id FROM itens_pedido
        WHERE tenant_id = $1
      )
    `, [tenantId], 'Deletar retiradas_itens');

    // 2. Itens de pedido (tabela real: itens_pedido; coluna FK: "pedidoId" camelCase — usar tenant_id)
    await safeQuery(`
      DELETE FROM itens_pedido
      WHERE tenant_id = $1
    `, [tenantId], 'Deletar itens de pedido');

    // 3. Pedidos (FK: comandaId → comandas)
    const pedidosResult = await safeQuery(`
      DELETE FROM pedidos WHERE tenant_id = $1
    `, [tenantId], 'Deletar pedidos');
    deletedData.pedidos = pedidosResult[1] || 0;

    // 4. Agregados de comanda (FK: comanda_id → comandas — onDelete CASCADE mas deletamos explicitamente)
    await safeQuery(`
      DELETE FROM comanda_agregados
      WHERE comanda_id IN (SELECT id FROM comandas WHERE tenant_id = $1)
    `, [tenantId], 'Deletar comanda_agregados');

    // 5. Avaliações (FK: "comandaId" → comandas — sem CASCADE; coluna é camelCase no banco)
    await safeQuery(`
      DELETE FROM avaliacoes
      WHERE tenant_id = $1
    `, [tenantId], 'Deletar avaliacoes');

    // 6. Comandas (FK: mesa_id → mesas, ponto_entrega_id → pontos_entrega)
    const comandasResult = await safeQuery(`
      DELETE FROM comandas WHERE tenant_id = $1
    `, [tenantId], 'Deletar comandas');
    deletedData.comandas = comandasResult[1] || 0;

    // 7. Mesas (FK: ambiente_id → ambientes)
    await safeQuery(`
      DELETE FROM mesas 
      WHERE ambiente_id IN (SELECT id FROM ambientes WHERE tenant_id = $1)
    `, [tenantId], 'Deletar mesas');

    // 8. Produtos (FK: "ambienteId" camelCase → ambientes — usar tenant_id)
    await safeQuery(`
      DELETE FROM produtos
      WHERE tenant_id = $1
    `, [tenantId], 'Deletar produtos');

    // 9. Pontos de entrega
    await safeQuery(`
      DELETE FROM pontos_entrega WHERE tenant_id = $1
    `, [tenantId], 'Deletar pontos_entrega');

    // 10. Ambientes
    const ambientesResult = await safeQuery(`
      DELETE FROM ambientes WHERE tenant_id = $1
    `, [tenantId], 'Deletar ambientes');
    deletedData.ambientes = ambientesResult[1] || 0;

    // 11. Clientes
    await safeQuery(`
      DELETE FROM clientes WHERE tenant_id = $1
    `, [tenantId], 'Deletar clientes');

    // 12. Turnos dos funcionários
    await safeQuery(`
      DELETE FROM turnos WHERE tenant_id = $1
    `, [tenantId], 'Deletar turnos');

    // 13. Funcionários
    const funcionariosResult = await safeQuery(`
      DELETE FROM funcionarios 
      WHERE tenant_id = $1 
         OR empresa_id IN (SELECT id FROM empresas WHERE slug = $2)
    `, [tenantId, tenant.slug], 'Deletar funcionários');
    deletedData.funcionarios = funcionariosResult[1] || 0;

    // 14. Empresa
    const empresaResult = await safeQuery(`
      DELETE FROM empresas WHERE slug = $1
    `, [tenant.slug], 'Deletar empresa');
    deletedData.empresa = (empresaResult[1] || 0) > 0;

    // 15. Tenant
    await this.tenantRepository.delete({ id: tenantId });

    // 10. Remover DNS no Cloudflare (best effort)
    const dnsRemoved = await this.cloudflareDnsService.deleteSubdomain(tenant.slug);
    deletedData['dns'] = dnsRemoved;
    if (dnsRemoved) {
      this.logger.log(`🌐 DNS removido: ${tenant.slug}.pubsystem.com.br`);
    } else {
      this.logger.warn(`⚠️ DNS não removido para ${tenant.slug} (Cloudflare não configurado)`);
    }

    this.logger.log(`🗑️ HARD DELETE concluído para ${tenant.slug}`);
    this.logger.log(`   Dados removidos: ${JSON.stringify(deletedData)}`);

    // Audit log pós-deleção (best-effort)
    await this.auditService.log({
      action: AuditAction.TENANT_HARD_DELETED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: tenantSnapshot,
      newData: deletedData,
      description: `Hard delete CONCLUÍDO para tenant ${tenant.slug}. Dados removidos: ${JSON.stringify(deletedData)}`,
      reason,
      tenantId,
      funcionarioEmail: actor?.email,
      actorId: actor?.id,
      ipAddress: actor?.ip,
      userAgent: actor?.userAgent,
    });

    return { 
      success: true, 
      message: `Tenant ${tenant.nome} (${tenant.slug}) removido permanentemente`,
      deletedData,
    };
  }

  /**
   * Calcula a saúde de um tenant específico sem migration.
   * Retorna alertas calculados, métricas e score.
   */
  async getTenantHealth(tenantId: string): Promise<TenantHealth> {
    this.logger.log(`🩺 Calculando saúde do tenant ${tenantId}`);

    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant não encontrado');

    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);

    const [empresa, admin, totalFuncionarios, totalProdutos, totalMesas, comandasAbertas, pedidosHoje] =
      await Promise.all([
        this.empresaRepository.findOne({ where: { slug: tenant.slug } }).catch(() => null),
        this.funcionarioRepository.findOne({
          where: { tenantId, cargo: 'ADMIN' as any },
          select: ['id'],
        }).catch(() => null),
        this.funcionarioRepository.createQueryBuilder('f')
          .where('f.tenantId = :tenantId OR f.empresaId = :tenantId', { tenantId })
          .getCount(),
        this.produtoRepository.createQueryBuilder('p')
          .where('p.tenantId = :tenantId', { tenantId })
          .getCount()
          .catch(() => 0),
        this.mesaRepository.createQueryBuilder('m')
          .where('m.tenantId = :tenantId', { tenantId })
          .getCount(),
        this.comandaRepository.createQueryBuilder('c')
          .where('c.tenantId = :tenantId AND c.status = :status', { tenantId, status: 'ABERTA' })
          .getCount(),
        this.pedidoRepository.createQueryBuilder('p')
          .where('p.tenantId = :tenantId AND p.data >= :hoje', { tenantId, hoje })
          .getCount(),
      ]);

    const ultimoPedidoRow = await this.pedidoRepository
      .createQueryBuilder('p')
      .where('p.tenantId = :tenantId', { tenantId })
      .orderBy('p.data', 'DESC')
      .select(['p.data'])
      .limit(1)
      .getOne()
      .catch(() => null);

    const alerts: TenantAlert[] = [];

    if (!admin) {
      alerts.push({
        code: 'NO_ADMIN_FOUND',
        severity: 'critical',
        title: 'Admin não encontrado',
        description: 'Nenhum funcionário com cargo ADMIN vinculado a este tenant.',
        suggestedAction: 'Criar funcionário ADMIN via Super Admin ou verificar tenant_id.',
      });
    }
    if (!empresa) {
      alerts.push({
        code: 'NO_EMPRESA_FOUND',
        severity: 'critical',
        title: 'Empresa não encontrada',
        description: 'Nenhuma empresa com slug correspondente a este tenant.',
        suggestedAction: 'Verificar provisionamento ou criar empresa via Super Admin.',
      });
    }
    if (totalProdutos === 0) {
      alerts.push({
        code: 'NO_PRODUCTS',
        severity: 'warning',
        title: 'Sem produtos cadastrados',
        description: 'Este tenant não possui produtos no cardápio.',
        suggestedAction: 'Solicitar ao admin que cadastre produtos.',
      });
    }
    if (totalMesas === 0) {
      alerts.push({
        code: 'NO_TABLES',
        severity: 'warning',
        title: 'Sem mesas cadastradas',
        description: 'Este tenant não possui mesas cadastradas.',
        suggestedAction: 'Solicitar ao admin que configure mesas e ambientes.',
      });
    }
    if (!ultimoPedidoRow && totalFuncionarios > 0) {
      alerts.push({
        code: 'NO_RECENT_ORDERS',
        severity: 'info',
        title: 'Sem pedidos registrados',
        description: 'Nenhum pedido foi registrado neste tenant.',
        suggestedAction: 'Verificar se o estabelecimento está operando.',
      });
    }
    if (tenant.status === TenantStatus.TRIAL) {
      const trialExpires = new Date(tenant.createdAt);
      trialExpires.setDate(trialExpires.getDate() + 14);
      const daysLeft = Math.ceil((trialExpires.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
      if (daysLeft <= 3) {
        alerts.push({
          code: 'TRIAL_EXPIRING',
          severity: 'warning',
          title: `Trial expirando em ${daysLeft} dia(s)`,
          description: `O período de trial deste tenant expira em ${daysLeft} dia(s).`,
          suggestedAction: 'Contatar o cliente para conversão para plano pago.',
        });
      }
    }
    alerts.push({
      code: 'PAYMENT_UNKNOWN',
      severity: 'info',
      title: 'Status de pagamento indisponível',
      description: 'Integração com gateway de pagamento não implementada nesta fase.',
      suggestedAction: 'Verificar manualmente no gateway de pagamento.',
    });

    const criticals = alerts.filter((a) => a.severity === 'critical').length;
    const warnings = alerts.filter((a) => a.severity === 'warning').length;
    const healthScore = Math.max(0, 100 - criticals * 30 - warnings * 10);

    return {
      tenantId,
      tenantNome: tenant.nome,
      empresaEncontrada: !!empresa,
      adminEncontrado: !!admin,
      totalFuncionarios,
      totalProdutos,
      totalMesas,
      comandasAbertas,
      pedidosHoje,
      ultimoPedido: (ultimoPedidoRow as any)?.data?.toISOString?.() ?? null,
      statusPlano: tenant.plano,
      statusOnboarding: (tenant as any).onboardingStep ?? 'desconhecido',
      alerts,
      healthScore,
    };
  }

  /**
   * Retorna o status do último backup.
   * Lê o sistema de arquivos no BACKUP_DIR (mesmo que BackupCheckJob).
   */
  async getBackupStatus(): Promise<BackupStatus> {
    const backupDir = process.env.BACKUP_DIR || path.join(process.cwd(), 'backups');
    const maxAgeHours = parseInt(process.env.BACKUP_MAX_AGE_HOURS || '24', 10);

    try {
      if (!fs.existsSync(backupDir)) {
        return { status: 'unavailable', message: 'Diretório de backup não existe', maxAgeHours, backupDir };
      }

      const files = fs.readdirSync(backupDir).filter((f) => f.endsWith('.sql') || f.endsWith('.sql.gz'));

      if (files.length === 0) {
        return { status: 'critical', message: 'Nenhum backup encontrado', maxAgeHours, backupDir };
      }

      const latest = files
        .map((f) => ({ name: f, mtime: fs.statSync(path.join(backupDir, f)).mtime }))
        .sort((a, b) => b.mtime.getTime() - a.mtime.getTime())[0];

      const ageHours = (Date.now() - latest.mtime.getTime()) / (1000 * 60 * 60);
      const status = ageHours > maxAgeHours ? 'warning' : 'ok';
      const message = status === 'ok'
        ? `Backup atualizado (${ageHours.toFixed(1)}h atrás)`
        : `Backup desatualizado (${ageHours.toFixed(1)}h — máximo: ${maxAgeHours}h)`;

      return { status, message, latestBackup: latest.name, ageHours, totalBackups: files.length, maxAgeHours, backupDir };
    } catch (err) {
      return { status: 'unavailable', message: (err as Error).message, maxAgeHours, backupDir };
    }
  }

  /** Tenant-specific backup policy and persisted recovery point metadata for SUPER_ADMIN. */
  async getTenantBackupOverview(tenantId: string) {
    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant não encontrado');
    const plan = await this.planRepository.findOne({ where: { code: String(tenant.plano) } });
    const backupState = await this.dataSource.transaction(async (manager) => {
      await manager.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
      const points = await manager.query(
        `SELECT id::text, state, created_at, completed_at, size_bytes::text AS size_bytes,
                object_count, manifest_sha256, metadata_sha256, schema_version, registry_version
           FROM tenant_recovery_points WHERE tenant_id = $1::uuid
          ORDER BY created_at DESC LIMIT 100`,
        [tenantId],
      );
      const schedulerRows = await manager.query(
        `SELECT last_attempt_at, next_scheduled_at, execution_status, last_error_code, completed_at
           FROM public.tenant_backup_schedule_state WHERE tenant_id = $1::uuid`,
        [tenantId],
      );
      const restoreRequests = await manager.query(
        `SELECT id::text, recovery_point_id::text, reason, status, status_actor_id::text,
                status_changed_at, result, history, created_at, updated_at
           FROM public.tenant_restore_requests WHERE tenant_id = $1::uuid
          ORDER BY created_at DESC LIMIT 100`,
        [tenantId],
      );
      const storage = await manager.query(
        `SELECT COALESCE(SUM(size_bytes), 0)::text AS used_bytes,
                COUNT(*)::int AS ready_recovery_points
           FROM public.tenant_recovery_points WHERE tenant_id = $1::uuid AND state = 'READY'`,
        [tenantId],
      );
      return { points, scheduler: schedulerRows[0] ?? null, restoreRequests, storage: storage[0] };
    });
    const points = backupState.points;
    const scheduler = backupState.scheduler;
    return {
      tenantId,
      plan: plan ? { code: plan.code, name: plan.name, backupPolicy: plan.limits?.backupPolicy ?? null } : null,
      recoveryPoints: points.map((point: any) => ({
        id: point.id,
        state: point.state,
        createdAt: point.created_at,
        completedAt: point.completed_at,
        sizeBytes: point.size_bytes,
        objectCount: point.object_count,
        manifestSha256: point.manifest_sha256,
        metadataSha256: point.metadata_sha256,
        schemaVersion: point.schema_version,
        registryVersion: point.registry_version,
      })),
      storage: {
        usedBytes: backupState.storage?.used_bytes ?? '0',
        readyRecoveryPoints: Number(backupState.storage?.ready_recovery_points ?? 0),
        quotaBytes: typeof plan?.limits?.backupPolicy?.storageLimitGB === 'number'
          ? Math.round(plan.limits.backupPolicy.storageLimitGB * 1024 * 1024 * 1024)
          : null,
      },
      scheduler: {
        status: plan?.limits?.backupPolicy
          ? (scheduler?.execution_status ?? 'NOT_STARTED')
          : 'NOT_CONTRACTED',
        lastAttemptAt: scheduler?.last_attempt_at ?? null,
        nextScheduledAt: scheduler?.next_scheduled_at ?? null,
        completedAt: scheduler?.completed_at ?? null,
        lastErrorCode: scheduler?.last_error_code ?? null,
      },
      restoreRequests: {
        status: 'CONNECTED',
        items: backupState.restoreRequests.map((request: any) => ({
          id: request.id,
          recoveryPointId: request.recovery_point_id,
          reason: request.reason,
          status: request.status,
          statusActorId: request.status_actor_id,
          statusChangedAt: request.status_changed_at,
          result: request.result,
          history: request.history,
          createdAt: request.created_at,
          updatedAt: request.updated_at,
        })),
        executionEnabled: false,
      },
    };
  }

  /**
   * Retorna resumo do dashboard para o Super Admin.
   * Agrega métricas existentes + contagem de alertas + backup.
   */
  async getDashboardSummary(): Promise<DashboardSummary> {
    this.logger.log('📊 Gerando Dashboard Summary');

    const [metrics, backup] = await Promise.all([
      this.getPlatformMetrics(),
      this.getBackupStatus(),
    ]);

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    // Excluir DEMO_INTERNAL de qualquer contagem de trial vencendo
    const trialExpirando7d = await this.tenantRepository
      .createQueryBuilder('t')
      .where('t.status = :status', { status: TenantStatus.TRIAL })
      .andWhere('t.lifecycle_type != :demo', { demo: LifecycleType.DEMO_INTERNAL })
      .andWhere('t.createdAt <= :cutoff', { cutoff: sevenDaysAgo })
      .getCount();

    let comAlertas = 0;
    const tenants = await this.tenantRepository.find({ select: ['id'] });
    for (const t of tenants) {
      const health = await this.getTenantHealth(t.id).catch(() => null);
      if (health && health.alerts.some((a) => a.severity === 'critical' || a.severity === 'warning')) {
        comAlertas++;
      }
    }

    return {
      tenants: {
        total: metrics.totalTenants,
        ativos: metrics.tenantsByStatus[TenantStatus.ATIVO] ?? 0,
        suspensos: metrics.tenantsByStatus[TenantStatus.SUSPENSO] ?? 0,
        trial: metrics.tenantsByStatus[TenantStatus.TRIAL] ?? 0,
        trialExpirando7d,
        comAlertas,
      },
      operacao: {
        pedidos24h: metrics.pedidos24h,
        comandasAbertas: metrics.comandasAbertas,
        mrr: metrics.mrr,
      },
      backup,
      infraStatus: {
        database: 'ok',
        tenantSecurityMode: process.env.TENANT_SECURITY_MODE ?? 'legacy',
      },
    };
  }

  /**
   * Estende o trial de um tenant por N dias a partir de hoje ou de trialEndsAt atual.
   * Só permitido para tenants com status TRIAL e lifecycleType NORMAL.
   */
  async extendTrial(
    tenantId: string,
    days: number,
    reason: string,
    actor?: { id: string; email: string; ip?: string; userAgent?: string },
  ): Promise<Tenant> {
    this.logger.log(`📅 Estendendo trial do tenant ${tenantId} por ${days} dias`);

    if (!days || days < 1 || days > 365) {
      throw new BadRequestException('Número de dias deve ser entre 1 e 365.');
    }

    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant não encontrado');

    if (tenant.lifecycleType === LifecycleType.DEMO_INTERNAL) {
      throw new ForbiddenException('Tenant Demo Interno não tem trial controlado.');
    }

    if (tenant.status !== TenantStatus.TRIAL) {
      throw new BadRequestException(`Tenant não está em TRIAL (status atual: ${tenant.status}).`);
    }

    const oldTrialEndsAt = tenant.trialEndsAt;
    const base = tenant.trialEndsAt && tenant.trialEndsAt > new Date()
      ? new Date(tenant.trialEndsAt)
      : new Date();
    base.setDate(base.getDate() + days);
    tenant.trialEndsAt = base;

    await this.tenantRepository.save(tenant);

    await this.auditService.log({
      action: AuditAction.TENANT_UPDATED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: { trialEndsAt: oldTrialEndsAt },
      newData: { trialEndsAt: tenant.trialEndsAt, days },
      description: `Trial do tenant ${tenant.slug} estendido por ${days} dias. Nova data: ${tenant.trialEndsAt.toISOString()}. Motivo: ${reason}`,
      reason,
      tenantId,
      funcionarioEmail: actor?.email,
      actorId: actor?.id,
      ipAddress: actor?.ip,
      userAgent: actor?.userAgent,
    });

    this.timeline.recordEvent({
      tenantId,
      type: 'tenant_updated',
      severity: 'info',
      title: `Trial estendido por ${days} dias`,
      description: reason,
      actorType: 'super_admin',
      actorId: actor?.id,
      actorEmail: actor?.email,
      metadata: { days, oldTrialEndsAt, newTrialEndsAt: tenant.trialEndsAt, reason },
    });

    this.logger.log(`✅ Trial do tenant ${tenant.slug} estendido até ${tenant.trialEndsAt.toISOString()}`);
    return tenant;
  }

  /**
   * Encerra o trial de um tenant manualmente → status INATIVO.
   * Útil quando o Super Admin decide encerrar o período gratuitamente sem conversão.
   */
  async endTrial(
    tenantId: string,
    reason: string,
    actor?: { id: string; email: string; ip?: string; userAgent?: string },
  ): Promise<Tenant> {
    this.logger.warn(`⛔ Encerrando trial manualmente do tenant ${tenantId}`);

    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant não encontrado');

    if (tenant.lifecycleType === LifecycleType.DEMO_INTERNAL) {
      throw new ForbiddenException('Tenant Demo Interno não pode ter trial encerrado.');
    }

    if (tenant.status !== TenantStatus.TRIAL) {
      throw new BadRequestException(`Tenant não está em TRIAL (status atual: ${tenant.status}).`);
    }

    const transition = applyTenantStatusTransition(tenant, TenantStatus.INATIVO);
    const now = new Date();
    tenant.deletedAt = now;
    (tenant.config as any) = {
      ...tenant.config,
      trialEndedManually: true,
      trialEndedAt: now.toISOString(),
    };

    await this.tenantRepository.save(tenant);

    await this.auditService.log({
      action: AuditAction.TENANT_UPDATED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: { status: transition.previousStatus, trialEndsAt: transition.previousTrialEndsAt },
      newData: { status: TenantStatus.INATIVO, trialEndedManually: true, trialEndDateCleared: transition.trialEndDateCleared },
      description: `Trial do tenant ${tenant.slug} encerrado manualmente. Motivo: ${reason}`,
      reason,
      tenantId,
      funcionarioEmail: actor?.email,
      actorId: actor?.id,
      ipAddress: actor?.ip,
      userAgent: actor?.userAgent,
    });

    this.timeline.recordEvent({
      tenantId,
      type: 'tenant_updated',
      severity: 'warning',
      title: 'Trial encerrado manualmente',
      description: reason,
      actorType: 'super_admin',
      actorId: actor?.id,
      actorEmail: actor?.email,
      metadata: { reason, trialEndedAt: now.toISOString(), previousTrialEndsAt: transition.previousTrialEndsAt, trialEndDateCleared: transition.trialEndDateCleared },
    });

    this.logger.warn(`✅ Trial do tenant ${tenant.slug} encerrado manualmente`);
    return tenant;
  }

  /**
   * Suspende um tenant explicitamente por trial vencido (suspensão manual por vencimento).
   * Usa a mesma coluna suspension_reason com valor padronizado 'TRIAL_EXPIRED'.
   * Só permitido para tenants TRIAL com trialEndsAt no passado.
   */
  async suspendByTrial(
    tenantId: string,
    reason: string,
    actor?: { id: string; email: string; ip?: string; userAgent?: string },
  ): Promise<Tenant> {
    this.logger.warn(`🔒 Suspendendo tenant ${tenantId} por trial vencido`);

    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant não encontrado');

    if (tenant.lifecycleType === LifecycleType.DEMO_INTERNAL) {
      throw new ForbiddenException('Tenant Demo Interno não pode ser suspenso.');
    }

    if (tenant.status !== TenantStatus.TRIAL) {
      throw new BadRequestException(`Tenant não está em TRIAL (status atual: ${tenant.status}).`);
    }

    const now = new Date();
    if (tenant.trialEndsAt && tenant.trialEndsAt > now) {
      throw new BadRequestException(
        `Trial ainda não venceu. Vence em ${tenant.trialEndsAt.toISOString()}.`,
      );
    }

    const transition = applyTenantStatusTransition(tenant, TenantStatus.SUSPENSO);
    tenant.suspendedAt = now;
    tenant.suspensionReason = `TRIAL_EXPIRED: ${reason}`;
    (tenant.config as any) = {
      ...tenant.config,
      suspensionReason: `TRIAL_EXPIRED: ${reason}`,
      suspendedAt: now.toISOString(),
      suspendedByTrialExpiration: true,
    };

    await this.tenantRepository.save(tenant);

    await this.auditService.log({
      action: AuditAction.TENANT_SUSPENDED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: { status: transition.previousStatus, trialEndsAt: transition.previousTrialEndsAt },
      newData: { status: TenantStatus.SUSPENSO, suspensionReason: 'TRIAL_EXPIRED', trialEndDateCleared: transition.trialEndDateCleared },
      description: `Tenant ${tenant.slug} suspenso por trial vencido. Motivo: ${reason}`,
      reason,
      tenantId,
      funcionarioEmail: actor?.email,
      actorId: actor?.id,
      ipAddress: actor?.ip,
      userAgent: actor?.userAgent,
    });

    this.timeline.recordEvent({
      tenantId,
      type: 'tenant_suspended',
      severity: 'warning',
      title: 'Suspenso por trial vencido',
      description: reason,
      actorType: 'super_admin',
      actorId: actor?.id,
      actorEmail: actor?.email,
      metadata: { reason, suspendedByTrialExpiration: true, previousTrialEndsAt: transition.previousTrialEndsAt, trialEndDateCleared: transition.trialEndDateCleared },
    });

    this.logger.warn(`✅ Tenant ${tenant.slug} suspenso por trial vencido`);
    return tenant;
  }

  /**
   * Retorna métricas de trial para os cards do painel Pagamentos SaaS.
   * Exclui DEMO_INTERNAL de todas as contagens.
   */
  async getTrialMetrics(): Promise<TrialMetrics> {
    const now = new Date();

    const [trialsAtivos, trialsVencidos, suspensosPorTrial, demosInternos] = await Promise.all([
      // Trials ativos: TRIAL + trial não vencido + NORMAL
      this.tenantRepository
        .createQueryBuilder('t')
        .where('t.status = :status', { status: TenantStatus.TRIAL })
        .andWhere('t.lifecycle_type = :normal', { normal: LifecycleType.NORMAL })
        .andWhere('(t.trial_ends_at IS NULL OR t.trial_ends_at > :now)', { now })
        .getCount(),

      // Trials vencidos: TRIAL + trial vencido + NORMAL
      this.tenantRepository
        .createQueryBuilder('t')
        .where('t.status = :status', { status: TenantStatus.TRIAL })
        .andWhere('t.lifecycle_type = :normal', { normal: LifecycleType.NORMAL })
        .andWhere('t.trial_ends_at IS NOT NULL')
        .andWhere('t.trial_ends_at <= :now', { now })
        .getCount(),

      // Suspensos por trial: SUSPENSO + suspension_reason LIKE 'TRIAL_EXPIRED%'
      this.tenantRepository
        .createQueryBuilder('t')
        .where('t.status = :status', { status: TenantStatus.SUSPENSO })
        .andWhere('t.lifecycle_type = :normal', { normal: LifecycleType.NORMAL })
        .andWhere("t.suspension_reason LIKE 'TRIAL_EXPIRED%'")
        .getCount(),

      // Demos internos: qualquer status com DEMO_INTERNAL
      this.tenantRepository
        .createQueryBuilder('t')
        .where('t.lifecycle_type = :demo', { demo: LifecycleType.DEMO_INTERNAL })
        .getCount(),
    ]);

    return { trialsAtivos, trialsVencidos, suspensosPorTrial, demosInternos };
  }

  /**
   * Marca um tenant como DEMO_INTERNAL (protegido contra suspend/delete automático).
   * Define billing_enabled=false, auto_suspend_enabled=false, auto_delete_enabled=false.
   */
  async markAsDemo(
    tenantId: string,
    reason: string,
    actor?: { id: string; email: string; ip?: string; userAgent?: string },
  ): Promise<Tenant> {
    this.logger.log(`🔒 Marcando tenant ${tenantId} como DEMO_INTERNAL`);

    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant não encontrado');

    if (tenant.lifecycleType === LifecycleType.DEMO_INTERNAL) {
      throw new BadRequestException('Tenant já está marcado como DEMO_INTERNAL.');
    }

    const oldLifecycle = tenant.lifecycleType;
    const transition = applyTenantStatusTransition(
      tenant,
      tenant.status === TenantStatus.TRIAL ? TenantStatus.ATIVO : tenant.status,
    );
    tenant.lifecycleType = LifecycleType.DEMO_INTERNAL;
    tenant.billingEnabled = false;
    tenant.autoSuspendEnabled = false;
    tenant.autoDeleteEnabled = false;

    await this.tenantRepository.save(tenant);

    await this.auditService.log({
      action: AuditAction.TENANT_UPDATED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: { lifecycleType: oldLifecycle, status: transition.previousStatus, trialEndsAt: transition.previousTrialEndsAt },
      newData: { lifecycleType: LifecycleType.DEMO_INTERNAL, status: tenant.status, billingEnabled: false, autoSuspendEnabled: false, autoDeleteEnabled: false, trialEndDateCleared: transition.trialEndDateCleared },
      description: `Tenant ${tenant.slug} marcado como DEMO_INTERNAL. Motivo: ${reason}`,
      reason,
      tenantId,
      funcionarioEmail: actor?.email,
      actorId: actor?.id,
      ipAddress: actor?.ip,
      userAgent: actor?.userAgent,
    });

    this.timeline.recordEvent({
      tenantId,
      type: 'tenant_updated',
      severity: 'info',
      title: 'Tenant marcado como Demo Interno',
      description: reason,
      actorType: 'super_admin',
      actorId: actor?.id,
      actorEmail: actor?.email,
      metadata: { lifecycleType: LifecycleType.DEMO_INTERNAL, status: tenant.status, billingEnabled: false, reason, previousTrialEndsAt: transition.previousTrialEndsAt, trialEndDateCleared: transition.trialEndDateCleared },
    });

    this.logger.log(`✅ Tenant ${tenant.slug} marcado como DEMO_INTERNAL`);
    return tenant;
  }

  /**
   * Remove a proteção DEMO_INTERNAL de um tenant, tornando-o NORMAL novamente.
   * Restaura billing_enabled=true, auto_suspend_enabled=true (auto_delete permanece false).
   */
  async unmarkAsDemo(
    tenantId: string,
    reason: string,
    actor?: { id: string; email: string; ip?: string; userAgent?: string },
  ): Promise<Tenant> {
    this.logger.log(`🔓 Removendo proteção DEMO_INTERNAL do tenant ${tenantId}`);

    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant não encontrado');

    if (tenant.lifecycleType !== LifecycleType.DEMO_INTERNAL) {
      throw new BadRequestException('Tenant não está marcado como DEMO_INTERNAL.');
    }

    const oldLifecycle = tenant.lifecycleType;
    const transition = applyTenantStatusTransition(tenant, tenant.status);
    tenant.lifecycleType = LifecycleType.NORMAL;
    tenant.billingEnabled = true;
    tenant.autoSuspendEnabled = true;

    await this.tenantRepository.save(tenant);

    await this.auditService.log({
      action: AuditAction.TENANT_UPDATED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: { lifecycleType: oldLifecycle, trialEndsAt: transition.previousTrialEndsAt },
      newData: { lifecycleType: LifecycleType.NORMAL, billingEnabled: true, autoSuspendEnabled: true, trialEndDateCleared: transition.trialEndDateCleared },
      description: `Tenant ${tenant.slug} removido de DEMO_INTERNAL → NORMAL. Motivo: ${reason}`,
      reason,
      tenantId,
      funcionarioEmail: actor?.email,
      actorId: actor?.id,
      ipAddress: actor?.ip,
      userAgent: actor?.userAgent,
    });

    this.timeline.recordEvent({
      tenantId,
      type: 'tenant_updated',
      severity: 'warning',
      title: 'Proteção Demo Interno removida',
      description: reason,
      actorType: 'super_admin',
      actorId: actor?.id,
      actorEmail: actor?.email,
      metadata: { lifecycleType: LifecycleType.NORMAL, billingEnabled: true, reason, previousTrialEndsAt: transition.previousTrialEndsAt, trialEndDateCleared: transition.trialEndDateCleared },
    });

    this.logger.log(`✅ Tenant ${tenant.slug} voltou para lifecycle NORMAL`);
    return tenant;
  }

  /**
   * Obtém dados da empresa de um tenant
   */
  async getEmpresaByTenantId(tenantId: string): Promise<Empresa | null> {
    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant não encontrado');

    const empresa = await this.empresaRepository.findOne({
      where: { slug: tenant.slug },
    });
    return empresa || null;
  }

  /**
   * Atualiza dados da empresa de um tenant
   */
  async updateEmpresaByTenantId(
    tenantId: string,
    data: {
      nomeFantasia?: string;
      razaoSocial?: string;
      cnpj?: string;
      telefone?: string;
      email?: string;
      endereco?: string;
    },
    reason?: string,
    actor?: { id: string; email: string; ip?: string; userAgent?: string },
  ): Promise<Empresa> {
    this.logger.log(`✏️ Atualizando empresa do tenant ${tenantId}`);

    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant não encontrado');

    const empresa = await this.empresaRepository.findOne({ where: { slug: tenant.slug } });
    if (!empresa) throw new NotFoundException('Empresa não encontrada para este tenant');

    const oldData = {
      nomeFantasia: empresa.nomeFantasia,
      razaoSocial: empresa.razaoSocial,
      cnpj: empresa.cnpj,
      telefone: empresa.telefone,
      email: empresa.email,
      endereco: empresa.endereco,
    };

    if (data.nomeFantasia !== undefined) empresa.nomeFantasia = data.nomeFantasia;
    if (data.razaoSocial !== undefined) empresa.razaoSocial = data.razaoSocial;
    if (data.cnpj !== undefined) empresa.cnpj = data.cnpj;
    if (data.telefone !== undefined) empresa.telefone = data.telefone;
    if (data.email !== undefined) empresa.email = data.email;
    if (data.endereco !== undefined) empresa.endereco = data.endereco;

    await this.empresaRepository.save(empresa);

    await this.auditService.log({
      action: AuditAction.EMPRESA_UPDATED,
      entityName: 'Empresa',
      entityId: empresa.id,
      oldData,
      newData: data,
      description: `Empresa do tenant ${tenant.slug} atualizada.${reason ? ` Motivo: ${reason}` : ''}`,
      reason,
      tenantId,
      funcionarioEmail: actor?.email,
      actorId: actor?.id,
      ipAddress: actor?.ip,
      userAgent: actor?.userAgent,
    });

    this.logger.log(`✅ Empresa do tenant ${tenant.slug} atualizada`);
    return empresa;
  }
}
