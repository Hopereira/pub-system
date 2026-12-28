// Caminho: backend/src/modulos/pedido/retirada-item.repository.ts

import { Injectable, Scope, Inject, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DeepPartial, Repository, SaveOptions } from 'typeorm';
import { REQUEST } from '@nestjs/core';
import { BaseTenantRepository } from '../../common/tenant/repositories/base-tenant.repository';
import { TenantContextService } from '../../common/tenant/tenant-context.service';
import { withTenantRlsTransaction } from '../../common/tenant/tenant-rls-unit-of-work';
import { RetiradaItem } from './entities/retirada-item.entity';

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
    @Optional() tenantContext: TenantContextService,
    @Optional() @Inject(REQUEST) request?: any,
  ) {
    super(repository, tenantContext, request);
  }

  override async save(
    entity: DeepPartial<RetiradaItem>,
    options?: SaveOptions,
  ): Promise<RetiradaItem> {
    const tenantId = this.getTenantId();
    const entityWithTenant = { ...entity, tenantId } as DeepPartial<RetiradaItem>;

    return withTenantRlsTransaction(
      this.repository.manager.connection,
      tenantId,
      (manager) => manager.getRepository(RetiradaItem).save(entityWithTenant, options),
    );
  }
}
