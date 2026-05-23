import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, FindOptionsWhere, Between, ILike } from 'typeorm';
import { CommercialLead, CommercialLeadStatus } from './entities/commercial-lead.entity';
import { CreateCommercialLeadDto } from './dto/create-commercial-lead.dto';
import { UpdateLeadStatusDto } from './dto/update-lead-status.dto';
import { ListLeadsQueryDto } from './dto/list-leads-query.dto';
import {
  normalizeDigits,
  maskCpfLog,
  maskCnpjLog,
  maskPhoneLog,
} from '../../common/validators/pii.validators';

@Injectable()
export class CommercialLeadService {
  private readonly logger = new Logger(CommercialLeadService.name);

  constructor(
    @InjectRepository(CommercialLead)
    private readonly leadRepository: Repository<CommercialLead>,
  ) {}

  /**
   * Cria um novo lead comercial.
   * Normaliza e-mail, telefone e documento antes de salvar.
   * Exige consentimento LGPD explícito.
   */
  async create(dto: CreateCommercialLeadDto): Promise<CommercialLead> {
    if (!dto.lgpdConsent) {
      throw new BadRequestException(
        'Você precisa aceitar os termos de privacidade para continuar.',
      );
    }

    const email = (dto.email ?? '').trim().toLowerCase();
    const phone = normalizeDigits(dto.phone);
    const document = dto.document ? normalizeDigits(dto.document) : null;

    const logDoc = document
      ? document.length === 11
        ? maskCpfLog(document)
        : maskCnpjLog(document)
      : 'sem-doc';

    this.logger.log(
      `📋 Novo lead: "${dto.businessName}" | phone=${maskPhoneLog(phone)} | doc=${logDoc}`,
    );

    const lead = this.leadRepository.create({
      responsibleName: dto.responsibleName,
      businessName: dto.businessName,
      email,
      phone,
      document,
      city: dto.city ?? null,
      state: dto.state ?? null,
      planInterest: dto.planInterest ?? null,
      source: dto.source ?? null,
      campaign: dto.campaign ?? null,
      status: CommercialLeadStatus.NEW,
      lgpdConsent: true,
      lgpdConsentAt: new Date(),
      lgpdConsentVersion: dto.lgpdConsentVersion ?? '1.0',
      tenantId: null,
    });

    return this.leadRepository.save(lead);
  }

  /**
   * Cria lead a partir dos dados de provisionamento de tenant.
   * Vincula automaticamente ao tenantId criado.
   * Se já existir lead com mesmo e-mail nos últimos 30 min, atualiza ao invés de criar duplicata.
   */
  async createFromProvisioning(params: {
    tenantId: string;
    responsibleName: string;
    businessName: string;
    email: string;
    phone: string;
    document?: string;
    city?: string;
    state?: string;
    planInterest?: string;
    source?: string;
    lgpdConsent?: boolean;
    lgpdConsentVersion?: string;
  }): Promise<CommercialLead> {
    const email = (params.email ?? '').trim().toLowerCase();
    const phone = normalizeDigits(params.phone ?? '');
    const document = params.document ? normalizeDigits(params.document) : null;

    // Deduplicação: lead recente (30 min) com mesmo e-mail
    const recentCutoff = new Date(Date.now() - 30 * 60 * 1000);
    const existing = await this.leadRepository.findOne({
      where: { email, createdAt: Between(recentCutoff, new Date()) },
    });

    if (existing) {
      this.logger.log(`♻️ Lead existente encontrado — atualizando tenantId: ${existing.id}`);
      existing.tenantId = params.tenantId;
      existing.status = CommercialLeadStatus.TRIAL_STARTED;
      existing.convertedAt = existing.convertedAt ?? null;
      return this.leadRepository.save(existing);
    }

    const lead = this.leadRepository.create({
      tenantId: params.tenantId,
      responsibleName: params.responsibleName,
      businessName: params.businessName,
      email,
      phone: phone || 'sem-telefone',
      document,
      city: params.city ?? null,
      state: params.state ?? null,
      planInterest: (params.planInterest as any) ?? null,
      source: params.source ?? null,
      status: CommercialLeadStatus.TRIAL_STARTED,
      lgpdConsent: params.lgpdConsent ?? false,
      lgpdConsentAt: params.lgpdConsent ? new Date() : null,
      lgpdConsentVersion: params.lgpdConsentVersion ?? null,
    });

    const saved = await this.leadRepository.save(lead);
    this.logger.log(
      `✅ Lead criado e vinculado ao tenant ${params.tenantId}: ${saved.id}`,
    );
    return saved;
  }

  /**
   * Vincula lead ao tenant criado (usado após provisionamento).
   */
  async linkToTenant(leadId: string, tenantId: string): Promise<void> {
    await this.leadRepository.update(leadId, {
      tenantId,
      status: CommercialLeadStatus.TRIAL_STARTED,
    });
    this.logger.log(`🔗 Lead ${leadId} vinculado ao tenant ${tenantId}`);
  }

  /**
   * Lista leads com filtros — somente SUPER_ADMIN.
   * Mascara documento na listagem (retorna apenas prefixo).
   */
  async findAll(query: ListLeadsQueryDto): Promise<{
    data: ReturnType<CommercialLeadService['maskLeadForList']>[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: FindOptionsWhere<CommercialLead> = {};
    if (query.status) where.status = query.status;
    if (query.planInterest) where.planInterest = query.planInterest;
    if (query.source) where.source = query.source;

    let qb = this.leadRepository.createQueryBuilder('lead');

    if (query.status) qb = qb.andWhere('lead.status = :status', { status: query.status });
    if (query.planInterest) qb = qb.andWhere('lead.plan_interest = :planInterest', { planInterest: query.planInterest });
    if (query.source) qb = qb.andWhere('lead.source = :source', { source: query.source });
    if (query.from) qb = qb.andWhere('lead.created_at >= :from', { from: new Date(query.from) });
    if (query.to) qb = qb.andWhere('lead.created_at <= :to', { to: new Date(query.to) });
    if (query.search) {
      qb = qb.andWhere(
        '(lead.responsible_name ILIKE :s OR lead.business_name ILIKE :s OR lead.email ILIKE :s)',
        { s: `%${query.search}%` },
      );
    }

    qb = qb.orderBy('lead.created_at', 'DESC').skip(skip).take(limit);

    const [leads, total] = await qb.getManyAndCount();

    return {
      data: leads.map((l) => this.maskLeadForList(l)),
      total,
      page,
      limit,
    };
  }

  /**
   * Retorna métricas de lead para o painel Super Admin.
   */
  async getMetrics(): Promise<{
    total: number;
    byStatus: Record<string, number>;
    byPlanInterest: Record<string, number>;
    newLast7Days: number;
    trialStarted: number;
    noContactLast3Days: number;
  }> {
    const total = await this.leadRepository.count();

    const byStatusRaw = await this.leadRepository
      .createQueryBuilder('lead')
      .select('lead.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .groupBy('lead.status')
      .getRawMany();

    const byStatus: Record<string, number> = {};
    byStatusRaw.forEach((r) => (byStatus[r.status] = parseInt(r.count)));

    const byPlanRaw = await this.leadRepository
      .createQueryBuilder('lead')
      .select('lead.plan_interest', 'plan')
      .addSelect('COUNT(*)', 'count')
      .where('lead.plan_interest IS NOT NULL')
      .groupBy('lead.plan_interest')
      .getRawMany();

    const byPlanInterest: Record<string, number> = {};
    byPlanRaw.forEach((r) => (byPlanInterest[r.plan] = parseInt(r.count)));

    const since7Days = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const newLast7Days = await this.leadRepository.count({
      where: { createdAt: Between(since7Days, new Date()) } as any,
    });

    const trialStarted = byStatus[CommercialLeadStatus.TRIAL_STARTED] ?? 0;

    const since3Days = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const noContactLast3Days = await this.leadRepository
      .createQueryBuilder('lead')
      .where('lead.status = :status', { status: CommercialLeadStatus.NEW })
      .andWhere('lead.created_at <= :cutoff', { cutoff: since3Days })
      .getCount();

    return { total, byStatus, byPlanInterest, newLast7Days, trialStarted, noContactLast3Days };
  }

  /**
   * Detalhe completo de um lead — apenas para SUPER_ADMIN.
   */
  async findOne(id: string): Promise<CommercialLead> {
    const lead = await this.leadRepository.findOne({ where: { id } });
    if (!lead) throw new NotFoundException('Lead não encontrado.');
    return lead;
  }

  /**
   * Atualiza status e/ou nota do lead.
   */
  async updateStatus(id: string, dto: UpdateLeadStatusDto): Promise<CommercialLead> {
    const lead = await this.findOne(id);

    if (dto.status) lead.status = dto.status;
    if (dto.notes !== undefined) lead.notes = dto.notes;
    if (dto.lostReason !== undefined) lead.lostReason = dto.lostReason;

    if (
      dto.status === CommercialLeadStatus.CONTACTED ||
      dto.status === CommercialLeadStatus.QUALIFIED
    ) {
      lead.lastContactAt = new Date();
    }

    if (dto.status === CommercialLeadStatus.CONVERTED) {
      lead.convertedAt = lead.convertedAt ?? new Date();
    }

    return this.leadRepository.save(lead);
  }

  /**
   * Mascara PII (documento, telefone) para listagem segura.
   */
  maskLeadForList(lead: CommercialLead) {
    const docMasked = lead.document
      ? lead.document.length === 11
        ? maskCpfLog(lead.document)
        : maskCnpjLog(lead.document)
      : null;

    return {
      id: lead.id,
      tenantId: lead.tenantId,
      responsibleName: lead.responsibleName,
      businessName: lead.businessName,
      email: lead.email,
      phoneMasked: lead.phone ? maskPhoneLog(lead.phone) : null,
      documentMasked: docMasked,
      city: lead.city,
      state: lead.state,
      planInterest: lead.planInterest,
      source: lead.source,
      status: lead.status,
      lgpdConsent: lead.lgpdConsent,
      lastContactAt: lead.lastContactAt,
      convertedAt: lead.convertedAt,
      createdAt: lead.createdAt,
      updatedAt: lead.updatedAt,
    };
  }
}
