import { Injectable, Logger, ForbiddenException, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import * as fs from 'fs';
import * as path from 'path';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { Tenant, TenantStatus } from '../entities/tenant.entity';
import { Funcionario } from '../../../modulos/funcionario/entities/funcionario.entity';
import { Pedido } from '../../../modulos/pedido/entities/pedido.entity';
import { Comanda } from '../../../modulos/comanda/entities/comanda.entity';
import { Plan } from '../../../modulos/plan/entities/plan.entity';
import { Mesa } from '../../../modulos/mesa/entities/mesa.entity';
import { Produto } from '../../../modulos/produto/entities/produto.entity';
import { Empresa } from '../../../modulos/empresa/entities/empresa.entity';
import { CloudflareDnsService } from './cloudflare-dns.service';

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
  faturamentoHoje: number;
  mrr: number; // Monthly Recurring Revenue
  novosTrials7dias: number;
  tenantsAtrasados: number;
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
  createdAt: Date;
  trialExpiresAt?: Date;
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
    private readonly dataSource: DataSource,
    private readonly cloudflareDnsService: CloudflareDnsService,
  ) {}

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

    // Faturamento de hoje - por enquanto retorna 0 (precisa calcular via pedidos)
    // TODO: Implementar cálculo real via soma dos pedidos das comandas fechadas
    const faturamentoHoje = 0;

    // MRR calculado com preços reais do banco (tabela plans)
    const plans = await this.planRepository.find({ where: { isActive: true } });
    const planoValues: Record<string, number> = {};
    for (const plan of plans) {
      planoValues[plan.code] = Number(plan.priceMonthly);
    }

    let mrr = 0;
    for (const [plano, count] of Object.entries(tenantsByPlano)) {
      mrr += (planoValues[plano] || 0) * count;
    }

    // Novos trials nos últimos 7 dias
    const seteDiasAtras = new Date();
    seteDiasAtras.setDate(seteDiasAtras.getDate() - 7);
    
    const novosTrials7dias = await this.tenantRepository
      .createQueryBuilder('tenant')
      .where('tenant.status = :status', { status: TenantStatus.TRIAL })
      .andWhere('tenant.createdAt >= :seteDiasAtras', { seteDiasAtras })
      .getCount();

    // Tenants com pagamento atrasado (simulado - verificar config)
    const tenantsAtrasados = 0; // TODO: Implementar verificação real de pagamento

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

      // Trial expira em 14 dias após criação (se status TRIAL)
      let trialExpiresAt: Date | undefined;
      if (tenant.status === TenantStatus.TRIAL) {
        trialExpiresAt = new Date(tenant.createdAt);
        trialExpiresAt.setDate(trialExpiresAt.getDate() + 14);
      }

      summaries.push({
        id: tenant.id,
        nome: tenant.nome,
        slug: tenant.slug,
        status: tenant.status,
        plano: tenant.plano,
        createdAt: tenant.createdAt,
        trialExpiresAt,
        pedidosHoje,
        pedidos24h,
        comandasAbertas,
        totalFuncionarios,
        funcionariosAtivos,
        mesasTotal,
        pagamentoEmDia: true, // TODO: Verificar status real de pagamento
        gatewaysAtivos,
      });
    }

    return summaries;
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
  async suspendTenant(tenantId: string, motivo: string): Promise<Tenant> {
    this.logger.warn(`⚠️ Suspendendo tenant: ${tenantId} | Motivo: ${motivo}`);

    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new ForbiddenException('Tenant não encontrado');
    }

    tenant.status = TenantStatus.SUSPENSO;
    (tenant.config as any) = {
      ...tenant.config,
      suspensionReason: motivo,
      suspendedAt: new Date().toISOString(),
    };

    await this.tenantRepository.save(tenant);

    this.logger.log(`🔒 Tenant ${tenant.slug} suspenso com sucesso`);

    return tenant;
  }

  /**
   * Reativa um tenant suspenso
   */
  async reactivateTenant(tenantId: string): Promise<Tenant> {
    this.logger.log(`✅ Reativando tenant: ${tenantId}`);

    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new ForbiddenException('Tenant não encontrado');
    }

    tenant.status = TenantStatus.ATIVO;
    if (tenant.config) {
      delete (tenant.config as any).suspensionReason;
      delete (tenant.config as any).suspendedAt;
    }

    await this.tenantRepository.save(tenant);

    this.logger.log(`🔓 Tenant ${tenant.slug} reativado com sucesso`);

    return tenant;
  }

  /**
   * Altera o plano de um tenant
   */
  async changeTenantPlan(tenantId: string, novoPlano: string): Promise<Tenant> {
    this.logger.log(`📦 Alterando plano do tenant ${tenantId} para ${novoPlano}`);

    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new ForbiddenException('Tenant não encontrado');
    }

    tenant.plano = novoPlano as any;
    await this.tenantRepository.save(tenant);

    return tenant;
  }

  /**
   * Atualiza dados de um tenant
   */
  async updateTenant(tenantId: string, data: { nome?: string; cnpj?: string; config?: any }): Promise<Tenant> {
    this.logger.log(`✏️ Atualizando tenant ${tenantId}`);

    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new NotFoundException('Tenant não encontrado');
    }

    if (data.nome) tenant.nome = data.nome;
    if (data.cnpj) tenant.cnpj = data.cnpj;
    if (data.config) {
      tenant.config = { ...tenant.config, ...data.config };
    }

    await this.tenantRepository.save(tenant);
    this.logger.log(`✅ Tenant ${tenant.slug} atualizado`);

    return tenant;
  }

  /**
   * Reseta a senha do admin de um tenant
   */
  async resetAdminPassword(tenantId: string, novaSenha: string): Promise<{ success: boolean; email: string }> {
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
    this.logger.log(`✅ Senha do admin ${admin.email} resetada`);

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
  async deleteTenant(tenantId: string): Promise<{ success: boolean; message: string }> {
    this.logger.warn(`⚠️ Deletando tenant ${tenantId}`);

    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new NotFoundException('Tenant não encontrado');
    }

    tenant.status = TenantStatus.INATIVO;
    (tenant.config as any) = {
      ...tenant.config,
      deletedAt: new Date().toISOString(),
    };

    await this.tenantRepository.save(tenant);
    this.logger.log(`🗑️ Tenant ${tenant.slug} marcado como INATIVO`);

    const dnsRemoved = await this.cloudflareDnsService.deleteSubdomain(tenant.slug);
    if (dnsRemoved) {
      this.logger.log(`🌐 DNS removido: ${tenant.slug}.pubsystem.com.br`);
    } else {
      this.logger.warn(`⚠️ DNS não removido para ${tenant.slug} (Cloudflare não configurado)`);
    }

    return { success: true, message: `Tenant ${tenant.nome} deletado com sucesso` };
  }

  /**
   * Hard delete - Remove completamente um tenant e todos os dados relacionados
   * CUIDADO: Esta ação é irreversível!
   */
  async hardDeleteTenant(tenantId: string): Promise<{ success: boolean; message: string; deletedData: any }> {
    this.logger.warn(`🔴 HARD DELETE do tenant ${tenantId} - IRREVERSÍVEL!`);

    const tenant = await this.tenantRepository.findOne({
      where: { id: tenantId },
    });

    if (!tenant) {
      throw new NotFoundException('Tenant não encontrado');
    }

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

    // Deletar em ordem para respeitar foreign keys
    // 1. Itens de pedido
    await safeQuery(`
      DELETE FROM item_pedido 
      WHERE pedido_id IN (SELECT id FROM pedidos WHERE tenant_id = $1)
    `, [tenantId], 'Deletar itens de pedido');

    // 2. Pedidos
    try {
      const pedidosResult = await this.pedidoRepository.delete({ tenantId });
      deletedData.pedidos = pedidosResult.affected || 0;
    } catch (error) {
      this.logger.warn(`⚠️ Erro ao deletar pedidos: ${error.message}`);
    }

    // 3. Comandas
    try {
      const comandasResult = await this.comandaRepository.delete({ tenantId });
      deletedData.comandas = comandasResult.affected || 0;
    } catch (error) {
      this.logger.warn(`⚠️ Erro ao deletar comandas: ${error.message}`);
    }

    // 4. Mesas (via ambiente)
    await safeQuery(`
      DELETE FROM mesas 
      WHERE ambiente_id IN (SELECT id FROM ambientes WHERE tenant_id = $1)
    `, [tenantId], 'Deletar mesas');

    // 5. Produtos (via ambiente)
    await safeQuery(`
      DELETE FROM produtos 
      WHERE ambiente_id IN (SELECT id FROM ambientes WHERE tenant_id = $1)
    `, [tenantId], 'Deletar produtos');

    // 6. Ambientes
    const ambientesResult = await safeQuery(`
      DELETE FROM ambientes WHERE tenant_id = $1
    `, [tenantId], 'Deletar ambientes');
    deletedData.ambientes = ambientesResult[1] || 0;

    // 7. Funcionários (por tenantId ou empresaId ou via empresa.slug)
    const funcionariosResult = await safeQuery(`
      DELETE FROM funcionarios 
      WHERE tenant_id = $1 
         OR empresa_id = $1 
         OR empresa_id IN (SELECT id FROM empresas WHERE slug = $2)
    `, [tenantId, tenant.slug], 'Deletar funcionários');
    deletedData.funcionarios = funcionariosResult[1] || 0;

    // 8. Empresa
    const empresaResult = await safeQuery(`
      DELETE FROM empresas WHERE slug = $1
    `, [tenant.slug], 'Deletar empresa');
    deletedData.empresa = (empresaResult[1] || 0) > 0;

    // 9. Tenant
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
    const trialExpirando7d = await this.tenantRepository
      .createQueryBuilder('t')
      .where('t.status = :status', { status: TenantStatus.TRIAL })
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
  ): Promise<Empresa> {
    this.logger.log(`✏️ Atualizando empresa do tenant ${tenantId}`);

    const tenant = await this.tenantRepository.findOne({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant não encontrado');

    const empresa = await this.empresaRepository.findOne({ where: { slug: tenant.slug } });
    if (!empresa) throw new NotFoundException('Empresa não encontrada para este tenant');

    if (data.nomeFantasia !== undefined) empresa.nomeFantasia = data.nomeFantasia;
    if (data.razaoSocial !== undefined) empresa.razaoSocial = data.razaoSocial;
    if (data.cnpj !== undefined) empresa.cnpj = data.cnpj;
    if (data.telefone !== undefined) empresa.telefone = data.telefone;
    if (data.email !== undefined) empresa.email = data.email;
    if (data.endereco !== undefined) empresa.endereco = data.endereco;

    await this.empresaRepository.save(empresa);
    this.logger.log(`✅ Empresa do tenant ${tenant.slug} atualizada`);
    return empresa;
  }
}
