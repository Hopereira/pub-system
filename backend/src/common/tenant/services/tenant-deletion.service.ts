import { Injectable, Logger, ForbiddenException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { Tenant, TenantStatus, LifecycleType } from '../entities/tenant.entity';
import { Funcionario } from '../../../modulos/funcionario/entities/funcionario.entity';
import { Subscription, SubscriptionStatus } from '../../../modulos/payment/entities/subscription.entity';
import { AuditService } from '../../../modulos/audit/audit.service';
import { AuditAction } from '../../../modulos/audit/entities/audit-log.entity';
import { TenantTimelineService } from '../../../modulos/tenant-timeline/tenant-timeline.service';

export interface DeletionReportItem {
  table: string;
  count: number;
  sample?: string[];
}

export interface DeletionReport {
  tenantId: string;
  tenantSlug: string;
  tenantNome: string;
  scheduledDeletionAt: Date | null;
  suspendedAt: Date | null;
  dryRun: boolean;
  blocked: boolean;
  blockReason?: string;
  items: DeletionReportItem[];
  totalRows: number;
  generatedAt: Date;
}

@Injectable()
export class TenantDeletionService {
  private readonly logger = new Logger(TenantDeletionService.name);

  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepository: Repository<Tenant>,
    @InjectRepository(Funcionario)
    private readonly funcionarioRepository: Repository<Funcionario>,
    @InjectRepository(Subscription)
    private readonly subscriptionRepository: Repository<Subscription>,
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly timeline: TenantTimelineService,
  ) {}

  /**
   * Gera relatório do que seria (ou foi) excluído.
   * Com dryRun=true, nenhuma alteração é feita no banco.
   */
  async generateDeletionReport(tenantId: string, dryRun = true): Promise<DeletionReport> {
    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new BadRequestException(`Tenant ${tenantId} não encontrado`);
    }

    const blockResult = await this.checkDeletionBlockers(tenant);

    const items: DeletionReportItem[] = [];
    let totalRows = 0;

    const tables: { table: string; column: string }[] = [
      { table: 'funcionarios', column: 'tenant_id' },
      { table: 'comandas', column: 'tenant_id' },
      { table: 'pedidos', column: 'tenant_id' },
      { table: 'itens_pedido', column: 'tenant_id' },
      { table: 'produtos', column: 'tenant_id' },
      { table: 'mesas', column: 'tenant_id' },
      { table: 'ambientes', column: 'tenant_id' },
      { table: 'clientes', column: 'tenant_id' },
      { table: 'empresas', column: 'tenant_id' },
      { table: 'eventos', column: 'tenant_id' },
      { table: 'paginas_evento', column: 'tenant_id' },
      { table: 'subscriptions', column: '"tenantId"' },
      { table: 'payment_transactions', column: '"tenantId"' },
      { table: 'tenant_timeline_events', column: '"tenantId"' },
    ];

    for (const { table, column } of tables) {
      try {
        const result = await this.dataSource.query(
          `SELECT COUNT(*)::int AS count FROM "${table}" WHERE ${column} = $1`,
          [tenantId],
        );
        const count = result[0]?.count ?? 0;
        items.push({ table, count });
        totalRows += count;
      } catch {
        items.push({ table, count: -1, sample: ['tabela não encontrada ou sem acesso'] });
      }
    }

    return {
      tenantId,
      tenantSlug: tenant.slug,
      tenantNome: tenant.nome,
      scheduledDeletionAt: tenant.scheduledDeletionAt,
      suspendedAt: tenant.suspendedAt,
      dryRun,
      blocked: blockResult.blocked,
      blockReason: blockResult.reason,
      items,
      totalRows,
      generatedAt: new Date(),
    };
  }

  /**
   * Executa hard delete controlado do tenant.
   * Requer confirmationToken = slug do tenant (confirmação forte).
   * Jamais executa se qualquer bloqueio estiver ativo.
   */
  async executeHardDelete(
    tenantId: string,
    confirmationToken: string,
    actor: { id: string; email: string; ip?: string; userAgent?: string },
  ): Promise<DeletionReport> {
    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new BadRequestException(`Tenant ${tenantId} não encontrado`);
    }

    if (confirmationToken !== tenant.slug) {
      throw new ForbiddenException(
        `Token de confirmação inválido. Para confirmar a exclusão, informe o slug exato do tenant: "${tenant.slug}"`,
      );
    }

    const blockResult = await this.checkDeletionBlockers(tenant);
    if (blockResult.blocked) {
      throw new ForbiddenException(`Exclusão bloqueada: ${blockResult.reason}`);
    }

    this.logger.warn(`🗑️ Iniciando hard delete do tenant ${tenant.slug} (${tenantId}) por ${actor.email}`);

    const report = await this.generateDeletionReport(tenantId, false);

    await this.auditService.log({
      action: AuditAction.TENANT_UPDATED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: { status: tenant.status, slug: tenant.slug },
      newData: { deletedAt: new Date() },
      description: `HARD DELETE iniciado para tenant ${tenant.slug}. Total de ${report.totalRows} registros a remover.`,
      reason: 'Hard delete manual via Super Admin — Sprint 5',
      tenantId,
      actorId: actor.id,
      funcionarioEmail: actor.email,
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    });

    this.timeline.recordEvent({
      tenantId,
      type: 'tenant_hard_deleted',
      severity: 'critical',
      title: 'Hard delete executado',
      description: `${report.totalRows} registros removidos pelo super admin ${actor.email}`,
      actorType: 'super_admin',
      actorId: actor.id,
      actorEmail: actor.email,
      metadata: { items: report.items, totalRows: report.totalRows },
    });

    await this.dataSource.transaction(async (manager) => {
      const tables = [
        { table: 'itens_pedido', column: 'tenant_id' },
        { table: 'pedidos', column: 'tenant_id' },
        { table: 'comandas', column: 'tenant_id' },
        { table: 'paginas_evento', column: 'tenant_id' },
        { table: 'eventos', column: 'tenant_id' },
        { table: 'produtos', column: 'tenant_id' },
        { table: 'mesas', column: 'tenant_id' },
        { table: 'ambientes', column: 'tenant_id' },
        { table: 'clientes', column: 'tenant_id' },
        { table: 'funcionarios', column: 'tenant_id' },
        { table: 'empresas', column: 'tenant_id' },
        { table: 'subscriptions', column: '"tenantId"' },
        { table: 'payment_transactions', column: '"tenantId"' },
      ];

      for (const { table, column } of tables) {
        try {
          await manager.query(
            `DELETE FROM "${table}" WHERE ${column} = $1`,
            [tenantId],
          );
        } catch (err) {
          this.logger.warn(`⚠️ Tabela ${table} ignorada durante delete: ${(err as Error).message}`);
        }
      }

      tenant.deletedAt = new Date();
      tenant.status = TenantStatus.INATIVO;
      tenant.slug = `__deleted__${tenant.slug}__${Date.now()}`;
      await manager.save(Tenant, tenant);
    });

    this.logger.warn(`✅ Hard delete concluído para tenant ${tenantId}`);
    return { ...report, dryRun: false };
  }

  /**
   * Verifica todos os bloqueadores de exclusão.
   * Retorna { blocked: true, reason } se algum bloqueio estiver ativo.
   */
  private async checkDeletionBlockers(tenant: Tenant): Promise<{ blocked: boolean; reason?: string }> {
    if (tenant.lifecycleType === LifecycleType.DEMO_INTERNAL) {
      return { blocked: true, reason: 'Tenant é DEMO_INTERNAL — protegido contra exclusão automática e manual.' };
    }

    if (tenant.status === TenantStatus.ATIVO) {
      return { blocked: true, reason: 'Tenant está ATIVO. Suspenda a conta antes de excluir.' };
    }

    if (tenant.status === TenantStatus.TRIAL) {
      return { blocked: true, reason: 'Tenant está em TRIAL. Encerre o trial antes de excluir.' };
    }

    const activeSubscription = await this.subscriptionRepository.findOne({
      where: { tenantId: tenant.id, status: SubscriptionStatus.ACTIVE },
    });
    if (activeSubscription) {
      return { blocked: true, reason: 'Tenant possui assinatura ativa. Cancele a assinatura antes de excluir.' };
    }

    if (!tenant.scheduledDeletionAt) {
      return {
        blocked: true,
        reason: 'Tenant não possui scheduledDeletionAt definido. A exclusão só é permitida após o aviso formal de exclusão futura.',
      };
    }

    const now = new Date();
    if (tenant.scheduledDeletionAt > now) {
      const diasRestantes = Math.ceil(
        (tenant.scheduledDeletionAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24),
      );
      return {
        blocked: true,
        reason: `A data de exclusão programada ainda não chegou. Faltam ${diasRestantes} dias (${tenant.scheduledDeletionAt.toLocaleDateString('pt-BR')}).`,
      };
    }

    return { blocked: false };
  }
}
