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

export const HARD_DELETE_CONFIRM_TEXT_FULL = 'EXCLUIR DEFINITIVAMENTE';

export interface HardDeleteParams {
  confirmationToken: string;
  confirmText: string;
  reason: string;
  actor: { id: string; email: string; ip?: string; userAgent?: string };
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
   *
   * Camadas de segurança:
   * 1. Feature flag SUPER_ADMIN_HARD_DELETE_ENABLED === 'true'
   * 2. reason obrigatório ≥ 10 chars e ≤ 500 chars
   * 3. confirmationToken deve ser o slug EXATO do tenant
   * 4. confirmText deve ser exatamente 'EXCLUIR DEFINITIVAMENTE'
   * 5. Tenant deve estar explicitamente na allowlist SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS
   * 6. Tenant não pode ser DEMO_INTERNAL, ATIVO, TRIAL, ter assinatura ativa
   *    ou scheduledDeletionAt no futuro
   * 7. Audit log BEFORE (TENANT_HARD_DELETE_REQUESTED) — se falhar, aborta
   * 8. Snapshot de metadados antes da deleção (sem dados pessoais)
   * 9. Timeline pre e post-delete
   * 10. Audit log AFTER (TENANT_HARD_DELETED) — best-effort
   * 11. Em caso de erro na deleção: audit TENANT_HARD_DELETE_FAILED
   */
  async executeHardDelete(
    tenantId: string,
    params: HardDeleteParams,
  ): Promise<DeletionReport> {
    const { confirmationToken, confirmText, reason, actor } = params;

    // 1. Feature flag obrigatória
    if (process.env.SUPER_ADMIN_HARD_DELETE_ENABLED !== 'true') {
      throw new ForbiddenException('Hard delete está desabilitado neste ambiente. Ative SUPER_ADMIN_HARD_DELETE_ENABLED=true para continuar.');
    }

    // 2. Validação do reason (mín 10, máx 500)
    if (typeof reason !== 'string' || reason.trim().length < 10) {
      throw new BadRequestException('O campo "reason" é obrigatório e deve ter no mínimo 10 caracteres.');
    }
    if (reason.trim().length > 500) {
      throw new BadRequestException('O campo "reason" não pode ultrapassar 500 caracteres.');
    }
    const safeReason = reason.trim();

    // 3. Texto de confirmação exato
    if (confirmText !== HARD_DELETE_CONFIRM_TEXT_FULL) {
      throw new BadRequestException(`Texto de confirmação inválido. Digite exatamente: ${HARD_DELETE_CONFIRM_TEXT_FULL}`);
    }

    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new BadRequestException(`Tenant ${tenantId} não encontrado`);
    }

    // 4. Slug de confirmação
    if (confirmationToken !== tenant.slug) {
      throw new ForbiddenException(
        `Slug de confirmação inválido. Para confirmar, informe o slug exato: "${tenant.slug}"`,
      );
    }

    // 5. Allowlist obrigatória por tenant
    const allowlistResult = this.checkHardDeleteAllowlist(tenant);
    if (allowlistResult.blocked) {
      this.recordHardDeleteBlocked({
        tenant,
        tenantId,
        blockReason: allowlistResult.reason,
        safeReason,
        actor,
      });

      throw new ForbiddenException(`Exclusão bloqueada: ${allowlistResult.reason}`);
    }

    // 6. Bloqueadores de negócio
    const blockResult = await this.checkDeletionBlockers(tenant);
    if (blockResult.blocked) {
      this.recordHardDeleteBlocked({
        tenant,
        tenantId,
        blockReason: blockResult.reason,
        safeReason,
        actor,
      });

      throw new ForbiddenException(`Exclusão bloqueada: ${blockResult.reason}`);
    }

    // 6. Snapshot seguro antes da deleção (sem dados pessoais)
    const report = await this.generateDeletionReport(tenantId, true);
    const tenantSnapshot = {
      id: tenant.id,
      nome: tenant.nome,
      slug: tenant.slug,
      plano: tenant.plano,
      status: tenant.status,
      lifecycleType: tenant.lifecycleType,
      createdAt: tenant.createdAt,
      scheduledDeletionAt: tenant.scheduledDeletionAt,
      totalRows: report.totalRows,
      itemCounts: report.items.reduce((acc, item) => ({ ...acc, [item.table]: item.count }), {} as Record<string, number>),
    };

    // 7. Audit log PRÉ-DELEÇÃO — obrigatório; se falhar, aborta
    await this.auditService.log({
      action: AuditAction.TENANT_HARD_DELETE_REQUESTED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: tenantSnapshot,
      description: `Hard delete SOLICITADO para tenant ${tenant.slug}. Total: ${report.totalRows} registros. Motivo: ${safeReason}`,
      reason: safeReason,
      tenantId,
      actorId: actor.id,
      funcionarioEmail: actor.email,
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    });

    // 8. Timeline pré-delete
    this.timeline.recordEvent({
      tenantId,
      type: 'tenant_hard_delete_requested',
      severity: 'critical',
      title: 'Hard delete solicitado',
      description: `Hard delete iniciado por ${actor.email}. ${report.totalRows} registros a remover.`,
      actorType: 'super_admin',
      actorId: actor.id,
      actorEmail: actor.email,
      metadata: { totalRows: report.totalRows, reason: safeReason },
    });

    this.logger.warn(`🔴 Iniciando hard delete do tenant ${tenant.slug} (${tenantId}) por ${actor.email}`);

    // 9. Execução da deleção
    try {
      await this.dataSource.transaction(async (manager) => {
        const tables: Array<{ table: string; column: string; indirect?: { via: string; joinColumn: string } }> = [
          { table: 'retiradas_itens', column: 'item_pedido_id', indirect: { via: 'itens_pedido', joinColumn: 'tenant_id' } },
          { table: 'itens_pedido', column: 'tenant_id' },
          { table: 'pedidos', column: 'tenant_id' },
          { table: 'comanda_agregados', column: 'comanda_id', indirect: { via: 'comandas', joinColumn: 'tenant_id' } },
          { table: 'avaliacoes', column: 'tenant_id' },
          { table: 'comandas', column: 'tenant_id' },
          { table: 'mesas', column: 'ambiente_id', indirect: { via: 'ambientes', joinColumn: 'tenant_id' } },
          { table: 'produtos', column: 'tenant_id' },
          { table: 'pontos_entrega', column: 'tenant_id' },
          { table: 'ambientes', column: 'tenant_id' },
          { table: 'clientes', column: 'tenant_id' },
          { table: 'turnos', column: 'tenant_id' },
          { table: 'funcionarios', column: 'tenant_id' },
          { table: 'empresas', column: 'tenant_id' },
          { table: 'subscriptions', column: '"tenantId"' },
          { table: 'payment_transactions', column: '"tenantId"' },
          { table: 'tenant_timeline_events', column: '"tenantId"' },
        ];

        for (const entry of tables) {
          try {
            if (entry.indirect) {
              await manager.query(
                `DELETE FROM "${entry.table}" WHERE ${entry.column} IN (SELECT id FROM "${entry.indirect.via}" WHERE ${entry.indirect.joinColumn} = $1)`,
                [tenantId],
              );
            } else {
              await manager.query(
                `DELETE FROM "${entry.table}" WHERE ${entry.column} = $1`,
                [tenantId],
              );
            }
          } catch (err) {
            this.logger.warn(`⚠️ Tabela ${entry.table} ignorada durante delete: ${(err as Error).message}`);
          }
        }

        await manager.delete(Tenant, { id: tenantId });
      });
    } catch (err) {
      const errorMsg = (err as Error).message ?? 'Erro desconhecido';
      this.logger.error(`❌ Hard delete FALHOU para tenant ${tenant.slug}: ${errorMsg}`);

      // Audit de falha (best-effort)
      this.auditService.log({
        action: AuditAction.TENANT_HARD_DELETE_FAILED,
        entityName: 'Tenant',
        entityId: tenantId,
        oldData: tenantSnapshot,
        description: `Hard delete FALHOU para tenant ${tenant.slug}. Dados podem estar parcialmente removidos.`,
        reason: safeReason,
        tenantId,
        actorId: actor.id,
        funcionarioEmail: actor.email,
        ipAddress: actor.ip,
        userAgent: actor.userAgent,
      }).catch(() => {});

      throw new Error('Falha durante a exclusão do tenant. Verifique o log de auditoria e o estado do banco.');
    }

    this.logger.warn(`✅ Hard delete CONCLUÍDO para tenant ${tenant.slug} (${tenantId})`);

    // 10. Audit log PÓS-DELEÇÃO (best-effort)
    this.auditService.log({
      action: AuditAction.TENANT_HARD_DELETED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: tenantSnapshot,
      newData: { deletedAt: new Date(), totalRowsRemoved: report.totalRows },
      description: `Hard delete CONCLUÍDO para tenant ${tenant.slug}. ${report.totalRows} registros removidos.`,
      reason: safeReason,
      tenantId,
      actorId: actor.id,
      funcionarioEmail: actor.email,
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    }).catch(() => {});

    // 11. Timeline pós-delete (best-effort)
    this.timeline.recordEvent({
      tenantId,
      type: 'tenant_hard_delete_completed',
      severity: 'critical',
      title: 'Hard delete concluído',
      description: `Tenant removido permanentemente. ${report.totalRows} registros excluídos.`,
      actorType: 'super_admin',
      actorId: actor.id,
      actorEmail: actor.email,
      metadata: { totalRows: report.totalRows, itemCounts: tenantSnapshot.itemCounts },
    });

    return { ...report, dryRun: false, blocked: false };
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

  private checkHardDeleteAllowlist(tenant: Tenant): { blocked: boolean; reason?: string } {
    const entries = (process.env.SUPER_ADMIN_HARD_DELETE_ALLOWED_TENANTS ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);

    if (!entries.includes(tenant.id) && !entries.includes(tenant.slug)) {
      return {
        blocked: true,
        reason: 'HARD_DELETE_TENANT_NOT_ALLOWLISTED',
      };
    }

    return { blocked: false };
  }

  private recordHardDeleteBlocked(params: {
    tenant: Tenant;
    tenantId: string;
    blockReason?: string;
    safeReason: string;
    actor: HardDeleteParams['actor'];
  }): void {
    const { tenant, tenantId, blockReason, safeReason, actor } = params;

    // Audit de bloqueio (best-effort)
    this.auditService.log({
      action: AuditAction.TENANT_HARD_DELETE_BLOCKED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: { status: tenant.status, lifecycleType: tenant.lifecycleType, slug: tenant.slug },
      description: `Hard delete BLOQUEADO para tenant ${tenant.slug}. Motivo: ${blockReason}`,
      reason: safeReason,
      tenantId,
      actorId: actor.id,
      funcionarioEmail: actor.email,
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    }).catch(() => {});

    this.timeline.recordEvent({
      tenantId,
      type: 'tenant_hard_delete_requested',
      severity: 'error',
      title: 'Hard delete bloqueado',
      description: `Tentativa de hard delete bloqueada. Motivo: ${blockReason}`,
      actorType: 'super_admin',
      actorId: actor.id,
      actorEmail: actor.email,
      metadata: { blockReason },
    });
  }
}
