import { Injectable, Logger, ForbiddenException, BadRequestException, ConflictException, HttpException, Inject, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { Tenant, TenantStatus, LifecycleType } from '../entities/tenant.entity';
import { Funcionario } from '../../../modulos/funcionario/entities/funcionario.entity';
import { Subscription, SubscriptionStatus } from '../../../modulos/payment/entities/subscription.entity';
import { AuditService } from '../../../modulos/audit/audit.service';
import { AuditAction } from '../../../modulos/audit/entities/audit-log.entity';
import { TenantTimelineService } from '../../../modulos/tenant-timeline/tenant-timeline.service';
import { GcsStorageService, TenantStorageReport } from '../../../shared/storage/gcs-storage.service';
import { TenantHardDeleteAuthorizationService } from './tenant-hard-delete-authorization.service';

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
  storage: TenantStorageReport & { blockedUnsafeObjects: string[] };
  generatedAt: Date;
}

export const HARD_DELETE_CONFIRM_TEXT_FULL = 'EXCLUIR DEFINITIVAMENTE';
export const HARD_DELETE_KILL_SWITCH_REASON = 'HARD_DELETE_KILL_SWITCH_ACTIVE';

export function isHardDeleteKillSwitchActive(): boolean {
  return process.env.SUPER_ADMIN_HARD_DELETE_KILL_SWITCH === 'true';
}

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
    private readonly gcsStorage: GcsStorageService,
    @Inject(forwardRef(() => TenantHardDeleteAuthorizationService))
    private readonly hardDeleteAuthorizationService: TenantHardDeleteAuthorizationService,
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

    const tables: Array<{ table: string; column: string; indirect?: { via: string; joinColumn: string } }> = [
      { table: 'refresh_tokens', column: 'tenant_id' },
      { table: 'password_resets', column: 'funcionario_id', indirect: { via: 'funcionarios', joinColumn: 'tenant_id' } },
      { table: 'movimentacoes_caixa', column: 'tenant_id' },
      { table: 'sangrias', column: 'tenant_id' },
      { table: 'fechamentos_caixa', column: 'tenant_id' },
      { table: 'aberturas_caixa', column: 'tenant_id' },
      { table: 'medalhas_garcons', column: 'tenant_id' },
      { table: 'medalhas', column: 'tenant_id' },
      { table: 'turnos_funcionario', column: 'tenant_id' },
      { table: 'retiradas_itens', column: 'tenant_id' },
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
      { table: 'tenant_timeline_events', column: 'tenant_id' },
      { table: 'support_attachments', column: 'tenant_id' },
      { table: 'support_ticket_comments', column: 'ticket_id', indirect: { via: 'support_tickets', joinColumn: 'tenant_id' } },
      { table: 'support_ticket_events', column: 'ticket_id', indirect: { via: 'support_tickets', joinColumn: 'tenant_id' } },
      { table: 'support_tickets', column: 'tenant_id' },
    ];

    for (const { table, column, indirect } of tables) {
      try {
        const result = indirect
          ? await this.dataSource.query(
              `SELECT COUNT(*)::int AS count FROM "${table}" WHERE ${column} IN (SELECT id FROM "${indirect.via}" WHERE ${indirect.joinColumn} = $1)`,
              [tenantId],
            )
          : await this.dataSource.query(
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

    const storage = await this.generateStorageDeletionReport(tenantId);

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
      storage,
      generatedAt: new Date(),
    };
  }

  /**
   * Executa hard delete controlado do tenant.
   *
   * Camadas de segurança:
   * 1. Kill switch SUPER_ADMIN_HARD_DELETE_KILL_SWITCH !== 'true'
   * 2. reason obrigatório ≥ 10 chars e ≤ 500 chars
   * 3. confirmationToken deve ser o slug EXATO do tenant
   * 4. confirmText deve ser exatamente 'EXCLUIR DEFINITIVAMENTE'
   * 5. Tenant não pode ser DEMO_INTERNAL, ATIVO, TRIAL, ter assinatura ativa
   *    ou scheduledDeletionAt no futuro
   * 6. Audit log BEFORE (TENANT_HARD_DELETE_REQUESTED) — se falhar, aborta
   * 7. Snapshot de metadados antes da deleção (sem dados pessoais)
   * 8. Timeline pre e post-delete
   * 9. Audit log AFTER (TENANT_HARD_DELETED) — best-effort
   * 10. Em caso de erro na deleção: audit TENANT_HARD_DELETE_FAILED
   */
  async executeHardDelete(
    tenantId: string,
    params: HardDeleteParams,
  ): Promise<DeletionReport> {
    const { confirmationToken, confirmText, reason, actor } = params;

    // 1. Kill switch operacional de emergência
    if (isHardDeleteKillSwitchActive()) {
      throw new ForbiddenException('Hard delete está bloqueado pelo kill switch operacional. HARD_DELETE_KILL_SWITCH_ACTIVE');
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

    // 5. Bloqueadores de negócio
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

    try {
      await this.hardDeleteAuthorizationService.assertActiveAuthorizationForHardDelete(tenantId);
    } catch (err) {
      const blockReason = (err as Error).message || 'HARD_DELETE_AUTHORIZATION_REQUIRED';
      this.recordHardDeleteBlocked({
        tenant,
        tenantId,
        blockReason,
        safeReason,
        actor,
      });
      throw err;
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
      storage: report.storage,
      itemCounts: report.items.reduce((acc, item) => ({ ...acc, [item.table]: item.count }), {} as Record<string, number>),
    };

    // 7. Audit log PRÉ-DELEÇÃO — obrigatório; se falhar, aborta
    // tenantId OMITIDO para sobreviver ao CASCADE quando o tenant for removido
    await this.auditService.log({
      action: AuditAction.TENANT_HARD_DELETE_REQUESTED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: tenantSnapshot,
      description: `Hard delete SOLICITADO para tenant ${tenant.slug}. Total: ${report.totalRows} registros. Motivo: ${safeReason}`,
      reason: safeReason,
      severity: 'critical',
      source: 'super_admin',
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

    const storageCleanup = await this.cleanupTenantStorageOrFail(tenantId, tenant.slug, safeReason, actor, tenantSnapshot);

    this.timeline.recordEvent({
      tenantId,
      type: 'tenant_hard_delete_requested',
      severity: 'critical',
      title: 'Storage do tenant removido',
      description: `${storageCleanup.deleted} objetos removidos do storage antes do hard delete do banco.`,
      actorType: 'super_admin',
      actorId: actor.id,
      actorEmail: actor.email,
      metadata: {
        phase: 'storage_cleanup',
        prefix: storageCleanup.prefix,
        objectCount: storageCleanup.objectCount,
        totalBytes: storageCleanup.totalBytes,
        deleted: storageCleanup.deleted,
      },
    });

    // 9. Execução da deleção
    try {
      await this.dataSource.transaction(async (manager) => {
        const lockedTenant = await manager.query('SELECT id FROM tenants WHERE id = $1 FOR UPDATE', [tenantId]);
        if (!lockedTenant[0]) {
          throw new ConflictException('Tenant não encontrado durante hard delete.');
        }

        // These records are derived from a tenant, but have no tenant FK.
        // Keep the global incident itself and remove only its tenant relation.
        // Notifications are tenant-specific when tenant_id is set; global
        // notifications (tenant_id NULL) and other tenants remain untouched.
        // These tables are required by the current schema, so cleanup failures
        // must abort this transaction instead of being treated as optional.
        await manager.query(
          'DELETE FROM "super_admin_notifications" WHERE "tenant_id" = $1',
          [tenantId],
        );
        await manager.query(
          'DELETE FROM "incident_affected_tenants" WHERE "tenant_id" = $1',
          [tenantId],
        );

        const tables: Array<{ table: string; column: string; indirect?: { via: string; joinColumn: string } }> = [
          { table: 'support_attachments', column: 'tenant_id' },
          { table: 'support_ticket_comments', column: 'ticket_id', indirect: { via: 'support_tickets', joinColumn: 'tenant_id' } },
          { table: 'support_ticket_events', column: 'ticket_id', indirect: { via: 'support_tickets', joinColumn: 'tenant_id' } },
          { table: 'support_tickets', column: 'tenant_id' },
          { table: 'retiradas_itens', column: 'tenant_id' },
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
          { table: 'refresh_tokens', column: 'tenant_id' },
          { table: 'password_resets', column: 'funcionario_id', indirect: { via: 'funcionarios', joinColumn: 'tenant_id' } },
          { table: 'movimentacoes_caixa', column: 'tenant_id' },
          { table: 'sangrias', column: 'tenant_id' },
          { table: 'fechamentos_caixa', column: 'tenant_id' },
          { table: 'aberturas_caixa', column: 'tenant_id' },
          { table: 'medalhas_garcons', column: 'tenant_id' },
          { table: 'medalhas', column: 'tenant_id' },
          { table: 'turnos_funcionario', column: 'tenant_id' },
          { table: 'eventos', column: 'tenant_id' },
          { table: 'paginas_evento', column: 'tenant_id' },
          { table: 'funcionarios', column: 'tenant_id' },
          { table: 'empresas', column: 'tenant_id' },
          { table: 'subscriptions', column: '"tenantId"' },
          { table: 'payment_transactions', column: '"tenantId"' },
          { table: 'tenant_timeline_events', column: 'tenant_id' },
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
            if (this.isOptionalTableDeleteError(err)) {
              this.logger.warn(`⚠️ Tabela ${entry.table} ausente durante hard delete: ${(err as Error).message}`);
              continue;
            }

            const dbError = this.describeDatabaseError(err);
            this.logger.error(
              `❌ Hard delete bloqueado ao limpar tabela ${entry.table}: ${dbError.message}`,
            );
            throw new ConflictException({
              errorCode: 'HARD_DELETE_CONSTRAINT_BLOCKED',
              message: `Hard delete bloqueado ao limpar tabela ${entry.table}.`,
              table: entry.table,
              constraint: dbError.constraint,
              sqlState: dbError.code,
              detail: dbError.detail,
            });
          }
        }

        try {
          await manager.delete(Tenant, { id: tenantId });
        } catch (err) {
          const dbError = this.describeDatabaseError(err);
          throw new ConflictException({
            errorCode: 'HARD_DELETE_CONSTRAINT_BLOCKED',
            message: 'Hard delete bloqueado por FK ou estado pendente ao remover o tenant.',
            table: dbError.table,
            constraint: dbError.constraint,
            sqlState: dbError.code,
            detail: dbError.detail,
          });
        }

        await manager.query(
          `UPDATE "client_error_reports" SET tenant_id = NULL, funcionario_id = NULL, funcionario_email = NULL, funcionario_nome = NULL, role = NULL, support_ticket_id = NULL, route = NULL, url = NULL, message = '[anonymized after tenant hard delete]', stack = NULL, component = NULL, error_type = NULL, frontend_trace_id = NULL, request_id = NULL, api_url = NULL, user_agent = NULL, browser = NULL, os = NULL, metadata = NULL WHERE tenant_id = $1`,
          [tenantId],
        );

        await this.hardDeleteAuthorizationService.markAuthorizationUsedForHardDelete(
          tenantId,
          actor,
          manager,
        );
      });
    } catch (err) {
      const errorMsg = (err as Error).message ?? 'Erro desconhecido';
      this.logger.error(`❌ Hard delete FALHOU para tenant ${tenant.slug}: ${errorMsg}`, (err as Error).stack);
      const response = err instanceof HttpException ? err.getResponse() : undefined;
      const errorCode = typeof response === 'object' && response !== null && 'errorCode' in response
        ? (response as { errorCode?: string }).errorCode
        : undefined;

      // Audit de falha (best-effort)
      // tenantId mantido pois o tenant NÃO foi removido — CASCADE não afeta
      this.auditService.log({
        action: AuditAction.TENANT_HARD_DELETE_FAILED,
        entityName: 'Tenant',
        entityId: tenantId,
        oldData: tenantSnapshot,
        newData: {
          errorCode,
          errorMessage: errorMsg,
        },
        description: `Hard delete FALHOU para tenant ${tenant.slug}. Erro: ${errorCode || errorMsg}. Transação de banco revertida.`,
        reason: safeReason,
        severity: 'error',
        source: 'super_admin',
        tenantId,
        actorId: actor.id,
        funcionarioEmail: actor.email,
        ipAddress: actor.ip,
        userAgent: actor.userAgent,
      }).catch(() => {});

      if (err instanceof HttpException) {
        throw err;
      }

      throw new Error('Falha durante a exclusão do tenant. Verifique o log de auditoria e o estado do banco.');
    }

    this.logger.warn(`✅ Hard delete CONCLUÍDO para tenant ${tenant.slug} (${tenantId})`);

    // 10. Audit log PÓS-DELEÇÃO (best-effort)
    // tenantId OMITIDO intencionalmente: o tenant já foi removido e a FK ON DELETE CASCADE
    // apagaria este log junto com o tenant. O contexto do tenant fica preservado em newData.
    this.auditService.log({
      action: AuditAction.TENANT_HARD_DELETED,
      entityName: 'Tenant',
      entityId: tenantId,
      oldData: tenantSnapshot,
      newData: {
        deletedAt: new Date(),
        totalRowsRemoved: report.totalRows,
        tenantIdSnapshot: tenantId,
        tenantSlugSnapshot: tenant.slug,
        tenantNameSnapshot: tenant.nome,
        actorEmail: actor.email,
        result: 'success',
      },
      description: `Hard delete CONCLUÍDO para tenant ${tenant.slug} (${tenantId}). ${report.totalRows} registros removidos.`,
      reason: safeReason,
      severity: 'critical',
      source: 'super_admin',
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
      severity: 'warning',
      source: 'super_admin',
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

  private buildTenantPrefix(tenantId: string): string {
    if (!tenantId || tenantId.includes('/') || tenantId.includes('..')) {
      throw new BadRequestException('Tenant inválido para operação de storage.');
    }

    return `tenants/${tenantId}/`;
  }

  private async generateStorageDeletionReport(
    tenantId: string,
  ): Promise<TenantStorageReport & { blockedUnsafeObjects: string[] }> {
    const prefix = this.buildTenantPrefix(tenantId);
    const storageReport = await this.gcsStorage.generateTenantStorageReport(tenantId, 10);
    const blockedUnsafeObjects = await this.findUnsafeStorageReferences(tenantId, prefix);

    return {
      ...storageReport,
      prefix,
      blockedUnsafeObjects,
    };
  }

  private async findUnsafeStorageReferences(tenantId: string, prefix: string): Promise<string[]> {
    const queries: Array<{ table: string; column: string; select: string; where: string }> = [
      { table: 'produtos', column: 'urlImagem', select: '"urlImagem"', where: 'tenant_id = $1 AND "urlImagem" IS NOT NULL' },
      { table: 'eventos', column: 'urlImagem', select: '"urlImagem"', where: 'tenant_id = $1 AND "urlImagem" IS NOT NULL' },
      { table: 'paginas_evento', column: 'url_imagem', select: 'url_imagem', where: 'tenant_id = $1 AND url_imagem IS NOT NULL' },
      { table: 'funcionarios', column: 'foto_url', select: 'foto_url', where: 'tenant_id = $1 AND foto_url IS NOT NULL' },
      { table: 'support_attachments', column: 'storage_key', select: 'storage_key', where: 'tenant_id = $1 AND storage_key IS NOT NULL' },
    ];

    const blocked = new Set<string>();
    for (const query of queries) {
      try {
        const rows = await this.dataSource.query(
          `SELECT ${query.select} AS value FROM "${query.table}" WHERE ${query.where}`,
          [tenantId],
        );

        for (const row of rows) {
          const value = row?.value;
          if (typeof value !== 'string' || value.trim() === '') {
            continue;
          }

          if (!this.isSafeTenantStorageReference(value, prefix)) {
            blocked.add(`${query.table}.${query.column}: ${value}`);
          }
        }
      } catch {
        // Tabela ausente não deve bloquear o relatório; o report de tabelas já marca esse caso.
      }
    }

    return Array.from(blocked).sort();
  }

  private isSafeTenantStorageReference(value: string, prefix: string): boolean {
    const trimmed = value.trim();
    return trimmed.startsWith(prefix) || trimmed.includes(`/${prefix}`);
  }

  private async cleanupTenantStorageOrFail(
    tenantId: string,
    tenantSlug: string,
    safeReason: string,
    actor: HardDeleteParams['actor'],
    tenantSnapshot: Record<string, any>,
  ): Promise<Awaited<ReturnType<GcsStorageService['deleteAllTenantFiles']>>> {
    try {
      const cleanup = await this.gcsStorage.deleteAllTenantFiles(tenantId);

      if (cleanup.errors > 0 || cleanup.deleted !== cleanup.objectCount) {
        throw new Error(`Storage cleanup incompleto: deleted=${cleanup.deleted}, objectCount=${cleanup.objectCount}, errors=${cleanup.errors}`);
      }

      return cleanup;
    } catch (err) {
      const errorMsg = (err as Error).message ?? 'Erro desconhecido';
      this.logger.error(`❌ Storage cleanup FALHOU para tenant ${tenantSlug}: ${errorMsg}`);

      this.auditService.log({
        action: AuditAction.TENANT_HARD_DELETE_FAILED,
        entityName: 'Tenant',
        entityId: tenantId,
        oldData: tenantSnapshot,
        description: `Hard delete FALHOU antes da transação: storage cleanup falhou para tenant ${tenantSlug}.`,
        reason: safeReason,
        severity: 'error',
        source: 'super_admin',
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
        title: 'Storage cleanup falhou',
        description: 'Hard delete abortado antes da transação de banco porque o cleanup de storage falhou.',
        actorType: 'super_admin',
        actorId: actor.id,
        actorEmail: actor.email,
        metadata: { phase: 'storage_cleanup_failed', error: errorMsg },
      });

      throw new Error('Falha durante a limpeza de storage do tenant. Hard delete de banco abortado.');
    }
  }

  private isOptionalTableDeleteError(err: unknown): boolean {
    const code = (err as { code?: string })?.code;
    return code === '42P01';
  }

  private describeDatabaseError(err: unknown): {
    message: string;
    code?: string;
    table?: string;
    constraint?: string;
    detail?: string;
  } {
    const dbError = err as {
      message?: string;
      code?: string;
      table?: string;
      constraint?: string;
      detail?: string;
      driverError?: { code?: string; table?: string; constraint?: string; detail?: string };
    };

    return {
      message: dbError.message ?? 'Erro de banco desconhecido',
      code: dbError.code ?? dbError.driverError?.code,
      table: dbError.table ?? dbError.driverError?.table,
      constraint: dbError.constraint ?? dbError.driverError?.constraint,
      detail: this.sanitizeDatabaseDetail(dbError.detail ?? dbError.driverError?.detail),
    };
  }

  private sanitizeDatabaseDetail(detail?: string): string | undefined {
    if (!detail) {
      return undefined;
    }

    return detail.replace(/\s+/g, ' ').trim().slice(0, 500);
  }
}
