import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Inject,
  Optional,
  Scope,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';
import { REQUEST } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import { TenantContextService } from '../../common/tenant/tenant-context.service';
import { Pedido } from './entities/pedido.entity';
import { ComandaStatus } from '../comanda/entities/comanda.entity';
import { CreatePedidoDto } from './dto/create-pedido.dto';
import { CreatePedidoGarcomDto } from './dto/create-pedido-garcom.dto';
import { UpdatePedidoDto } from './dto/update-pedido.dto';
import { ItemPedido } from './entities/item-pedido.entity';
import { RetiradaItem } from './entities/retirada-item.entity';
import { UpdateItemPedidoStatusDto } from './dto/update-item-pedido-status.dto';
import { DeixarNoAmbienteDto } from './dto/deixar-no-ambiente.dto';
import { MarcarEntregueDto } from './dto/marcar-entregue.dto';
import { RetirarItemDto } from './dto/retirar-item.dto';
import { PedidoStatus } from './enums/pedido-status.enum';
import { PedidosGateway } from './pedidos.gateway';
import { Ambiente } from '../ambiente/entities/ambiente.entity';
import { PaginationDto, PaginatedResponse } from '../../common/dto/pagination.dto';
import { CacheInvalidationService } from '../../cache/cache-invalidation.service';
import Decimal from 'decimal.js';
import { PedidoRepository } from './pedido.repository';
import { ItemPedidoRepository } from './item-pedido.repository';
import { RetiradaItemRepository } from './retirada-item.repository';
import { ComandaRepository } from '../comanda/comanda.repository';
import { ProdutoRepository } from '../produto/produto.repository';
import { AmbienteRepository } from '../ambiente/ambiente.repository';
import { FuncionarioRepository } from '../funcionario/funcionario.repository';
import { TurnoRepository } from '../turno/turno.repository';
import { isEmployeeSessionExpired } from '../../auth/helpers/employee-session.helper';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { TenantRecoveryMaintenanceCoordinator } from '../tenant-recovery/tenant-recovery-maintenance-coordinator';

const DEBUG_ITEM_PRESO_ID = '49d6dab0-0264-4a1f-aa81-53e96c834df0';

type RetirarItemErrorCode =
  | 'ITEM_NOT_READY'
  | 'ITEM_ALREADY_TAKEN'
  | 'NO_ACTIVE_SHIFT'
  | 'TENANT_MISMATCH'
  | 'STALE_READY_ITEM';

@Injectable({ scope: Scope.REQUEST })
export class PedidoService {
  private readonly logger = new Logger(PedidoService.name);

  // Construtor refatorado para usar repositórios tenant-aware
  constructor(
    private readonly pedidoRepository: PedidoRepository,
    private readonly itemPedidoRepository: ItemPedidoRepository,
    private readonly retiradaItemRepository: RetiradaItemRepository,
    private readonly comandaRepository: ComandaRepository,
    private readonly produtoRepository: ProdutoRepository,
    private readonly ambienteRepository: AmbienteRepository,
    private readonly funcionarioRepository: FuncionarioRepository,
    private readonly turnoRepository: TurnoRepository,
    private readonly pedidosGateway: PedidosGateway,
    @Inject(CACHE_MANAGER)
    private cacheManager: Cache,
    private readonly cacheInvalidationService: CacheInvalidationService,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly maintenanceCoordinator: TenantRecoveryMaintenanceCoordinator,
    @Optional() private readonly tenantContext?: TenantContextService,
    @Optional() @Inject(REQUEST) private readonly request?: any,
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
    const requestTenantId = this.request?.tenant?.id;
    if (requestTenantId) return requestTenantId;
    const userTenantId = this.request?.user?.tenantId;
    if (userTenantId) return userTenantId;
    return this.request?.headers?.['x-tenant-id'] || null;
  }

  private async withTenantWriteAdmission<T>(
    tenantId: string | null | undefined,
    operation: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    if (typeof tenantId !== 'string' || !tenantId.trim()) {
      throw new ForbiddenException('Tenant context is required for retirada writes.');
    }
    const admission = await this.maintenanceCoordinator.acquireWriteAdmission(tenantId);
    try {
      return await this.dataSource.transaction(async (manager) => {
        await manager.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
        return operation(manager);
      });
    } finally {
      await admission.release();
    }
  }

  private createRetirarItemBadRequest(
    message: string,
    errorCode: RetirarItemErrorCode,
  ): BadRequestException {
    return new BadRequestException({
      message,
      errorCode,
      cause: errorCode,
    });
  }

  private logRetirarItemAudit(
    stage: string,
    data: Record<string, unknown>,
  ): void {
    this.logger.warn(
      JSON.stringify({
        event: 'pedido_item_retirar_audit',
        stage,
        ...data,
      }),
    );
  }

  /**
   * Gera chave de cache com namespace do tenant
   */
  private async getCacheKey(params: string): Promise<string | null> {
    const tenantId = this.getTenantId();
    if (!tenantId) return null;
    return this.cacheInvalidationService.generateCacheKey('pedidos', params, tenantId);
  }

  private async invalidarCachePedidos(tenantId?: string): Promise<void> {
    const effectiveTenantId = tenantId || this.getTenantId();
    if (!effectiveTenantId) {
      this.logger.warn('PedidoService: nao foi possivel invalidar cache de pedidos sem tenant');
      return;
    }
    await this.cacheInvalidationService.invalidatePattern(`pedidos:${effectiveTenantId}:*`);
  }

  /**
   * Cria pedido a partir do fluxo público do cliente (cardápio via QR Code).
   * Usa SEMPRE rawRepository para evitar ForbiddenException de getTenantId()
   * em contexto sem usuário autenticado.
   */
  async createFromCliente(createPedidoDto: CreatePedidoDto): Promise<Pedido> {
    const { comandaId, itens } = createPedidoDto;

    this.logger.log(
      `📝 [Público] Criando pedido do cliente | Comanda: ${comandaId} | ${itens.length} itens`,
    );

    const comanda = await this.comandaRepository.rawRepository.findOne({
      where: { id: comandaId },
      relations: ['mesa', 'cliente', 'paginaEvento'],
    });

    this.logger.debug(`📋 Comanda | id: ${comanda?.id} | tenantId: ${comanda?.tenantId || 'NULL'}`);

    if (!comanda) {
      throw new NotFoundException(`Comanda com ID "${comandaId}" não encontrada.`);
    }
    if (comanda.status !== ComandaStatus.ABERTA) {
      throw new BadRequestException(
        'Não é possível criar pedidos em uma comanda que não está aberta.',
      );
    }
    if (!itens || itens.length === 0) {
      throw new BadRequestException('Um pedido não pode ser criado sem itens.');
    }

    const produtoIds = itens.map(item => item.produtoId);
    const produtos = await this.produtoRepository.rawRepository.find({
      where: { id: In(produtoIds), tenantId: comanda.tenantId } as any,
    });
    const produtoMap = new Map(produtos.map(p => [p.id, p]));

    const itensPedido = itens.map(itemDto => {
      const produto = produtoMap.get(itemDto.produtoId);
      if (!produto) {
        throw new NotFoundException(`Produto com ID "${itemDto.produtoId}" não encontrado.`);
      }
      return this.itemPedidoRepository.rawRepository.create({
        produto,
        quantidade: itemDto.quantidade,
        precoUnitario: produto.preco,
        observacao: itemDto.observacao,
        status: PedidoStatus.FEITO,
        tenantId: comanda.tenantId,
      });
    });

    const total = itensPedido.reduce((sum, item) => {
      return sum.plus(new Decimal(item.quantidade).times(new Decimal(item.precoUnitario)));
    }, new Decimal(0));

    const pedido = this.pedidoRepository.rawRepository.create({
      comanda,
      itens: itensPedido,
      total: total.toNumber(),
      status: PedidoStatus.FEITO,
      tenantId: comanda.tenantId,
    });

    const novoPedido = await this.pedidoRepository.rawRepository.save(pedido);
    const pedidoCompleto = await this.findOnePublic(novoPedido.id);

    this.logger.log(
      `✅ [Público] Pedido criado | ID: ${pedidoCompleto.id} | Total: R$ ${total.toFixed(2)}`,
    );

    await this.cacheInvalidationService.invalidatePedidos();
    if (comanda.tenantId) {
      await this.cacheInvalidationService.invalidatePattern(`pedidos:${comanda.tenantId}:*`);
    }

    this.pedidosGateway.emitNovoPedido(pedidoCompleto);
    return pedidoCompleto;
  }

  async create(createPedidoDto: CreatePedidoDto): Promise<Pedido> {
    const { comandaId, itens } = createPedidoDto;

    this.logger.log(
      `📝 Criando novo pedido | Comanda: ${comandaId} | ${itens.length} itens`,
    );

    // Usar rawRepository para rotas públicas (sem tenant)
    const tenantId = this.getTenantId();
    const comanda = tenantId 
      ? await this.comandaRepository.findOne({ where: { id: comandaId } })
      : await this.comandaRepository.rawRepository.findOne({ 
          where: { id: comandaId },
          relations: ['mesa', 'cliente', 'paginaEvento'],
          select: {
            id: true,
            status: true,
            tenantId: true, // ✅ IMPORTANTE: Carregar tenantId explicitamente!
            mesa: { id: true, numero: true },
            cliente: { id: true, nome: true },
            paginaEvento: { id: true },
          },
        });
    
    // ✅ DEBUG: Log para verificar se tenantId foi carregado
    this.logger.debug(`📋 Comanda carregada | id: ${comanda?.id} | tenantId: ${comanda?.tenantId || 'NULL'}`);
    
    if (!comanda) {
      this.logger.warn(
        `⚠️ Tentativa de criar pedido para comanda inexistente: ${comandaId}`,
      );
      throw new NotFoundException(
        `Comanda com ID "${comandaId}" não encontrada.`,
      );
    }
    if (comanda.status !== ComandaStatus.ABERTA) {
      throw new BadRequestException(
        'Não é possível criar pedidos em uma comanda que não está aberta.',
      );
    }
    if (!itens || itens.length === 0) {
      this.logger.warn(
        `⚠️ Tentativa de criar pedido sem itens | Comanda: ${comandaId}`,
      );
      throw new BadRequestException('Um pedido não pode ser criado sem itens.');
    }

    // ✅ OTIMIZAÇÃO: Buscar todos os produtos de uma vez (resolve N+1 query)
    const produtoIds = itens.map(item => item.produtoId);
    const produtos = tenantId
      ? await this.produtoRepository.findByIds(produtoIds)
      : await this.produtoRepository.rawRepository.findByIds(produtoIds);
    
    // Criar mapa para lookup O(1)
    const produtoMap = new Map(produtos.map(p => [p.id, p]));
    
    // Validar e criar itens
    // Para rotas públicas (sem tenant), usar rawRepository.create() para evitar erro de tenant
    const itensPedido = itens.map(itemDto => {
      const produto = produtoMap.get(itemDto.produtoId);
      if (!produto) {
        this.logger.warn(
          `⚠️ Tentativa de criar item de pedido para produto inexistente: ${itemDto.produtoId}`,
        );
        throw new NotFoundException(
          `Produto com ID "${itemDto.produtoId}" não encontrado.`,
        );
      }
      
      const itemData = {
        produto,
        quantidade: itemDto.quantidade,
        precoUnitario: produto.preco,
        observacao: itemDto.observacao,
        status: PedidoStatus.FEITO,
        tenantId: comanda.tenantId, // Herdar tenant da comanda
      };
      
      return tenantId
        ? this.itemPedidoRepository.create(itemData)
        : this.itemPedidoRepository.rawRepository.create(itemData);
    });

    // Usar Decimal.js para cálculos monetários precisos
    const total = itensPedido.reduce((sum, item) => {
      const itemTotal = new Decimal(item.quantidade).times(
        new Decimal(item.precoUnitario),
      );
      return sum.plus(itemTotal);
    }, new Decimal(0));

    // Criar pedido - para rotas públicas, usar rawRepository e herdar tenant da comanda
    const pedidoData = {
      comanda,
      itens: itensPedido,
      total: total.toNumber(),
      status: PedidoStatus.FEITO,
      tenantId: comanda.tenantId, // Herdar tenant da comanda
    };
    
    const pedido = tenantId
      ? this.pedidoRepository.create(pedidoData)
      : this.pedidoRepository.rawRepository.create(pedidoData);

    // Para rotas públicas, usar rawRepository.save() também
    const novoPedido = tenantId
      ? await this.pedidoRepository.save(pedido)
      : await this.pedidoRepository.rawRepository.save(pedido);
    
    // Usar método público ou privado dependendo se há tenant
    const pedidoCompleto = tenantId 
      ? await this.findOne(novoPedido.id)
      : await this.findOnePublic(novoPedido.id);

    this.logger.log(
      `✅ Pedido criado com sucesso | ID: ${pedidoCompleto.id} | Total: R$ ${total.toFixed(2)} | Itens: ${itensPedido.length}`,
    );

    // Invalidar cache após criar pedido
    await this.cacheInvalidationService.invalidatePedidos();
    // Fallback explícito: usa tenantId da comanda para garantir invalidação em rotas públicas
    // (PedidoService.getTenantId() não verifica request.tenant.id, podendo retornar null)
    if (comanda.tenantId) {
      await this.cacheInvalidationService.invalidatePattern(`pedidos:${comanda.tenantId}:*`);
    }

    this.pedidosGateway.emitNovoPedido(pedidoCompleto);

    return pedidoCompleto;
  }

  /**
   * Busca um pedido por ID usando rawRepository (para rotas públicas)
   * ✅ CORREÇÃO: Inclui select explícito para tenantId para WebSocket funcionar
   */
  private async findOnePublic(id: string): Promise<Pedido> {
    const pedido = await this.pedidoRepository.rawRepository.findOne({
      where: { id },
      relations: [
        'comanda',
        'comanda.mesa',
        'comanda.cliente',
        'comanda.pontoEntrega',
        'itens',
        'itens.produto',
        'itens.produto.ambiente',
      ],
    });
    if (!pedido) {
      throw new NotFoundException(`Pedido com ID "${id}" não encontrado.`);
    }
    
    // ✅ CORREÇÃO: Se tenantId não veio, herda da comanda
    if (!pedido.tenantId && pedido.comanda?.tenantId) {
      pedido.tenantId = pedido.comanda.tenantId;
      this.logger.debug(`📋 TenantId herdado da comanda: ${pedido.tenantId}`);
    }
    
    return pedido;
  }

  // ✅ NOVO: Criar pedido pelo garçom (com criação automática de comanda)
  async createPedidoGarcom(
    dto: CreatePedidoGarcomDto,
    executorId: string,
  ): Promise<Pedido> {
    const { clienteId, mesaId, itens } = dto;

    this.logger.log(
      `👨‍🍳 Garçom criando pedido | Garçom: ${executorId} | Cliente: ${clienteId} | ${itens.length} itens`,
    );

    // Busca ou cria comanda para o cliente
    let comanda = await this.comandaRepository.findOne({
      where: {
        cliente: { id: clienteId },
        status: ComandaStatus.ABERTA,
      },
      relations: ['cliente', 'mesa'],
    });

    // Se não existe comanda aberta, cria uma nova
    if (!comanda) {
      this.logger.log(`📋 Criando nova comanda para cliente ${clienteId}`);

      const novaComanda = this.comandaRepository.create({
        cliente: { id: clienteId } as any,
        mesa: mesaId ? ({ id: mesaId } as any) : null,
        status: ComandaStatus.ABERTA,
      });

      comanda = await this.comandaRepository.save(novaComanda);
      this.logger.log(`✅ Comanda criada | ID: ${comanda.id}`);
    } else {
      this.logger.log(`📋 Usando comanda existente | ID: ${comanda.id}`);
    }

    // Valida itens
    if (!itens || itens.length === 0) {
      throw new BadRequestException('Um pedido não pode ser criado sem itens.');
    }

    // Cria itens do pedido
    const itensPedidoPromise = itens.map(async (itemDto) => {
      const produto = await this.produtoRepository.findOne({
        where: { id: itemDto.produtoId },
      });
      if (!produto) {
        throw new NotFoundException(
          `Produto com ID "${itemDto.produtoId}" não encontrado.`,
        );
      }
      return this.itemPedidoRepository.create({
        produto,
        quantidade: itemDto.quantidade,
        precoUnitario: produto.preco,
        observacao: itemDto.observacao,
        status: PedidoStatus.FEITO,
      });
    });

    const itensPedido = await Promise.all(itensPedidoPromise);

    // Calcula total
    const total = itensPedido.reduce((sum, item) => {
      const itemTotal = new Decimal(item.quantidade).times(
        new Decimal(item.precoUnitario),
      );
      return sum.plus(itemTotal);
    }, new Decimal(0));

    // Cria pedido
    const pedido = this.pedidoRepository.create({
      comanda,
      itens: itensPedido,
      total: total.toNumber(),
      status: PedidoStatus.FEITO,
      criadoPorId: executorId,
      criadoPorTipo: 'GARCOM',
    });

    const novoPedido = await this.pedidoRepository.save(pedido);
    const pedidoCompleto = await this.findOne(novoPedido.id);

    this.logger.log(
      `✅ Pedido pelo garçom criado | ID: ${pedidoCompleto.id} | Garçom: ${executorId} | Total: R$ ${total.toFixed(2)}`,
    );

    // Invalidar cache após criar pedido
    await this.cacheInvalidationService.invalidatePedidos();

    this.pedidosGateway.emitNovoPedido(pedidoCompleto);

    return pedidoCompleto;
  }

  async findAll(filters?: {
    ambienteId?: string;
    status?: string;
    comandaId?: string;
  }): Promise<Pedido[]> {
    const { ambienteId, status, comandaId } = filters || {};
    
    // Cache key baseado nos filtros com namespace do tenant
    const cacheKey = await this.getCacheKey(`amb:${ambienteId || 'all'}:st:${status || 'all'}:cmd:${comandaId || 'all'}`);
    
    // Tentar buscar do cache (apenas se tenant disponível)
    if (cacheKey) {
      const cached = await this.cacheManager.get<Pedido[]>(cacheKey);
      if (cached) {
        this.logger.debug(`🎯 Cache HIT: ${cacheKey}`);
        return cached;
      }
      this.logger.debug(`❌ Cache MISS: ${cacheKey}`);
    }

    const queryBuilder = this.pedidoRepository
      .createQueryBuilder('pedido')
      .leftJoinAndSelect('pedido.comanda', 'comanda')
      .leftJoinAndSelect('comanda.mesa', 'mesa')
      .leftJoinAndSelect('comanda.cliente', 'cliente')
      .leftJoinAndSelect('comanda.pontoEntrega', 'pontoEntrega')
      .leftJoinAndSelect('pedido.itens', 'itemPedido')
      .leftJoinAndSelect('itemPedido.produto', 'produto')
      .leftJoinAndSelect('produto.ambiente', 'ambiente')
      .leftJoinAndSelect('itemPedido.ambienteRetirada', 'ambienteRetirada')
      .leftJoinAndSelect('itemPedido.retiradoPorGarcom', 'retiradoPorGarcom')
      .leftJoinAndSelect('itemPedido.garcomEntrega', 'garcomEntrega')
      .leftJoinAndSelect('pedido.criadoPor', 'criadoPor')
      .leftJoinAndSelect('pedido.entreguePor', 'entreguePor')
      .select([
        'pedido',
        'comanda',
        'mesa',
        'cliente',
        'pontoEntrega',
        'itemPedido',
        'itemPedido.tempoEntregaMinutos',
        'itemPedido.tempoEntregaFinalMinutos',
        'itemPedido.tempoReacaoMinutos',
        'itemPedido.tempoPreparoMinutos',
        'itemPedido.entregueEm',
        'itemPedido.prontoEm',
        'itemPedido.retiradoEm',
        'produto',
        'ambiente',
        'ambienteRetirada',
        'retiradoPorGarcom.id',
        'retiradoPorGarcom.nome',
        'garcomEntrega.id',
        'garcomEntrega.nome',
        'criadoPor.id',
        'criadoPor.nome',
        'entreguePor.id',
        'entreguePor.nome',
      ]);

    // 🔒 CORREÇÃO: Usar andWhere ao invés de where para NÃO sobrescrever o filtro de tenant
    // O createQueryBuilder do BaseTenantRepository já adiciona WHERE pedido.tenantId = :tenantId
    // Usar .where() substitui esse WHERE, causando vazamento de dados entre tenants!
    
    // Filtro por status específico ou padrão
    if (status) {
      queryBuilder.andWhere('itemPedido.status = :status', { status });
    } else {
      queryBuilder.andWhere('itemPedido.status IN (:...statuses)', {
        statuses: [
          PedidoStatus.FEITO,
          PedidoStatus.EM_PREPARO,
          PedidoStatus.QUASE_PRONTO,
          PedidoStatus.PRONTO,
          PedidoStatus.RETIRADO,
          PedidoStatus.ENTREGUE,
          PedidoStatus.DEIXADO_NO_AMBIENTE,
        ],
      });
    }

    // Filtro por comanda
    if (comandaId) {
      queryBuilder.andWhere('comanda.id = :comandaId', { comandaId });
    }

    queryBuilder.orderBy('pedido.data', 'ASC');

    if (ambienteId) {
      queryBuilder.andWhere('ambiente.id = :ambienteId', { ambienteId });
    }

    const pedidos = await queryBuilder.getMany();
    let pedidosFiltrados = pedidos;

    if (ambienteId) {
      // Log para debug: quantos itens ANTES do filtro
      const totalItensAntesFiltro = pedidos.reduce(
        (sum, p) => sum + p.itens.length,
        0,
      );
      const statusAntes = pedidos
        .flatMap((p) => p.itens)
        .reduce(
          (acc, item) => {
            acc[item.status] = (acc[item.status] || 0) + 1;
            return acc;
          },
          {} as Record<string, number>,
        );
      this.logger.debug(
        `📊 ANTES do filtro JS | Pedidos: ${pedidos.length} | Total Itens: ${totalItensAntesFiltro} | Status: ${JSON.stringify(statusAntes)}`,
      );

      pedidosFiltrados = pedidos
        .map((pedido) => ({
          ...pedido,
          itens: pedido.itens.filter(
            (item) => item.produto.ambiente?.id === ambienteId,
          ),
        }))
        .filter((pedido) => pedido.itens.length > 0);

      const totalItensDepoisFiltro = pedidosFiltrados.reduce(
        (sum, p) => sum + p.itens.length,
        0,
      );
      const statusDepois = pedidosFiltrados
        .flatMap((p) => p.itens)
        .reduce(
          (acc, item) => {
            acc[item.status] = (acc[item.status] || 0) + 1;
            return acc;
          },
          {} as Record<string, number>,
        );
      this.logger.debug(
        `🔍 DEPOIS do filtro JS | Ambiente: ${ambienteId} | Pedidos: ${pedidosFiltrados.length} | Total Itens: ${totalItensDepoisFiltro} | Status: ${JSON.stringify(statusDepois)}`,
      );
    }

    // Armazenar no cache por 2 minutos (apenas se tenant disponível)
    if (cacheKey) {
      await this.cacheManager.set(cacheKey, pedidosFiltrados, 120000);
      CacheInvalidationService.trackKey(cacheKey);
    }

    return pedidosFiltrados;
  }
  //----------------------------------------------------------
  async findOne(id: string): Promise<Pedido> {
    const relations = [
      'comanda',
      'comanda.mesa',
      'comanda.cliente',
      'comanda.pontoEntrega',
      'itens',
      'itens.produto',
      'itens.produto.ambiente',
    ];

    // Primeiro tenta com filtro de tenant
    let pedido = await this.pedidoRepository.findOne({
      where: { id },
      relations,
    });

    // Se não encontrou com filtro de tenant, busca sem filtro (pode ter tenantId null)
    if (!pedido) {
      this.logger.warn(
        `⚠️ Pedido não encontrado com filtro de tenant, tentando rawRepository: ${id}`,
      );
      
      pedido = await this.pedidoRepository.rawRepository.findOne({
        where: { id },
        relations,
      });
      
      // Se encontrou com rawRepository, corrige o tenantId
      if (pedido) {
        const currentTenantId = this.getTenantId();
        if (!pedido.tenantId && currentTenantId) {
          this.logger.warn(
            `🔧 Corrigindo tenantId do pedido ${id} para: ${currentTenantId}`,
          );
          pedido.tenantId = currentTenantId;
          // Salva para corrigir o tenantId permanentemente
          await this.pedidoRepository.rawRepository.save(pedido);
          this.logger.log(`✅ TenantId do pedido corrigido!`);
        }
      }
    }

    if (!pedido) {
      throw new NotFoundException(`Pedido com ID "${id}" não encontrado.`);
    }
    return pedido;
  }

  /**
   * Valida transição de status de um item de pedido.
   * Retornos, entregas e "deixado no ambiente" só podem ocorrer pelos métodos dedicados.
   */
  private validarTransicaoStatus(
    statusAtual: PedidoStatus,
    statusNovo: PedidoStatus,
  ): void {
    // Estados finais não permitem alteração
    const statusFinais = [
      PedidoStatus.ENTREGUE,
      PedidoStatus.DEIXADO_NO_AMBIENTE,
      PedidoStatus.CANCELADO,
    ];
    if (statusFinais.includes(statusAtual)) {
      throw new BadRequestException(
        `Item em status ${statusAtual} não pode ser alterado.`,
      );
    }

    // Retirada, entrega e deixado no ambiente só são permitidos pelos métodos específicos
    if (
      statusNovo === PedidoStatus.RETIRADO ||
      statusNovo === PedidoStatus.ENTREGUE ||
      statusNovo === PedidoStatus.DEIXADO_NO_AMBIENTE
    ) {
      throw new BadRequestException(
        `Transição para ${statusNovo} não é permitida via atualização de status. Use o endpoint específico.`,
      );
    }

    const transicoesValidas: Record<PedidoStatus, PedidoStatus[]> = {
      [PedidoStatus.FEITO]: [
        PedidoStatus.EM_PREPARO,
        PedidoStatus.CANCELADO,
      ],
      [PedidoStatus.EM_PREPARO]: [
        PedidoStatus.QUASE_PRONTO,
        PedidoStatus.PRONTO,
        PedidoStatus.CANCELADO,
        PedidoStatus.FEITO,
      ],
      [PedidoStatus.QUASE_PRONTO]: [
        PedidoStatus.PRONTO,
        PedidoStatus.EM_PREPARO,
        PedidoStatus.CANCELADO,
      ],
      [PedidoStatus.PRONTO]: [
        PedidoStatus.EM_PREPARO,
        PedidoStatus.CANCELADO,
      ],
      [PedidoStatus.RETIRADO]: [],
      [PedidoStatus.ENTREGUE]: [],
      [PedidoStatus.DEIXADO_NO_AMBIENTE]: [],
      [PedidoStatus.CANCELADO]: [],
    };

    if (!transicoesValidas[statusAtual]?.includes(statusNovo)) {
      throw new BadRequestException(
        `Transição de status inválida: ${statusAtual} → ${statusNovo}.`,
      );
    }
  }

  /**
   * Calcula o status agregado do pedido com base nos status dos itens.
   * Prioridade: RETIRADO > PRONTO > QUASE_PRONTO > EM_PREPARO > FEITO.
   * Estados finais (ENTREGUE/CANCELADO/DEIXADO_NO_AMBIENTE) só dominam se todos os itens estiverem neles.
   */
  private calcularStatusPedido(itens: ItemPedido[]): PedidoStatus {
    if (!itens?.length) {
      return PedidoStatus.FEITO;
    }

    const todos = (status: PedidoStatus) =>
      itens.every((item) => item.status === status);

    if (todos(PedidoStatus.CANCELADO)) {
      return PedidoStatus.CANCELADO;
    }

    if (todos(PedidoStatus.DEIXADO_NO_AMBIENTE)) {
      return PedidoStatus.DEIXADO_NO_AMBIENTE;
    }

    if (todos(PedidoStatus.ENTREGUE)) {
      return PedidoStatus.ENTREGUE;
    }

    const todosFinalizados = itens.every((item) =>
      [
        PedidoStatus.ENTREGUE,
        PedidoStatus.CANCELADO,
        PedidoStatus.DEIXADO_NO_AMBIENTE,
      ].includes(item.status),
    );
    if (todosFinalizados) {
      return PedidoStatus.ENTREGUE;
    }

    const prioridade = [
      PedidoStatus.RETIRADO,
      PedidoStatus.PRONTO,
      PedidoStatus.QUASE_PRONTO,
      PedidoStatus.EM_PREPARO,
      PedidoStatus.FEITO,
    ];

    for (const status of prioridade) {
      if (itens.some((item) => item.status === status)) {
        return status;
      }
    }

    return PedidoStatus.FEITO;
  }

  async updateItemStatus(
    itemPedidoId: string,
    updateDto: UpdateItemPedidoStatusDto,
  ): Promise<ItemPedido> {
    // A busca tenant-aware define a visibilidade normal do item.
    let itemPedido = await this.itemPedidoRepository.findOne({
      where: { id: itemPedidoId },
      relations: ['pedido', 'produto'],
    });

    // Legado: permitir reparar tenant_id nulo somente se o pedido pai confirmar
    // o tenant atual. Um item com tenant preenchido de outro tenant nunca pode
    // seguir ao save(), pois BaseTenantRepository injeta o tenant do request.
    if (!itemPedido) {
      const itemGlobal = await this.itemPedidoRepository.rawRepository.findOne({
        where: { id: itemPedidoId },
        relations: ['pedido', 'produto'],
      });
      if (itemGlobal) {
        const currentTenantId = this.getTenantId();
        if (itemGlobal.tenantId && itemGlobal.tenantId !== currentTenantId) {
          throw new NotFoundException(
            `Item de pedido com ID "${itemPedidoId}" não encontrado.`,
          );
        }
        if (
          !itemGlobal.tenantId &&
          currentTenantId &&
          itemGlobal.pedido?.tenantId === currentTenantId
        ) {
          itemGlobal.tenantId = currentTenantId;
          await this.itemPedidoRepository.rawRepository.save(itemGlobal);
        } else if (!itemGlobal.tenantId) {
          throw new NotFoundException(
            `Item de pedido com ID "${itemPedidoId}" não encontrado.`,
          );
        }
        itemPedido = itemGlobal;
      }
    }

    if (!itemPedido) {
      this.logger.warn(
        `⚠️ Tentativa de atualizar status de item inexistente: ${itemPedidoId}`,
      );
      throw new NotFoundException(
        `Item de pedido com ID "${itemPedidoId}" não encontrado.`,
      );
    }

    // O vínculo item→pedido também precisa pertencer ao tenant atual. A FK
    // histórica valida apenas pedidoId, então não podemos confiar só no filtro
    // tenant-aware do item antes de atualizar o agregado ou emitir eventos.
    const currentTenantId = this.getTenantId();
    if (
      !currentTenantId ||
      itemPedido.tenantId !== currentTenantId ||
      itemPedido.pedido?.tenantId !== currentTenantId
    ) {
      throw new NotFoundException(
        `Item de pedido com ID "${itemPedidoId}" não encontrado.`,
      );
    }
    const pedidoVinculado = await this.pedidoRepository.findOne({
      where: { id: itemPedido.pedido.id },
    });
    if (!pedidoVinculado || pedidoVinculado.tenantId !== currentTenantId) {
      throw new NotFoundException(
        `Item de pedido com ID "${itemPedidoId}" não encontrado.`,
      );
    }

    const statusAnterior = itemPedido.status;

    // Valida máquina de estados antes de alterar
    this.validarTransicaoStatus(statusAnterior, updateDto.status);

    itemPedido.status = updateDto.status;

    // Registra timestamps para cálculo de tempo de preparo
    const agora = new Date();
    if (
      updateDto.status === PedidoStatus.EM_PREPARO &&
      !itemPedido.iniciadoEm
    ) {
      itemPedido.iniciadoEm = agora;
      this.logger.log(
        `⏱️ Preparo iniciado: ${itemPedido.produto?.nome || 'Produto'}`,
      );
    } else if (
      updateDto.status === PedidoStatus.PRONTO &&
      !itemPedido.prontoEm
    ) {
      itemPedido.prontoEm = agora;
      const tempoPreparo = itemPedido.iniciadoEm
        ? Math.round(
            (agora.getTime() - itemPedido.iniciadoEm.getTime()) / 60000,
          )
        : null;
      this.logger.log(
        `✅ Item pronto: ${itemPedido.produto?.nome || 'Produto'} | Tempo: ${tempoPreparo || '?'} min`,
      );
    } else if (
      updateDto.status === PedidoStatus.ENTREGUE &&
      !itemPedido.entregueEm
    ) {
      itemPedido.entregueEm = agora;
      const tempoTotal = itemPedido.iniciadoEm
        ? Math.round(
            (agora.getTime() - itemPedido.iniciadoEm.getTime()) / 60000,
          )
        : null;
      this.logger.log(
        `🎉 Item entregue: ${itemPedido.produto?.nome || 'Produto'} | Tempo total: ${tempoTotal || '?'} min`,
      );
    }

    if (updateDto.status === PedidoStatus.CANCELADO) {
      itemPedido.motivoCancelamento = updateDto.motivoCancelamento;
      this.logger.warn(
        `🚫 Item cancelado: ${itemPedido.produto?.nome || 'Produto'} | Motivo: ${updateDto.motivoCancelamento}`,
      );
    } else {
      this.logger.log(
        `🔄 Status alterado: ${itemPedido.produto?.nome || 'Produto'} | ${statusAnterior} → ${updateDto.status}`,
      );
    }

    const itemAtualizado = await this.itemPedidoRepository.save(itemPedido);

    // Invalidar cache após atualizar status do item
    await this.cacheInvalidationService.invalidatePedidos();

    const pedidoPaiCompleto = await this.findOne(itemAtualizado.pedido.id);
    if (pedidoPaiCompleto.tenantId !== currentTenantId) {
      throw new NotFoundException(
        `Item de pedido com ID "${itemPedidoId}" não encontrado.`,
      );
    }

    // Atualiza status agregado do pedido
    if (pedidoPaiCompleto.itens) {
      const statusAnteriorPedido = pedidoPaiCompleto.status;
      const novoStatus = this.calcularStatusPedido(pedidoPaiCompleto.itens);
      if (novoStatus !== statusAnteriorPedido) {
        pedidoPaiCompleto.status = novoStatus;
        await this.pedidoRepository.save(pedidoPaiCompleto);
        this.logger.log(
          `📊 Status do pedido ${pedidoPaiCompleto.id} atualizado: ${statusAnteriorPedido} → ${novoStatus}`,
        );
      }
    }

    this.pedidosGateway.emitStatusAtualizado(pedidoPaiCompleto);

    return itemAtualizado;
  }

  async update(id: string, updatePedidoDto: UpdatePedidoDto): Promise<Pedido> {
    // TypeORM preload loads by primary key without tenant criteria. Confirmar
    // ownership com o repositório tenant-aware antes de permitir o preload,
    // que depois é salvo pelo contexto do tenant atual.
    const pedidoExistente = await this.pedidoRepository.findOne({
      where: { id },
    });
    if (!pedidoExistente) {
      throw new NotFoundException(`Pedido com ID "${id}" não encontrado.`);
    }

    const pedido = await this.pedidoRepository.preload({
      id,
      ...updatePedidoDto,
    });
    if (!pedido) {
      throw new NotFoundException(`Pedido com ID "${id}" não encontrado.`);
    }
    return this.pedidoRepository.save(pedido);
  }

  async remove(id: string): Promise<void> {
    const pedido = await this.findOne(id);
    await this.pedidoRepository.remove(pedido);
  }

  // ==================== NOVOS MÉTODOS ====================

  /**
   * Lista pedidos prontos para entrega (status PRONTO)
   * Formatado com informações de localização (Mesa ou Ponto de Entrega)
   */
  async findProntos(ambienteId?: string): Promise<any[]> {
    const queryBuilder = this.pedidoRepository
      .createQueryBuilder('pedido')
      .leftJoinAndSelect('pedido.comanda', 'comanda')
      .leftJoinAndSelect('comanda.mesa', 'mesa')
      .leftJoinAndSelect('mesa.ambiente', 'mesaAmbiente')
      .leftJoinAndSelect('comanda.pontoEntrega', 'pontoEntrega')
      .leftJoinAndSelect('pontoEntrega.mesaProxima', 'mesaProxima')
      .leftJoinAndSelect('pontoEntrega.ambientePreparo', 'ambientePreparo')
      .leftJoinAndSelect('comanda.cliente', 'cliente')
      .leftJoinAndSelect('pedido.itens', 'itemPedido')
      .leftJoinAndSelect('itemPedido.produto', 'produto')
      // 🔒 CORREÇÃO: Usar andWhere para NÃO sobrescrever filtro de tenant
      .andWhere('itemPedido.status = :status', { status: PedidoStatus.PRONTO })
      .andWhere('itemPedido.retiradoPorGarcomId IS NULL')
      .andWhere('(itemPedido.tenantId = pedido.tenantId OR itemPedido.tenantId IS NULL)')
      .orderBy('pedido.data', 'ASC');

    if (ambienteId) {
      queryBuilder
        .leftJoinAndSelect('produto.ambiente', 'produtoAmbiente')
        .andWhere('produtoAmbiente.id = :ambienteId', { ambienteId });
    }

    const pedidos = await queryBuilder.getMany();

    this.logger.log(
      `📋 Listando pedidos prontos | Ambiente: ${ambienteId || 'Todos'} | Quantidade: ${pedidos.length}`,
    );

    // Formata resposta com informações de localização
    return pedidos
      .map((pedido) => {
        const itensProntos = pedido.itens.filter(
          (item) =>
            item.status === PedidoStatus.PRONTO &&
            !item.retiradoPorGarcomId &&
            (!item.tenantId || item.tenantId === pedido.tenantId),
        );

        for (const item of itensProntos) {
          if (item.id === DEBUG_ITEM_PRESO_ID) {
            this.logRetirarItemAudit('find_prontos_debug_item', {
              itemPedidoId: item.id,
              itemStatus: item.status,
              itemTenantId: item.tenantId,
              pedidoTenantId: pedido.tenantId,
              retiradoPorGarcomId: item.retiradoPorGarcomId,
              garcomEntregaId: item.garcomEntregaId,
              requestTenantId: this.getTenantId(),
            });
          }
        }

        // Tempo de espera é calculado a partir do momento que o primeiro item pronto ficou pronto
        const prontoTimes = itensProntos
          .filter((item) => item.prontoEm)
          .map((item) => new Date(item.prontoEm!).getTime());
        const baseTempo = prontoTimes.length
          ? Math.min(...prontoTimes)
          : new Date(pedido.data).getTime();
        const tempoEspera = Math.floor(
          (Date.now() - baseTempo) / 60000,
        );

        return {
          pedidoId: pedido.id,
          comandaId: pedido.comanda.id,
          cliente: pedido.comanda.cliente?.nome || 'Cliente Avulso',
          local: pedido.comanda.mesa
            ? {
                tipo: 'MESA',
                mesa: {
                  numero: pedido.comanda.mesa.numero,
                  ambiente: pedido.comanda.mesa.ambiente?.nome,
                },
              }
            : {
                tipo: 'PONTO_ENTREGA',
                pontoEntrega: {
                  nome: pedido.comanda.pontoEntrega?.nome || 'N/A',
                  mesaProxima: pedido.comanda.pontoEntrega?.mesaProxima?.numero,
                  ambientePreparo:
                    pedido.comanda.pontoEntrega?.ambientePreparo?.nome,
                },
              },
          itens: itensProntos,
          tempoEspera: `${tempoEspera} min`,
          data: pedido.data,
        };
      })
      .filter((pedido) => pedido.itens.length > 0);
  }

  /**
   * Marca item como DEIXADO_NO_AMBIENTE quando cliente não é encontrado
   * Notifica cliente via WebSocket
   */
  async deixarNoAmbiente(
    itemPedidoId: string,
    executorId: string,
    dto: DeixarNoAmbienteDto,
  ): Promise<ItemPedido> {
    // Primeiro tenta com filtro de tenant
    let item = await this.itemPedidoRepository.findOne({
      where: { id: itemPedidoId },
      relations: [
        'pedido',
        'pedido.comanda',
        'pedido.comanda.mesa',
        'pedido.comanda.mesa.ambiente',
        'pedido.comanda.cliente',
        'pedido.comanda.pontoEntrega',
        'produto',
        'produto.ambiente',
        'ambienteRetirada',
      ],
    });

    // Se não encontrou com filtro de tenant, busca sem filtro (pode ter tenantId null)
    if (!item) {
      item = await this.itemPedidoRepository.rawRepository.findOne({
        where: { id: itemPedidoId },
        relations: [
          'pedido',
          'pedido.comanda',
          'pedido.comanda.mesa',
          'pedido.comanda.mesa.ambiente',
          'pedido.comanda.cliente',
          'pedido.comanda.pontoEntrega',
          'produto',
          'produto.ambiente',
          'ambienteRetirada',
        ],
      });

      // Corrige tenantId se necessário
      if (item && !item.tenantId) {
        const currentTenantId = this.getTenantId();
        if (currentTenantId) {
          this.logger.warn(`🔧 Corrigindo tenantId do item ${itemPedidoId}`);
          item.tenantId = currentTenantId;
        }
      }
    }

    if (!item) {
      this.logger.warn(
        `⚠️ Tentativa de deixar no ambiente - Item não encontrado: ${itemPedidoId}`,
      );
      throw new NotFoundException('Item de pedido não encontrado');
    }

    // O garçom precisa ter retirado o item antes de declarar cliente não encontrado
    if (item.status !== PedidoStatus.RETIRADO) {
      throw new BadRequestException(
        'Para declarar cliente não encontrado, o item precisa estar com status RETIRADO. ' +
          'Retire o item primeiro.',
      );
    }

    // Busca o garçom executor
    const garcom = await this.funcionarioRepository.findOne({
      where: { id: executorId },
    });

    if (!garcom) {
      throw new NotFoundException(
        `Garçom com ID "${executorId}" não encontrado.`,
      );
    }

    // Valida turno ativo (mesmo padrão de retirarItem/marcarComoEntregue)
    const turnoAtivo = await this.turnoRepository.findOne({
      where: {
        funcionarioId: executorId,
        ativo: true,
        checkOut: IsNull(),
      },
    });

    if (!turnoAtivo) {
      throw new BadRequestException(
        `Garçom ${garcom.nome} não possui turno ativo. ` +
          'Faça check-in antes de operar.',
        { cause: 'FORBIDDEN', description: 'Sem turno ativo' },
      );
    }

    // Valida posse: apenas o garçom que retirou pode declarar cliente não encontrado
    if (item.retiradoPorGarcomId && item.retiradoPorGarcomId !== executorId) {
      throw new BadRequestException(
        'Apenas o garçom que retirou o item pode marcar cliente não encontrado.',
        { cause: 'POSSE_VIOLADA' },
      );
    }

    const ambienteRetirada = item.ambienteRetirada;
    if (!ambienteRetirada) {
      throw new NotFoundException('Ambiente de retirada não encontrado');
    }

    const agora = new Date();
    const tempoReacaoMinutos = item.retiradoEm
      ? Math.round((agora.getTime() - new Date(item.retiradoEm).getTime()) / 60000)
      : null;

    // Atualiza item com autoria e timestamp
    item.status = PedidoStatus.DEIXADO_NO_AMBIENTE;
    item.deixadoPorGarcomId = executorId;
    item.deixadoNoAmbienteEm = agora;
    const tenantId = this.getTenantId() || item.tenantId;
    if (tenantId && item.tenantId && tenantId.toLowerCase() !== item.tenantId.toLowerCase()) {
      throw new ForbiddenException('Tenant context mismatch for item delivery update.');
    }
    await this.withTenantWriteAdmission(tenantId, async (manager) => {
      item.tenantId = item.tenantId || tenantId;
      await manager.getRepository(ItemPedido).save(item);
      await manager.getRepository(RetiradaItem).save({
        tenantId,
        itemPedidoId: item.id,
        garcomId: executorId,
        ambienteId: ambienteRetirada.id,
        retiradoEm: agora,
        tempoReacaoMinutos,
        observacao: `CLIENTE_NAO_ENCONTRADO: ${dto.motivo || 'Cliente não estava no local'}`,
      });
    });

    await this.invalidarCachePedidos(item.tenantId);

    this.logger.log(
      `📦 Item deixado no ambiente | Garçom: ${garcom.nome} | Produto: ${item.produto?.nome || 'Item'} | Motivo: ${dto.motivo || 'Cliente não encontrado'}`,
    );

    // Notifica via WebSocket para rooms corretas
    if (tenantId) {
      const comanda = item.pedido?.comanda;
      const payload = {
        tenantId,
        itemId: item.id,
        itemPedidoId: item.id,
        pedidoId: item.pedido.id,
        pedidoStatus: PedidoStatus.DEIXADO_NO_AMBIENTE,
        statusAnterior: PedidoStatus.RETIRADO,
        statusNovo: PedidoStatus.DEIXADO_NO_AMBIENTE,
        statusAtual: PedidoStatus.DEIXADO_NO_AMBIENTE,
        timestamps: {
          prontoEm: item.prontoEm,
          retiradoEm: item.retiradoEm,
          deixadoNoAmbienteEm: agora,
        },
        produto: {
          id: item.produto?.id,
          nome: item.produto?.nome,
          ambiente: item.produto?.ambiente
            ? {
                id: item.produto.ambiente.id,
                nome: item.produto.ambiente.nome,
              }
            : undefined,
        },
        produtoNome: item.produto?.nome,
        ambiente: ambienteRetirada.nome,
        ambienteId: ambienteRetirada.id,
        ambienteNome: ambienteRetirada.nome,
        ambienteRetirada: {
          id: ambienteRetirada.id,
          nome: ambienteRetirada.nome,
        },
        comanda: comanda
          ? {
              id: comanda.id,
              cliente: comanda.cliente
                ? {
                    id: comanda.cliente.id,
                    nome: comanda.cliente.nome,
                  }
                : null,
              mesa: comanda.mesa
                ? {
                    id: comanda.mesa.id,
                    numero: comanda.mesa.numero,
                    ambiente: comanda.mesa.ambiente?.nome,
                  }
                : null,
              pontoEntrega: comanda.pontoEntrega
                ? {
                    id: comanda.pontoEntrega.id,
                    nome: comanda.pontoEntrega.nome,
                  }
                : null,
            }
          : null,
        mensagem: `Seu pedido está pronto para retirada no ${ambienteRetirada.nome}`,
        garcom: { id: executorId, nome: garcom.nome },
        garcomId: executorId,
        garcomNome: garcom.nome,
        motivo: dto.motivo || 'Cliente não estava no local',
        tempoReacaoMinutos,
      };
      this.pedidosGateway.server
        .to(`tenant_${tenantId}`)
        .emit('item_deixado_no_ambiente', payload);
      this.pedidosGateway.server
        .to(`tenant_${tenantId}`)
        .emit('pedido_item_status_atualizado', payload);
      if (comanda) {
        const publicPayload = {
          itemId: item.id,
          pedidoId: item.pedido.id,
          comandaId: comanda.id,
          status: PedidoStatus.DEIXADO_NO_AMBIENTE,
          ambienteRetirada: {
            id: ambienteRetirada.id,
            nome: ambienteRetirada.nome,
          },
          produto: item.produto
            ? {
                id: item.produto.id,
                nome: item.produto.nome,
              }
            : undefined,
        };
        this.pedidosGateway.server
          .to(`public_comanda_${tenantId}_${comanda.id}`)
          .emit('item_deixado_no_ambiente', publicPayload);
        this.pedidosGateway.server
          .to(`comanda_${tenantId}_${comanda.id}`)
          .emit('item_deixado_no_ambiente', payload);
      }
    }

    // Atualiza status agregado do pedido
    const pedidoAtualizado = await this.pedidoRepository.findOne({
      where: { id: item.pedido.id },
      relations: ['itens'],
    });
    if (pedidoAtualizado?.itens?.length) {
      const statusAnteriorPedido = pedidoAtualizado.status;
      const novoStatus = this.calcularStatusPedido(pedidoAtualizado.itens);
      if (novoStatus !== statusAnteriorPedido) {
        pedidoAtualizado.status = novoStatus;
        await this.pedidoRepository.save(pedidoAtualizado);
        this.logger.log(
          `📊 Status do pedido ${pedidoAtualizado.id} atualizado: ${statusAnteriorPedido} → ${novoStatus}`,
        );
      }
    }

    return item;
  }

  /**
   * Lista todos os itens DEIXADO_NO_AMBIENTE aguardando retirada pelo cliente.
   * Inclui dados completos de cliente, mesa/ponto de entrega, comanda, pedido,
   * produto, ambiente de retirada, garçom que deixou e motivo.
   */
  async listarItensDeixadosNoAmbiente(): Promise<any[]> {
    this.logger.log('📋 Listando itens deixados no ambiente');

    const itens = await this.itemPedidoRepository.find({
      where: { status: PedidoStatus.DEIXADO_NO_AMBIENTE },
      relations: [
        'pedido',
        'pedido.comanda',
        'pedido.comanda.mesa',
        'pedido.comanda.mesa.ambiente',
        'pedido.comanda.pontoEntrega',
        'pedido.comanda.pontoEntrega.mesaProxima',
        'pedido.comanda.cliente',
        'produto',
        'produto.ambiente',
        'ambienteRetirada',
        'deixadoPorGarcom',
      ],
      order: { deixadoNoAmbienteEm: 'DESC' },
    });

    return itens.map((item) => ({
      itemId: item.id,
      tenantId: item.tenantId,
      status: item.status,
      quantidade: item.quantidade,
      observacao: item.observacao,
      motivo: item.motivoCancelamento,
      deixadoEm: item.deixadoNoAmbienteEm,
      deixadoPorGarcom: item.deixadoPorGarcom
        ? {
            id: item.deixadoPorGarcom.id,
            nome: item.deixadoPorGarcom.nome,
          }
        : null,
      ambienteRetirada: item.ambienteRetirada
        ? {
            id: item.ambienteRetirada.id,
            nome: item.ambienteRetirada.nome,
          }
        : null,
      produto: item.produto
        ? {
            id: item.produto.id,
            nome: item.produto.nome,
            ambiente: item.produto.ambiente?.nome,
          }
        : null,
      pedido: item.pedido
        ? {
            id: item.pedido.id,
            data: item.pedido.data,
            status: item.pedido.status,
          }
        : null,
      comanda: item.pedido?.comanda
        ? {
            id: item.pedido.comanda.id,
            cliente: item.pedido.comanda.cliente
              ? {
                  id: item.pedido.comanda.cliente.id,
                  nome: item.pedido.comanda.cliente.nome,
                }
              : null,
            mesa: item.pedido.comanda.mesa
              ? {
                  id: item.pedido.comanda.mesa.id,
                  numero: item.pedido.comanda.mesa.numero,
                  ambiente: item.pedido.comanda.mesa.ambiente?.nome,
                }
              : null,
            pontoEntrega: item.pedido.comanda.pontoEntrega
              ? {
                  id: item.pedido.comanda.pontoEntrega.id,
                  nome: item.pedido.comanda.pontoEntrega.nome,
                  mesaProxima: item.pedido.comanda.pontoEntrega.mesaProxima
                    ? item.pedido.comanda.pontoEntrega.mesaProxima.numero
                    : null,
                }
              : null,
          }
        : null,
    }));
  }

  /**
   * ✅ NOVO: Marca item como retirado pelo garçom
   */
  async retirarItem(
    itemPedidoId: string,
    executorId: string,
    _dto: RetirarItemDto,
  ): Promise<ItemPedido> {
    const requestTenantId = this.getTenantId();

    // Primeiro tenta com filtro de tenant
    let item = await this.itemPedidoRepository.findOne({
      where: { id: itemPedidoId },
      relations: ['pedido', 'pedido.comanda', 'produto', 'produto.ambiente'],
    });

    // Se não encontrou com filtro de tenant, busca sem filtro
    if (!item) {
      item = await this.itemPedidoRepository.rawRepository.findOne({
        where: { id: itemPedidoId },
        relations: ['pedido', 'pedido.comanda', 'produto', 'produto.ambiente'],
      });
      
      // Corrige tenantId se necessário
      if (item && !item.tenantId) {
        const currentTenantId = this.getTenantId();
        if (currentTenantId) {
          this.logger.warn(`🔧 Corrigindo tenantId do item ${itemPedidoId}`);
          item.tenantId = currentTenantId;
        }
      }
    }

    if (!item) {
      this.logRetirarItemAudit('item_not_found_with_tenant', {
        itemPedidoId,
        executorId,
        requestTenantId,
      });
      throw new NotFoundException(
        `Item de pedido com ID "${itemPedidoId}" não encontrado.`,
      );
    }

    if (itemPedidoId === DEBUG_ITEM_PRESO_ID) {
      this.logRetirarItemAudit('retirar_start_debug_item', {
        itemPedidoId,
        itemStatus: item.status,
        itemTenantId: item.tenantId,
        pedidoTenantId: item.pedido?.tenantId,
        retiradoPorGarcomId: item.retiradoPorGarcomId,
        garcomEntregaId: item.garcomEntregaId,
        executorId,
        requestTenantId,
      });
    }

    if (requestTenantId && item.tenantId && item.tenantId !== requestTenantId) {
      this.logRetirarItemAudit('tenant_mismatch_before_update', {
        itemPedidoId,
        itemStatus: item.status,
        itemTenantId: item.tenantId,
        pedidoTenantId: item.pedido?.tenantId,
        retiradoPorGarcomId: item.retiradoPorGarcomId,
        garcomEntregaId: item.garcomEntregaId,
        executorId,
        requestTenantId,
      });
      throw this.createRetirarItemBadRequest(
        'Item pertence a outro tenant e não pode ser retirado por este usuário.',
        'TENANT_MISMATCH',
      );
    }

    // Idempotência: item já retirado pelo mesmo garçom não precisa processar novamente
    if (item.status === PedidoStatus.RETIRADO) {
      if (item.retiradoPorGarcomId === executorId) {
        this.logger.log(
          `🔄 Item ${itemPedidoId} já retirado pelo mesmo garçom. Retornando sem alterações.`,
        );
        return item;
      }
      throw this.createRetirarItemBadRequest(
        'Item já foi retirado por outro garçom. ' +
          'Apenas quem retirou pode marcar como entregue.',
        'ITEM_ALREADY_TAKEN',
      );
    }

    // Verifica se o item está no estado PRONTO
    if (item.status !== PedidoStatus.PRONTO) {
      throw this.createRetirarItemBadRequest(
        'Apenas itens com status PRONTO podem ser retirados. ' +
          `Status atual: ${item.status}`,
        'ITEM_NOT_READY',
      );
    }

    // Busca o garçom
    const garcom = await this.funcionarioRepository.findOne({
      where: { id: executorId },
    });

    if (!garcom) {
      throw new NotFoundException(
        `Garçom com ID "${executorId}" não encontrado.`,
      );
    }

    // Valida se o garçom está em turno ativo
    const turnoAtivo = await this.turnoRepository.findOne({
      where: {
        funcionarioId: executorId,
        ativo: true,
        checkOut: IsNull(),
      },
    });

    const turnoAtivoValido =
      turnoAtivo && (!turnoAtivo.checkIn || !isEmployeeSessionExpired(turnoAtivo.checkIn));

    this.logRetirarItemAudit('pre_atomic_update', {
      itemPedidoId,
      itemStatus: item.status,
      itemTenantId: item.tenantId,
      pedidoTenantId: item.pedido?.tenantId,
      retiradoPorGarcomId: item.retiradoPorGarcomId,
      garcomEntregaId: item.garcomEntregaId,
      executorId,
      requestTenantId,
      turnoAtivoEncontrado: !!turnoAtivo,
      turnoAtivoValido: !!turnoAtivoValido,
      turnoId: turnoAtivo?.id || null,
    });

    if (!turnoAtivoValido) {
      throw this.createRetirarItemBadRequest(
        `Garçom ${garcom.nome} não possui turno ativo. ` +
          'Faça check-in antes de retirar pedidos.',
        'NO_ACTIVE_SHIFT',
      );
    }

    // Calcula tempo de reação (PRONTO -> RETIRADO)
    const agora = new Date();
    let tempoReacaoMinutos = null;

    if (item.prontoEm) {
      const diferencaMs = agora.getTime() - new Date(item.prontoEm).getTime();
      tempoReacaoMinutos = Math.round(diferencaMs / 60000); // Converte para minutos
    }

    // ✅ SOLUÇÃO 1: Registra ambiente de preparo do produto como ambiente de retirada
    const ambientePreparo = item.produto?.ambiente;
    if (ambientePreparo) {
      item.ambienteRetirada = ambientePreparo;
    }

    // Atomic UPDATE — evita race condition: dois garçons retiram o mesmo item simultaneamente
    const retirarSetValues: Record<string, any> = {
      status: PedidoStatus.RETIRADO,
      retiradoEm: agora,
      retiradoPorGarcomId: executorId,
      tempoReacaoMinutos,
    };
    if (ambientePreparo?.id) {
      retirarSetValues.ambienteRetiradaId = ambientePreparo.id;
    }
    // Persiste correção de tenantId se necessário (evita órfão de tenant)
    if (item.tenantId) {
      retirarSetValues.tenantId = item.tenantId;
    }

    const tenantId = requestTenantId || item.tenantId;
    const retirarUpdate = await this.withTenantWriteAdmission(tenantId, async (manager) => {
      const update = await manager.getRepository(ItemPedido)
        .createQueryBuilder()
        .update(ItemPedido)
        .set(retirarSetValues)
        .where(
          'id = :id AND status = :status AND retirado_por_garcom_id IS NULL AND tenant_id = :tenantId',
          {
            id: itemPedidoId,
            status: PedidoStatus.PRONTO,
            tenantId,
          },
        )
        .execute();
      if ((update.affected || 0) > 0 && ambientePreparo) {
        await manager.getRepository(RetiradaItem).save({
          tenantId,
          itemPedidoId: item.id,
          garcomId: executorId,
          ambienteId: ambientePreparo.id,
          retiradoEm: agora,
          tempoReacaoMinutos,
          observacao: `Retirada do ambiente ${ambientePreparo.nome}`,
        });
      }
      return update;
    });

    this.logRetirarItemAudit('post_atomic_update', {
      itemPedidoId,
      itemStatus: item.status,
      itemTenantId: item.tenantId,
      pedidoTenantId: item.pedido?.tenantId,
      retiradoPorGarcomId: item.retiradoPorGarcomId,
      garcomEntregaId: item.garcomEntregaId,
      executorId,
      requestTenantId,
      turnoAtivoEncontrado: !!turnoAtivo,
      affected: retirarUpdate.affected || 0,
    });

    if (retirarUpdate.affected === 0) {
      // Recarrega o item para verificar se outro garçom retirou no meio-tempo
      const itemAtualizado = await this.itemPedidoRepository.rawRepository.findOne({
        where: { id: itemPedidoId },
      });

      if (itemAtualizado?.status === PedidoStatus.RETIRADO) {
        if (itemAtualizado.retiradoPorGarcomId === executorId) {
          this.logger.log(
            `🔄 Item ${itemPedidoId} retirado pelo mesmo garçom durante a requisição. Retornando sem alterações.`,
          );
          item.status = itemAtualizado.status;
          item.retiradoEm = itemAtualizado.retiradoEm;
          item.retiradoPorGarcomId = itemAtualizado.retiradoPorGarcomId;
          item.tempoReacaoMinutos = itemAtualizado.tempoReacaoMinutos;
          item.ambienteRetiradaId = itemAtualizado.ambienteRetiradaId;
          return item;
        }
        throw this.createRetirarItemBadRequest(
          'Item já foi retirado por outro garçom. ' +
            'Apenas quem retirou pode marcar como entregue.',
          'ITEM_ALREADY_TAKEN',
        );
      }

      if (itemAtualizado?.status && itemAtualizado.status !== PedidoStatus.PRONTO) {
        throw this.createRetirarItemBadRequest(
          `Item não está mais pronto para retirada. Status atual: ${itemAtualizado.status}`,
          'ITEM_NOT_READY',
        );
      }

      if (requestTenantId && itemAtualizado?.tenantId && itemAtualizado.tenantId !== requestTenantId) {
        throw this.createRetirarItemBadRequest(
          'Item pertence a outro tenant e não pode ser retirado por este usuário.',
          'TENANT_MISMATCH',
        );
      }

      throw this.createRetirarItemBadRequest(
        'Item apareceu como pronto, mas não está mais disponível para retirada. Recarregue a tela.',
        'STALE_READY_ITEM',
      );
    }

    // Sincroniza objeto em memória (já persistido pelo UPDATE atômico acima)
    item.status = PedidoStatus.RETIRADO;
    item.retiradoEm = agora;
    item.retiradoPorGarcomId = executorId;
    item.tempoReacaoMinutos = tempoReacaoMinutos;
    if (ambientePreparo) {
      item.ambienteRetiradaId = ambientePreparo.id;
    }

    await this.invalidarCachePedidos(item.tenantId);

    // The audit row was committed atomically with the item status update above.
    if (ambientePreparo) {
      this.logger.debug(
        `📝 Retirada registrada no histórico | Item: ${item.id} | Ambiente: ${ambientePreparo.nome}`,
      );
    }

    this.logger.log(
      `🎯 Item retirado | Produto: ${item.produto?.nome || 'Item'} | ` +
        `Ambiente: ${ambientePreparo?.nome || 'N/A'} | ` +
        `Garçom: ${garcom.nome} | Tempo reação: ${tempoReacaoMinutos || 'N/A'} min`,
    );

    // Emite evento WebSocket para atualização em tempo real
    const comanda = item.pedido?.comanda;
    if (comanda) {
      // ✅ CORREÇÃO: Recarrega o pedido completo com todas as relações para o WebSocket
      // Usa rawRepository como fallback para pedidos com tenantId null
      const _relacoesRetirar = [
          'comanda',
          'comanda.mesa',
          'comanda.cliente',
          'comanda.pontoEntrega',
          'criadoPor',
          'itens',
          'itens.produto',
          'itens.produto.ambiente',
          'itens.garcomEntrega',
          'itens.retiradoPorGarcom',
        ];

      let pedidoCompleto = await this.pedidoRepository.findOne({
        where: { id: item.pedido.id },
        relations: _relacoesRetirar,
      });

      // Fallback para rawRepository se não encontrar com filtro de tenant
      if (!pedidoCompleto) {
        pedidoCompleto = await this.pedidoRepository.rawRepository.findOne({
          where: { id: item.pedido.id },
          relations: _relacoesRetirar,
        });
        
        // Corrige tenantId se necessário
        if (pedidoCompleto && !pedidoCompleto.tenantId) {
          const currentTenantId = this.getTenantId();
          if (currentTenantId) {
            pedidoCompleto.tenantId = currentTenantId;
            await this.pedidoRepository.rawRepository.save(pedidoCompleto);
          }
        }
      }

      if (pedidoCompleto) {
        // Atualiza status agregado do pedido
        if (pedidoCompleto.itens) {
          const statusAnteriorPedido = pedidoCompleto.status;
          const novoStatus = this.calcularStatusPedido(pedidoCompleto.itens);
          if (novoStatus !== statusAnteriorPedido) {
            pedidoCompleto.status = novoStatus;
            await this.pedidoRepository.save(pedidoCompleto);
            this.logger.log(
              `📊 Status do pedido ${pedidoCompleto.id} atualizado: ${statusAnteriorPedido} → ${novoStatus}`,
            );
          }
        }

        this.pedidosGateway.emitStatusAtualizado(pedidoCompleto);
      }

      // Evento específico de item retirado (isolado por tenant)
      const tenantId = this.getTenantId();
      if (tenantId) {
        const itemRetiradoPayload = {
          tenantId,
          itemId: item.id,
          itemPedidoId: item.id,
          pedidoId: item.pedido.id,
          pedidoStatus: pedidoCompleto?.status,
          produto: {
            id: item.produto?.id,
            nome: item.produto?.nome,
            ambiente: ambientePreparo
              ? { id: ambientePreparo.id, nome: ambientePreparo.nome }
              : undefined,
          },
          produtoNome: item.produto?.nome,
          ambienteId: ambientePreparo?.id,
          ambienteNome: ambientePreparo?.nome,
          ambienteRetirada: ambientePreparo
            ? { id: ambientePreparo.id, nome: ambientePreparo.nome }
            : null,
          comanda: pedidoCompleto?.comanda
            ? {
                id: pedidoCompleto.comanda.id,
                cliente: pedidoCompleto.comanda.cliente
                  ? {
                      id: pedidoCompleto.comanda.cliente.id,
                      nome: pedidoCompleto.comanda.cliente.nome,
                    }
                  : null,
                mesa: pedidoCompleto.comanda.mesa
                  ? {
                      id: pedidoCompleto.comanda.mesa.id,
                      numero: pedidoCompleto.comanda.mesa.numero,
                      ambiente: pedidoCompleto.comanda.mesa.ambiente?.nome,
                    }
                  : null,
                pontoEntrega: pedidoCompleto.comanda.pontoEntrega
                  ? {
                      id: pedidoCompleto.comanda.pontoEntrega.id,
                      nome: pedidoCompleto.comanda.pontoEntrega.nome,
                    }
                  : null,
              }
            : null,
          garcom: { id: executorId, nome: garcom.nome },
          garcomId: executorId,
          garcomNome: garcom.nome,
          timestamps: {
            prontoEm: item.prontoEm,
            retiradoEm: agora,
          },
          retiradoEm: agora,
          tempoReacaoMinutos,
          statusAnterior: PedidoStatus.PRONTO,
          statusNovo: PedidoStatus.RETIRADO,
          statusAtual: PedidoStatus.RETIRADO,
        };
        this.pedidosGateway.server.to(`tenant_${tenantId}`).emit('item_retirado', itemRetiradoPayload);
        this.pedidosGateway.server
          .to(`tenant_${tenantId}`)
          .emit('pedido_item_status_atualizado', itemRetiradoPayload);
      }
    }

    return item;
  }

  /**
   * ✅ NOVO: Marca item como entregue pelo garçom
   */
  async marcarComoEntregue(
    itemPedidoId: string,
    executorId: string,
    _dto: MarcarEntregueDto,
  ): Promise<ItemPedido> {
    // Primeiro tenta com filtro de tenant
    let item = await this.itemPedidoRepository.findOne({
      where: { id: itemPedidoId },
      relations: ['pedido', 'pedido.comanda', 'produto', 'garcomEntrega'],
    });

    // Se não encontrou com filtro de tenant, busca sem filtro
    if (!item) {
      item = await this.itemPedidoRepository.rawRepository.findOne({
        where: { id: itemPedidoId },
        relations: ['pedido', 'pedido.comanda', 'produto', 'garcomEntrega'],
      });
      
      // Corrige tenantId se necessário
      if (item && !item.tenantId) {
        const currentTenantId = this.getTenantId();
        if (currentTenantId) {
          this.logger.warn(`🔧 Corrigindo tenantId do item ${itemPedidoId}`);
          item.tenantId = currentTenantId;
        }
      }
    }

    if (!item) {
      throw new NotFoundException(
        `Item de pedido com ID "${itemPedidoId}" não encontrado.`,
      );
    }

    // Idempotência: item já entregue — retorna sem alterações
    if (item.status === PedidoStatus.ENTREGUE) {
      this.logger.log(
        `🔄 Item ${itemPedidoId} já entregue. Retornando sem alterações.`,
      );
      return item;
    }

    // Verifica se o item está RETIRADO (não PRONTO)
    if (item.status !== PedidoStatus.RETIRADO) {
      throw new BadRequestException(
        'Apenas itens com status RETIRADO podem ser marcados como entregues.',
      );
    }

    // Busca o garçom
    const garcom = await this.funcionarioRepository.findOne({
      where: { id: executorId },
    });

    if (!garcom) {
      throw new NotFoundException(
        `Garçom com ID "${executorId}" não encontrado.`,
      );
    }

    // ✅ SOLUÇÃO 2: Valida se o garçom está em turno ativo
    const turnoAtivo = await this.turnoRepository.findOne({
      where: {
        funcionarioId: executorId,
        ativo: true,
        checkOut: IsNull(),
      },
    });

    if (!turnoAtivo) {
      throw new BadRequestException(
        `Garçom ${garcom.nome} não possui turno ativo. ` +
          'Faça check-in antes de entregar pedidos.',
        { cause: 'FORBIDDEN', description: 'Sem turno ativo' },
      );
    }

    // Valida posse: apenas o garçom que retirou pode marcar como entregue
    if (item.retiradoPorGarcomId && item.retiradoPorGarcomId !== executorId) {
      throw new BadRequestException(
        'Apenas o garçom que retirou o item pode marcar como entregue.',
        { cause: 'POSSE_VIOLADA' },
      );
    }

    // Calcula tempo de entrega FINAL (do momento que foi RETIRADO até agora)
    const agora = new Date();
    let tempoEntregaFinalMinutos = null;

    if (item.retiradoEm) {
      const diferencaMs = agora.getTime() - new Date(item.retiradoEm).getTime();
      tempoEntregaFinalMinutos = Math.round(diferencaMs / 60000); // Converte para minutos
    }

    // Calcula tempo TOTAL de entrega (do momento que ficou PRONTO até agora)
    let tempoEntregaMinutos = null;
    if (item.prontoEm) {
      const diferencaMs = agora.getTime() - new Date(item.prontoEm).getTime();
      tempoEntregaMinutos = Math.round(diferencaMs / 60000);
    }

    // Atualiza o item
    item.status = PedidoStatus.ENTREGUE;
    item.entregueEm = agora;
    item.garcomEntregaId = executorId;
    item.tempoEntregaMinutos = tempoEntregaMinutos; // Tempo total (PRONTO -> ENTREGUE)
    item.tempoEntregaFinalMinutos = tempoEntregaFinalMinutos; // Última milha (RETIRADO -> ENTREGUE)

    await this.itemPedidoRepository.save(item);

    await this.invalidarCachePedidos(item.tenantId);

    // Atualiza o pedido quando todos os itens estiverem finalizados
    const pedidoAtualizado = await this.pedidoRepository.findOne({
      where: { id: item.pedido.id },
      relations: ['itens'],
    });

    if (pedidoAtualizado?.itens?.length) {
      const statusAnteriorPedido = pedidoAtualizado.status;
      const novoStatus = this.calcularStatusPedido(pedidoAtualizado.itens);
      const todosFinalizados = novoStatus === PedidoStatus.ENTREGUE;

      if (novoStatus !== statusAnteriorPedido) {
        if (todosFinalizados) {
          const prontoTimes = pedidoAtualizado.itens
            .filter((i) => i.prontoEm)
            .map((i) => new Date(i.prontoEm!).getTime());
          const entregueTimes = pedidoAtualizado.itens
            .filter((i) => i.entregueEm)
            .map((i) => new Date(i.entregueEm!).getTime());
          const minPronto = prontoTimes.length ? Math.min(...prontoTimes) : null;
          const maxEntregue = entregueTimes.length ? Math.max(...entregueTimes) : null;
          const tempoTotal =
            minPronto && maxEntregue
              ? Math.round((maxEntregue - minPronto) / 60000)
              : null;

          pedidoAtualizado.entreguePorId = executorId;
          if (tempoTotal !== null) {
            pedidoAtualizado.tempoTotalMinutos = tempoTotal;
          }
        }

        pedidoAtualizado.status = novoStatus;
        await this.pedidoRepository.save(pedidoAtualizado);

        this.logger.log(
          `📊 Status do pedido ${pedidoAtualizado.id} atualizado: ${statusAnteriorPedido} → ${novoStatus}`,
        );
        if (todosFinalizados) {
          this.logger.log(
            `📦 Pedido ${pedidoAtualizado.id} finalizado | Entregue por: ${garcom.nome}`,
          );
        }
      }
    }

    this.logger.log(
      `✅ Item entregue | Produto: ${item.produto?.nome || 'Item'} | Garçom: ${garcom.nome} | Tempo total: ${tempoEntregaMinutos || 'N/A'} min | Última milha: ${tempoEntregaFinalMinutos || 'N/A'} min`,
    );

    // Emite evento WebSocket para TODOS os clientes
    const comanda = item.pedido?.comanda;
    if (comanda) {
      // ✅ CORREÇÃO: Recarrega o pedido completo com todas as relações para o WebSocket
      // Usa rawRepository como fallback para pedidos com tenantId null
      const _relacoesPedidoCompleto = [
          'comanda',
          'comanda.mesa',
          'comanda.cliente',
          'comanda.pontoEntrega',
          'criadoPor',
          'entreguePor',
          'itens',
          'itens.produto',
          'itens.produto.ambiente',
          'itens.garcomEntrega',
          'itens.retiradoPorGarcom',
        ];

      let pedidoCompleto = await this.pedidoRepository.findOne({
        where: { id: item.pedido.id },
        relations: _relacoesPedidoCompleto,
      });

      // Fallback para rawRepository se não encontrar com filtro de tenant
      if (!pedidoCompleto) {
        pedidoCompleto = await this.pedidoRepository.rawRepository.findOne({
          where: { id: item.pedido.id },
          relations: _relacoesPedidoCompleto,
        });
        
        // Corrige tenantId se necessário
        if (pedidoCompleto && !pedidoCompleto.tenantId) {
          const currentTenantId = this.getTenantId();
          if (currentTenantId) {
            pedidoCompleto.tenantId = currentTenantId;
            await this.pedidoRepository.rawRepository.save(pedidoCompleto);
          }
        }
      }

      // Atualiza status geral do pedido
      if (pedidoCompleto) {
        this.pedidosGateway.emitStatusAtualizado(pedidoCompleto);
      }

      // Evento específico de item entregue (isolado por tenant)
      const tenantId = this.getTenantId();
      if (tenantId) {
        const itemEntreguePayload = {
          tenantId,
          itemId: item.id,
          itemPedidoId: item.id,
          pedidoId: item.pedido.id,
          pedidoStatus: pedidoCompleto?.status,
          produto: {
            id: item.produto?.id,
            nome: item.produto?.nome,
          },
          produtoNome: item.produto?.nome,
          comanda: pedidoCompleto?.comanda
            ? {
                id: pedidoCompleto.comanda.id,
                cliente: pedidoCompleto.comanda.cliente
                  ? {
                      id: pedidoCompleto.comanda.cliente.id,
                      nome: pedidoCompleto.comanda.cliente.nome,
                    }
                  : null,
                mesa: pedidoCompleto.comanda.mesa
                  ? {
                      id: pedidoCompleto.comanda.mesa.id,
                      numero: pedidoCompleto.comanda.mesa.numero,
                      ambiente: pedidoCompleto.comanda.mesa.ambiente?.nome,
                    }
                  : null,
                pontoEntrega: pedidoCompleto.comanda.pontoEntrega
                  ? {
                      id: pedidoCompleto.comanda.pontoEntrega.id,
                      nome: pedidoCompleto.comanda.pontoEntrega.nome,
                    }
                  : null,
              }
            : null,
          garcom: { id: executorId, nome: garcom.nome },
          garcomId: executorId,
          garcomNome: garcom.nome,
          timestamps: {
            prontoEm: item.prontoEm,
            retiradoEm: item.retiradoEm,
            entregueEm: agora,
          },
          statusAnterior: PedidoStatus.RETIRADO,
          statusNovo: PedidoStatus.ENTREGUE,
          statusAtual: PedidoStatus.ENTREGUE,
          tempoEntregaFinalMinutos,
          tempoEntregaMinutos,
        };

        this.pedidosGateway.server.to(`tenant_${tenantId}`).emit('item_entregue', itemEntreguePayload);
        this.pedidosGateway.server
          .to(`tenant_${tenantId}`)
          .emit('pedido_item_status_atualizado', itemEntreguePayload);

        // Notifica cliente específico da comanda (room com tenantId)
        this.pedidosGateway.server
          .to(`comanda_${tenantId}_${comanda.id}`)
          .emit('item_entregue', {
            itemId: item.id,
            produtoNome: item.produto?.nome,
            garcomNome: garcom.nome,
          });
      }
    }

    return item;
  }

  /**
   * ✅ NOVO: Marca item deixado no ambiente como entregue pelo cliente.
   * Quando o cliente retira o item no ambiente, o garçom registra a entrega final.
   */
  async marcarComoRetiradoPeloCliente(
    itemPedidoId: string,
    executorId: string,
    _dto: MarcarEntregueDto,
  ): Promise<ItemPedido> {
    // Primeiro tenta com filtro de tenant
    let item = await this.itemPedidoRepository.findOne({
      where: { id: itemPedidoId },
      relations: ['pedido', 'pedido.comanda', 'produto', 'deixadoPorGarcom'],
    });

    // Se não encontrou com filtro de tenant, busca sem filtro
    if (!item) {
      item = await this.itemPedidoRepository.rawRepository.findOne({
        where: { id: itemPedidoId },
        relations: ['pedido', 'pedido.comanda', 'produto', 'deixadoPorGarcom'],
      });

      // Corrige tenantId se necessário
      if (item && !item.tenantId) {
        const currentTenantId = this.getTenantId();
        if (currentTenantId) {
          this.logger.warn(
            `🔧 Corrigindo tenantId do item ${itemPedidoId}`,
          );
          item.tenantId = currentTenantId;
        }
      }
    }

    if (!item) {
      throw new NotFoundException(
        `Item de pedido com ID "${itemPedidoId}" não encontrado.`,
      );
    }

    // Idempotência: item já entregue — retorna sem alterações
    if (item.status === PedidoStatus.ENTREGUE) {
      this.logger.log(
        `🔄 Item ${itemPedidoId} já entregue. Retornando sem alterações.`,
      );
      return item;
    }

    // Verifica se o item está em status válido para retirada pelo cliente (Fluxo B ou C)
    const statusesPermitidosClienteRetirou = [PedidoStatus.DEIXADO_NO_AMBIENTE, PedidoStatus.PRONTO];
    if (!statusesPermitidosClienteRetirou.includes(item.status)) {
      throw new BadRequestException(
        'Apenas itens com status DEIXADO_NO_AMBIENTE ou PRONTO podem ser marcados como retirados pelo cliente.',
      );
    }

    // Busca o garçom
    const garcom = await this.funcionarioRepository.findOne({
      where: { id: executorId },
    });

    if (!garcom) {
      throw new NotFoundException(
        `Garçom com ID "${executorId}" não encontrado.`,
      );
    }

    const isGarcom = garcom.cargo === Cargo.GARCOM;

    // Valida se o garçom está em turno ativo
    const turnoAtivo = await this.turnoRepository.findOne({
      where: {
        funcionarioId: executorId,
        ativo: true,
        checkOut: IsNull(),
      },
    });

    if (!turnoAtivo) {
      throw new BadRequestException(
        `Garçom ${garcom.nome} não possui turno ativo. ` +
          'Faça check-in antes de operar.',
        { cause: 'FORBIDDEN', description: 'Sem turno ativo' },
      );
    }

    // Valida posse: somente para GARCOM no Fluxo B (DEIXADO_NO_AMBIENTE)
    if (isGarcom && item.status === PedidoStatus.DEIXADO_NO_AMBIENTE && item.deixadoPorGarcomId && item.deixadoPorGarcomId !== executorId) {
      throw new BadRequestException(
        'Apenas o garçom que deixou o item no ambiente pode registrar a retirada pelo cliente.',
        { cause: 'POSSE_VIOLADA' },
      );
    }

    const agora = new Date();

    // Calcula tempo de entrega FINAL (do momento que foi DEIXADO no ambiente até agora)
    let tempoEntregaFinalMinutos = null;
    if (item.deixadoNoAmbienteEm) {
      const diferencaMs =
        agora.getTime() - new Date(item.deixadoNoAmbienteEm).getTime();
      tempoEntregaFinalMinutos = Math.round(diferencaMs / 60000);
    }

    // Calcula tempo TOTAL de entrega (do momento que ficou PRONTO até agora)
    let tempoEntregaMinutos = null;
    if (item.prontoEm) {
      const diferencaMs =
        agora.getTime() - new Date(item.prontoEm).getTime();
      tempoEntregaMinutos = Math.round(diferencaMs / 60000);
    }

    // Atualiza o item
    const statusAnteriorItem = item.status;
    item.status = PedidoStatus.ENTREGUE;
    item.entregueEm = agora;
    if (isGarcom) {
      item.garcomEntregaId = executorId;
    }
    item.tempoEntregaMinutos = tempoEntregaMinutos;
    item.tempoEntregaFinalMinutos = tempoEntregaFinalMinutos;

    await this.itemPedidoRepository.save(item);

    await this.invalidarCachePedidos(item.tenantId);

    // Atualiza o pedido
    const pedidoAtualizado = await this.pedidoRepository.findOne({
      where: { id: item.pedido.id },
      relations: ['itens'],
    });

    if (pedidoAtualizado?.itens?.length) {
      const statusAnteriorPedido = pedidoAtualizado.status;
      const novoStatus = this.calcularStatusPedido(pedidoAtualizado.itens);
      const todosFinalizados = novoStatus === PedidoStatus.ENTREGUE;

      if (novoStatus !== statusAnteriorPedido) {
        if (todosFinalizados) {
          const prontoTimes = pedidoAtualizado.itens
            .filter((i) => i.prontoEm)
            .map((i) => new Date(i.prontoEm!).getTime());
          const entregueTimes = pedidoAtualizado.itens
            .filter((i) => i.entregueEm)
            .map((i) => new Date(i.entregueEm!).getTime());
          const minPronto = prontoTimes.length ? Math.min(...prontoTimes) : null;
          const maxEntregue = entregueTimes.length ? Math.max(...entregueTimes) : null;
          const tempoTotal =
            minPronto && maxEntregue
              ? Math.round((maxEntregue - minPronto) / 60000)
              : null;

          if (isGarcom) {
            pedidoAtualizado.entreguePorId = executorId;
          }
          pedidoAtualizado.entregueEm = agora;
          if (tempoTotal !== null) {
            pedidoAtualizado.tempoTotalMinutos = tempoTotal;
          }
        }

        pedidoAtualizado.status = novoStatus;
        await this.pedidoRepository.save(pedidoAtualizado);

        this.logger.log(
          `📊 Status do pedido ${pedidoAtualizado.id} atualizado: ${statusAnteriorPedido} → ${novoStatus}`,
        );
        if (todosFinalizados) {
          this.logger.log(
            `📦 Pedido ${pedidoAtualizado.id} finalizado | Entregue por: ${garcom.nome}`,
          );
        }
      }
    }

    this.logger.log(
      `✅ Item retirado pelo cliente | Produto: ${item.produto?.nome || 'Item'} | Garçom: ${garcom.nome} | Tempo total: ${tempoEntregaMinutos || 'N/A'} min | Última milha: ${tempoEntregaFinalMinutos || 'N/A'} min`,
    );

    // Emite evento WebSocket
    const comanda = item.pedido?.comanda;
    if (comanda) {
      // Recarrega pedido completo para o status_atualizado
      const _relacoesPedidoCompleto = [
        'comanda',
        'comanda.mesa',
        'comanda.cliente',
        'comanda.pontoEntrega',
        'criadoPor',
        'entreguePor',
        'itens',
        'itens.produto',
        'itens.produto.ambiente',
        'itens.garcomEntrega',
        'itens.retiradoPorGarcom',
        'itens.deixadoPorGarcom',
      ];
      let pedidoCompleto = await this.pedidoRepository.findOne({
        where: { id: item.pedido.id },
        relations: _relacoesPedidoCompleto,
      });
      if (!pedidoCompleto) {
        pedidoCompleto = await this.pedidoRepository.rawRepository.findOne({
          where: { id: item.pedido.id },
          relations: _relacoesPedidoCompleto,
        });
      }
      if (pedidoCompleto) {
        this.pedidosGateway.emitStatusAtualizado(pedidoCompleto);
      }

      const tenantId = this.getTenantId();
      if (tenantId) {
        const itemRetiradoClientePayload = {
          tenantId,
          itemId: item.id,
          itemPedidoId: item.id,
          pedidoId: item.pedido.id,
          pedidoStatus: pedidoCompleto?.status,
          produto: {
            id: item.produto?.id,
            nome: item.produto?.nome,
          },
          produtoNome: item.produto?.nome,
          comanda: pedidoCompleto?.comanda
            ? {
                id: pedidoCompleto.comanda.id,
                cliente: pedidoCompleto.comanda.cliente
                  ? {
                      id: pedidoCompleto.comanda.cliente.id,
                      nome: pedidoCompleto.comanda.cliente.nome,
                    }
                  : null,
                mesa: pedidoCompleto.comanda.mesa
                  ? {
                      id: pedidoCompleto.comanda.mesa.id,
                      numero: pedidoCompleto.comanda.mesa.numero,
                      ambiente: pedidoCompleto.comanda.mesa.ambiente?.nome,
                    }
                  : null,
                pontoEntrega: pedidoCompleto.comanda.pontoEntrega
                  ? {
                      id: pedidoCompleto.comanda.pontoEntrega.id,
                      nome: pedidoCompleto.comanda.pontoEntrega.nome,
                    }
                  : null,
              }
            : null,
          garcom: { id: executorId, nome: garcom.nome },
          garcomId: executorId,
          garcomNome: garcom.nome,
          timestamps: {
            prontoEm: item.prontoEm,
            retiradoEm: item.retiradoEm,
            entregueEm: agora,
          },
          statusAnterior: statusAnteriorItem,
          statusNovo: PedidoStatus.ENTREGUE,
          statusAtual: PedidoStatus.ENTREGUE,
          tempoEntregaFinalMinutos,
          tempoEntregaMinutos,
        };

        this.pedidosGateway.server
          .to(`tenant_${tenantId}`)
          .emit('item_retirado_pelo_cliente', itemRetiradoClientePayload);
        this.pedidosGateway.server
          .to(`tenant_${tenantId}`)
          .emit('pedido_item_status_atualizado', itemRetiradoClientePayload);

        this.pedidosGateway.server
          .to(`comanda_${tenantId}_${comanda.id}`)
          .emit('item_retirado_pelo_cliente', {
            itemId: item.id,
            produtoNome: item.produto?.nome,
            garcomNome: garcom.nome,
          });
      }
    }

    return item;
  }
}
