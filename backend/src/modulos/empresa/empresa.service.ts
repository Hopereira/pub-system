import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CreateEmpresaDto } from './dto/create-empresa.dto';
import { UpdateEmpresaDto } from './dto/update-empresa.dto';
import { UpdateSlugDto, RESERVED_SLUGS, normalizeSlug } from './dto/update-slug.dto';
import { Empresa } from './entities/empresa.entity';
import { EmpresaRepository } from './empresa.repository';
import { Tenant } from '../../common/tenant/entities/tenant.entity';
import { TenantContextService } from '../../common/tenant/tenant-context.service';
import { TenantResolverService } from '../../common/tenant/tenant-resolver.service';
import { CacheInvalidationService } from '../../cache/cache-invalidation.service';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';

@Injectable()
export class EmpresaService {
  private readonly logger = new Logger(EmpresaService.name);

  constructor(
    private readonly empresaRepository: EmpresaRepository,
    private readonly dataSource: DataSource,
    private readonly tenantContext: TenantContextService,
    private readonly tenantResolver: TenantResolverService,
    private readonly cacheInvalidation: CacheInvalidationService,
    private readonly auditService: AuditService,
  ) {}

  async create(createEmpresaDto: CreateEmpresaDto): Promise<Empresa> {
    const empresa = this.empresaRepository.create(createEmpresaDto);
    try {
      return await this.empresaRepository.save(empresa);
    } catch (error) {
      if (error.code === '23505') {
        throw new ConflictException(
          'Uma empresa com este CNPJ já está cadastrada.',
        );
      }
      throw error;
    }
  }

  async findOne(): Promise<Empresa> {
    // BaseTenantRepository auto-filtra por tenant_id do contexto
    const empresas = await this.empresaRepository.find();
    const empresa = empresas[0] ?? null;

    if (!empresa) {
      throw new NotFoundException('Nenhuma empresa encontrada para este tenant.');
    }

    this.logger.log(`✅ Empresa encontrada: ${empresa.nomeFantasia}`);
    return empresa;
  }

  async update(
    id: string,
    updateEmpresaDto: UpdateEmpresaDto,
  ): Promise<Empresa> {
    // BaseTenantRepository auto-filtra por tenant_id
    const empresa = await this.empresaRepository.preload({
      id,
      ...updateEmpresaDto,
    });

    if (!empresa) {
      throw new NotFoundException(`Empresa com ID "${id}" não encontrada para este tenant.`);
    }

    try {
      return await this.empresaRepository.save(empresa);
    } catch (error) {
      if (error.code === '23505') {
        throw new ConflictException(
          'Uma empresa com este CNPJ já está cadastrada.',
        );
      }
      throw error;
    }
  }

  async getSlug(): Promise<{ slug: string | null; publicUrl: string | null }> {
    const empresa = await this.findOne();
    const slug = empresa.slug ?? null;
    const publicUrl = slug ? `https://${slug}.pubsystem.com.br` : null;
    return { slug, publicUrl };
  }

  async updateSlug(
    dto: UpdateSlugDto,
    actor?: { id?: string },
  ): Promise<{ slug: string; publicUrl: string }> {
    const normalized = normalizeSlug(dto.slug);
    const tenantId = this.tenantContext.getTenantId();

    if (RESERVED_SLUGS.includes(normalized)) {
      throw new BadRequestException({
        code: 'SLUG_RESERVED',
        message: `O slug "${normalized}" é reservado e não pode ser usado.`,
      });
    }

    let result: {
      changed: boolean;
      previousTenantSlug: string;
      previousEmpresaSlug: string | null;
    };

    try {
      result = await this.dataSource.transaction(async (manager) => {
        const tenant = await manager.findOne(Tenant, {
          where: { id: tenantId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!tenant) {
          throw new NotFoundException({
            code: 'TENANT_NOT_FOUND',
            message: 'Tenant autenticado não encontrado.',
          });
        }

        const empresa = await manager.findOne(Empresa, {
          where: { tenantId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!empresa) {
          throw new NotFoundException({
            code: 'EMPRESA_NOT_FOUND_FOR_TENANT',
            message: 'Empresa não encontrada para o tenant autenticado.',
          });
        }

        const previousTenantSlug = tenant.slug;
        const previousEmpresaSlug = empresa.slug ?? null;
        if (previousTenantSlug === normalized && previousEmpresaSlug === normalized) {
          return { changed: false, previousTenantSlug, previousEmpresaSlug };
        }

        const tenantSlugOwner = await manager.findOne(Tenant, {
          where: { slug: normalized },
          select: { id: true },
        });
        if (tenantSlugOwner && tenantSlugOwner.id !== tenantId) {
          throw new ConflictException({
            code: 'SLUG_ALREADY_IN_USE_BY_TENANT',
            message: 'Este slug já está em uso por outro tenant.',
          });
        }

        const empresaSlugOwner = await manager.findOne(Empresa, {
          where: { slug: normalized },
          select: { id: true, tenantId: true },
        });
        if (empresaSlugOwner && empresaSlugOwner.id !== empresa.id) {
          throw new ConflictException({
            code: 'SLUG_ALREADY_IN_USE_BY_EMPRESA',
            message: 'Este slug já está em uso por outra empresa.',
          });
        }

        tenant.slug = normalized;
        empresa.slug = normalized;
        await manager.save(Tenant, tenant);
        await manager.save(Empresa, empresa);

        return { changed: true, previousTenantSlug, previousEmpresaSlug };
      });
    } catch (error: any) {
      const code = error?.code ?? error?.driverError?.code;
      if (code === '23505') {
        throw new ConflictException({
          code: 'SLUG_ALREADY_IN_USE',
          message: 'Este slug já está em uso.',
        });
      }
      throw error;
    }

    if (result.changed) {
      this.tenantResolver.invalidateCache(tenantId, result.previousTenantSlug);
      if (result.previousEmpresaSlug !== result.previousTenantSlug) {
        this.tenantResolver.invalidateCache(tenantId, result.previousEmpresaSlug ?? undefined);
      }
      this.tenantResolver.invalidateCache(tenantId, normalized);
      await this.cacheInvalidation.invalidateTenantCache(tenantId);
      await this.auditService.log({
        action: AuditAction.UPDATE,
        entityName: 'tenant_slug',
        entityId: tenantId,
        tenantId,
        actorId: actor?.id,
        endpoint: '/empresa/slug',
        method: 'PATCH',
        source: 'TENANT_ADMIN',
        oldData: {
          tenantSlug: result.previousTenantSlug,
          empresaSlug: result.previousEmpresaSlug,
        },
        newData: { slug: normalized, synchronized: true },
        description: 'Slug de tenant e empresa sincronizado.',
      });
      this.logger.log(`🔗 Slug de tenant e empresa sincronizado para tenant ${tenantId}`);
    }

    return {
      slug: normalized,
      publicUrl: `https://${normalized}.pubsystem.com.br`,
    };
  }
}
