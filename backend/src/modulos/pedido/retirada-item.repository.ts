// Caminho: backend/src/modulos/pedido/retirada-item.repository.ts

import { ForbiddenException, Injectable, Scope, Inject, Optional } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, DeepPartial, Repository, SaveOptions } from 'typeorm';
import { REQUEST } from '@nestjs/core';
import { BaseTenantRepository } from '../../common/tenant/repositories/base-tenant.repository';
import { TenantContextService } from '../../common/tenant/tenant-context.service';
import { RetiradaItem } from './entities/retirada-item.entity';
import { TenantRecoveryMaintenanceCoordinator } from '../tenant-recovery/tenant-recovery-maintenance-coordinator';

const TENANT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * RetiradaItemRepository - Repositório tenant-aware para retiradas de itens
 * 
 * Garante que todas as queries de retiradas sejam filtradas
 * pelo tenant_id do contexto atual.
 */
@Injectable({ scope: Scope.REQUEST })
export class RetiradaItemRepository extends BaseTenantRepository<RetiradaItem> {
  constructor(
    @InjectRepository(RetiradaItem)
    repository: Repository<RetiradaItem>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly maintenanceCoordinator: TenantRecoveryMaintenanceCoordinator,
    @Optional() tenantContext: TenantContextService,
    @Optional() @Inject(REQUEST) request?: any,
  ) {
    super(repository, tenantContext, request);
  }

  /** Keep the tenant GUC and the row write on the same transaction connection. */
  async save(entity: DeepPartial<RetiradaItem>, options?: SaveOptions): Promise<RetiradaItem> {
    const tenantId = this.getTenantId();
    const suppliedTenantId = entity.tenantId;
    if (typeof tenantId !== 'string' || !TENANT_UUID.test(tenantId)
      || (suppliedTenantId && suppliedTenantId.toLowerCase() !== tenantId.toLowerCase())) {
      throw new ForbiddenException('Tenant context mismatch for retirada-item write.');
    }

    const admission = await this.maintenanceCoordinator.acquireWriteAdmission(tenantId);
    try {
      return await this.dataSource.transaction(async (manager) => {
        await manager.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
        return manager.getRepository(RetiradaItem).save({ ...entity, tenantId }, options);
      });
    } finally {
      await admission.release();
    }
  }
}
