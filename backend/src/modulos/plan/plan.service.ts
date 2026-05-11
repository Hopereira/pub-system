import { Injectable, Logger, NotFoundException, ConflictException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Plan, ALL_FEATURES } from './entities/plan.entity';
import { CreatePlanDto, UpdatePlanDto } from './dto/create-plan.dto';

@Injectable()
export class PlanService implements OnModuleInit {
  private readonly logger = new Logger(PlanService.name);

  constructor(
    @InjectRepository(Plan)
    private readonly planRepository: Repository<Plan>,
  ) {}

  async onModuleInit() {
    await this.syncDefaultPlans();
  }

  /**
   * Garante que os planos padrão existem e que cada plano contém
   * as features canônicas definidas em ALL_FEATURES.
   *
   * Regras:
   * - Se o plano não existe → cria com valores padrão.
   * - Se o plano já existe → APENAS adiciona features que faltam
   *   (nunca remove features adicionadas manualmente pelo Super Admin).
   * - Preços, limites e outros campos não são sobrescritos.
   */
  private async syncDefaultPlans() {
    const allFeatureKeys = ALL_FEATURES.map(f => f.key);

    const canonicalFeatures: Record<string, string[]> = {
      FREE:       ['pedidos', 'comandas', 'mesas', 'produtos', 'funcionarios', 'cardapio_digital', 'turnos', 'avaliacoes'],
      BASIC:      ['pedidos', 'comandas', 'mesas', 'produtos', 'funcionarios', 'cardapio_digital', 'clientes', 'avaliacoes', 'eventos', 'pontos_entrega', 'turnos', 'analytics'],
      PRO:        ['pedidos', 'comandas', 'mesas', 'produtos', 'funcionarios', 'cardapio_digital', 'clientes', 'avaliacoes', 'eventos', 'pontos_entrega', 'turnos', 'analytics', 'relatorios_avancados', 'medalhas', 'caixa_avancado', 'slug_url', 'backup_export', 'media_manager'],
      ENTERPRISE: allFeatureKeys,
    };

    const defaultPlans: Partial<Plan>[] = [
      {
        code: 'FREE',
        name: 'Free',
        description: 'Para começar',
        priceMonthly: 0,
        priceYearly: 0,
        features: canonicalFeatures.FREE,
        limits: { maxMesas: 5, maxFuncionarios: 2, maxProdutos: 30, maxAmbientes: 1, maxEventos: 0, storageGB: 1 },
        isActive: true,
        isPopular: false,
        sortOrder: 0,
      },
      {
        code: 'BASIC',
        name: 'Basic',
        description: 'Para bares pequenos',
        priceMonthly: 49,
        priceYearly: 499,
        features: canonicalFeatures.BASIC,
        limits: { maxMesas: 20, maxFuncionarios: 10, maxProdutos: 100, maxAmbientes: 3, maxEventos: 5, storageGB: 5 },
        isActive: true,
        isPopular: false,
        sortOrder: 1,
      },
      {
        code: 'PRO',
        name: 'Pro',
        description: 'Para bares médios',
        priceMonthly: 199,
        priceYearly: 1990,
        features: canonicalFeatures.PRO,
        limits: { maxMesas: -1, maxFuncionarios: -1, maxProdutos: -1, maxAmbientes: -1, maxEventos: 20, storageGB: 20 },
        isActive: true,
        isPopular: true,
        sortOrder: 2,
      },
      {
        code: 'ENTERPRISE',
        name: 'Enterprise',
        description: 'Para redes e franquias',
        priceMonthly: 499,
        priceYearly: 4990,
        features: canonicalFeatures.ENTERPRISE,
        limits: { maxMesas: -1, maxFuncionarios: -1, maxProdutos: -1, maxAmbientes: -1, maxEventos: -1, storageGB: 100 },
        isActive: true,
        isPopular: false,
        sortOrder: 3,
      },
    ];

    for (const planData of defaultPlans) {
      const existing = await this.planRepository.findOne({
        where: { code: planData.code },
      });

      if (!existing) {
        await this.planRepository.save(this.planRepository.create(planData));
        this.logger.log(`➕ Plano ${planData.code} criado`);
        continue;
      }

      const canonical = canonicalFeatures[planData.code] ?? [];
      const current   = existing.features ?? [];
      const missing   = canonical.filter(f => !current.includes(f));

      if (missing.length > 0) {
        existing.features = [...current, ...missing];
        await this.planRepository.save(existing);
        this.logger.log(`✅ Plano ${planData.code}: +${missing.length} features adicionadas → ${missing.join(', ')}`);
      }
    }

    this.logger.log('✅ Sync de planos padrão concluído');
  }

  /**
   * Lista todos os planos
   */
  async findAll(includeInactive = false): Promise<Plan[]> {
    const where = includeInactive ? {} : { isActive: true };
    return this.planRepository.find({
      where,
      order: { sortOrder: 'ASC' },
    });
  }

  /**
   * Busca plano por ID
   */
  async findOne(id: string): Promise<Plan> {
    const plan = await this.planRepository.findOne({ where: { id } });
    if (!plan) {
      throw new NotFoundException('Plano não encontrado');
    }
    return plan;
  }

  /**
   * Busca plano por código
   */
  async findByCode(code: string): Promise<Plan> {
    const plan = await this.planRepository.findOne({ where: { code: code.toUpperCase() } });
    if (!plan) {
      throw new NotFoundException(`Plano ${code} não encontrado`);
    }
    return plan;
  }

  /**
   * Cria novo plano
   */
  async create(dto: CreatePlanDto): Promise<Plan> {
    const existing = await this.planRepository.findOne({ where: { code: dto.code.toUpperCase() } });
    if (existing) {
      throw new ConflictException(`Plano com código ${dto.code} já existe`);
    }

    const plan = this.planRepository.create({
      ...dto,
      code: dto.code.toUpperCase(),
    });

    const saved = await this.planRepository.save(plan);
    this.logger.log(`✅ Plano ${saved.name} criado`);
    return saved;
  }

  /**
   * Atualiza plano
   */
  async update(id: string, dto: UpdatePlanDto): Promise<Plan> {
    const plan = await this.findOne(id);
    Object.assign(plan, dto);
    const saved = await this.planRepository.save(plan);
    this.logger.log(`✅ Plano ${saved.name} atualizado`);
    return saved;
  }

  /**
   * Remove plano (soft delete - desativa)
   */
  async remove(id: string): Promise<void> {
    const plan = await this.findOne(id);
    plan.isActive = false;
    await this.planRepository.save(plan);
    this.logger.log(`✅ Plano ${plan.name} desativado`);
  }

  /**
   * Retorna todas as features disponíveis
   */
  getAllFeatures() {
    return ALL_FEATURES;
  }

  /**
   * Retorna planos para exibição pública (landing page)
   */
  async getPublicPlans(): Promise<Partial<Plan>[]> {
    const plans = await this.findAll();
    return plans.map(p => ({
      code: p.code,
      name: p.name,
      description: p.description,
      priceMonthly: p.priceMonthly,
      priceYearly: p.priceYearly,
      features: p.features,
      limits: p.limits,
      isPopular: p.isPopular,
    }));
  }
}
