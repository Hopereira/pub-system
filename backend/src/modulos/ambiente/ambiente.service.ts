// Caminho: backend/src/modulos/ambiente/ambiente.service.ts

import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  Inject,
  Logger,
  Scope,
  Optional,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';
import { REQUEST } from '@nestjs/core';
import { CacheInvalidationService } from '../../cache/cache-invalidation.service';
import { TenantContextService } from '../../common/tenant/tenant-context.service';
import { CreateAmbienteDto } from './dto/create-ambiente.dto';
import { UpdateAmbienteDto } from './dto/update-ambiente.dto';
import { Ambiente, TipoAmbiente } from './entities/ambiente.entity';
import { AmbienteRepository } from './ambiente.repository';
import { PlanFeaturesService } from '../../common/tenant/services/plan-features.service';

@Injectable({ scope: Scope.REQUEST })
export class AmbienteService {
  private readonly logger = new Logger(AmbienteService.name);

  constructor(
    private readonly ambienteRepository: AmbienteRepository,
    @Inject(CACHE_MANAGER)
    private cacheManager: Cache,
    private readonly cacheInvalidationService: CacheInvalidationService,
    @Optional() private readonly tenantContext?: TenantContextService,
    @Optional() @Inject(REQUEST) private readonly request?: any,
    @Optional() private readonly planFeaturesService?: PlanFeaturesService,
  ) {}

  /**
   * Obtém o tenantId do contexto atual para namespace de cache
   */
  private getTenantId(): string | null {
    try {
      if (this.tenantContext?.hasTenant?.()) {
        return this.tenantContext.getTenantId();
      }
    } catch {
      // Ignorar
    }
    const userTenantId = this.request?.user?.tenantId;
    if (userTenantId) return userTenantId;
    return this.request?.headers?.['x-tenant-id'] || null;
  }

  /**
   * Gera chave de cache com namespace do tenant
   */
  private async getCacheKey(params: string): Promise<string | null> {
    const tenantId = this.getTenantId();
    if (!tenantId) return null;
    return this.cacheInvalidationService.generateCacheKey('ambientes', params, tenantId);
  }

  async create(createAmbienteDto: CreateAmbienteDto): Promise<Ambiente> {
    this.logger.log(`📝 Criando ambiente: ${createAmbienteDto.nome}`);
    
    try {
      // Verificar limite do plano
      const tenantId = this.getTenantId();
      if (tenantId && this.planFeaturesService) {
        const currentCount = await this.ambienteRepository.count();
        await this.planFeaturesService.requireLimitForTenant(tenantId, 'maxAmbientes', currentCount);
      }

      // Verificar se já existe ambiente com mesmo nome no mesmo tenant
      if (tenantId) {
        const existing = await this.ambienteRepository
          .createQueryBuilder('ambiente')
          .where('ambiente.nome = :nome', { nome: createAmbienteDto.nome })
          .andWhere('ambiente.tenantId = :tenantId', { tenantId })
          .getOne();
        
        if (existing) {
          this.logger.warn(`⚠️ Ambiente com nome "${createAmbienteDto.nome}" já existe no tenant ${tenantId}`);
          throw new ConflictException(`Já existe um ambiente com o nome "${createAmbienteDto.nome}" neste estabelecimento.`);
        }
        
        // I2: Validar que o 1º ambiente deve ser do tipo PREPARO
        const ambientesCount = await this.ambienteRepository.count({ where: { tenantId } });
        if (ambientesCount === 0 && createAmbienteDto.tipo !== TipoAmbiente.PREPARO) {
          throw new BadRequestException(
            'O primeiro ambiente do estabelecimento deve ser de tipo PREPARO (Cozinha ou Bar).'
          );
        }
      }
      
      // Criar entidade com tenant_id automático
      const ambiente = this.ambienteRepository.create(createAmbienteDto);
      this.logger.log(`📝 Ambiente criado em memória com tenantId: ${ambiente.tenantId}`);
      
      const savedAmbiente = await this.ambienteRepository.save(ambiente);
      this.logger.log(`✅ Ambiente salvo: ${savedAmbiente.id} | tenantId: ${savedAmbiente.tenantId}`);
      
      // Invalidar cache após criar ambiente (afeta ambientes e produtos)
      try {
        await this.cacheInvalidationService.invalidateAmbientes();
      } catch (cacheError) {
        this.logger.warn(`⚠️ Erro ao invalidar cache: ${cacheError.message}`);
      }
      
      return savedAmbiente;
    } catch (error) {
      this.logger.error(`❌ Erro ao criar ambiente: ${error.name}: ${error.message}`, error.stack);
      throw error;
    }
  }

  // --- MÉTODO 'findAll' CORRIGIDO ---
  async findAll(): Promise<any[]> {
    const cacheKey = await this.getCacheKey('all');

    // Tentar buscar do cache (apenas se tenant disponível)
    if (cacheKey) {
      const cached = await this.cacheManager.get<any[]>(cacheKey);
      if (cached) {
        this.logger.debug(`🎯 Cache HIT: ${cacheKey}`);
        return cached;
      }
      this.logger.debug(`❌ Cache MISS: ${cacheKey}`);
    }

    const ambientes = await this.ambienteRepository
      .createQueryBuilder('ambiente')
      .leftJoin('ambiente.produtos', 'produto')
      .leftJoin('ambiente.mesas', 'mesa')
      .select('ambiente.id', 'id')
      .addSelect('ambiente.nome', 'nome')
      .addSelect('ambiente.descricao', 'descricao')
      // --- ADICIONADO PARA CORRIGIR O BUG ---
      .addSelect('ambiente.tipo', 'tipo')
      .addSelect('ambiente.isPontoDeRetirada', 'isPontoDeRetirada')
      // --- FIM DA ADIÇÃO ---
      .addSelect('COUNT(DISTINCT produto.id)', 'productCount')
      .addSelect('COUNT(DISTINCT mesa.id)', 'tableCount')
      .groupBy('ambiente.id')
      .orderBy('ambiente.nome', 'ASC')
      .getRawMany();

    // A conversão de `isPontoDeRetirada` para booleano é feita automaticamente pelo driver.
    // O resto da lógica permanece a mesma.
    const result = ambientes.map((ambiente) => ({
      ...ambiente,
      productCount: parseInt(ambiente.productCount, 10),
      tableCount: parseInt(ambiente.tableCount, 10),
    }));

    // Armazenar no cache por 10 minutos (apenas se tenant disponível)
    if (cacheKey) {
      await this.cacheManager.set(cacheKey, result, 600000);
      CacheInvalidationService.trackKey(cacheKey);
    }

    return result;
  }
  // --- FIM DA CORREÇÃO ---

  async findOne(id: string): Promise<Ambiente> {
    const ambiente = await this.ambienteRepository.findOne({ where: { id } });
    if (!ambiente) {
      throw new NotFoundException(`Ambiente com ID "${id}" não encontrado.`);
    }
    return ambiente;
  }

  async update(
    id: string,
    updateAmbienteDto: UpdateAmbienteDto,
  ): Promise<Ambiente> {
    const ambiente = await this.ambienteRepository.preload({
      id,
      ...updateAmbienteDto,
    });
    if (!ambiente) {
      throw new NotFoundException(`Ambiente com ID "${id}" não encontrado.`);
    }
    const updatedAmbiente = await this.ambienteRepository.save(ambiente);
    
    // Invalidar cache após atualizar ambiente (afeta ambientes e produtos)
    await this.cacheInvalidationService.invalidateAmbientes();
    
    return updatedAmbiente;
  }

  async remove(id: string): Promise<void> {
    const ambiente = await this.findOne(id);
    try {
      await this.ambienteRepository.remove(ambiente);
      
      // Invalidar cache após remover ambiente (afeta ambientes e produtos)
      await this.cacheInvalidationService.invalidateAmbientes();
    } catch (error) {
      if (error.code === '23503') {
        throw new ConflictException(
          'Este ambiente não pode ser apagado pois está em uso por produtos ou mesas.',
        );
      }
      throw error;
    }
  }
}
