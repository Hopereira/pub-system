// Caminho: backend/src/modulos/comanda/comanda.service.ts
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Logger,
  Inject,
  Optional,
  Scope,
} from '@nestjs/common';
import { Brackets, EntityManager, IsNull } from 'typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';
import { REQUEST } from '@nestjs/core';
import { CacheInvalidationService } from '../../cache/cache-invalidation.service';
import { TenantContextService } from '../../common/tenant/tenant-context.service';

// Entidades de Módulos Associados
import { Cliente } from '../cliente/entities/cliente.entity';
import { Mesa, MesaStatus } from '../mesa/entities/mesa.entity';
import { PaginaEvento } from '../pagina-evento/entities/pagina-evento.entity';
import { Evento } from '../evento/entities/evento.entity';
import { Pedido } from '../pedido/entities/pedido.entity';
import { ItemPedido } from '../pedido/entities/item-pedido.entity';
import { PontoEntrega } from '../ponto-entrega/entities/ponto-entrega.entity';
import { ComandaAgregado } from './entities/comanda-agregado.entity';

// Repositórios tenant-aware
import { ComandaRepository } from './comanda.repository';
import { ComandaAgregadoRepository } from './comanda-agregado.repository';
import { MesaRepository } from '../mesa/mesa.repository';
import { ClienteRepository } from '../cliente/cliente.repository';
import { PedidoRepository } from '../pedido/pedido.repository';
import { ItemPedidoRepository } from '../pedido/item-pedido.repository';
import { PaginaEventoRepository } from '../pagina-evento/pagina-evento.repository';
import { EventoRepository } from '../evento/evento.repository';
import { PontoEntregaRepository } from '../ponto-entrega/ponto-entrega.repository';

// Entidades e DTOs Locais
import { CreateComandaDto } from './dto/create-comanda.dto';
import { UpdatePontoEntregaComandaDto } from './dto/update-ponto-entrega.dto';
import { FecharComandaDto } from './dto/fechar-comanda.dto';
import { Comanda, ComandaStatus } from './entities/comanda.entity';
import { AberturaCaixa, StatusCaixa } from '../caixa/entities/abertura-caixa.entity';
import { MovimentacaoCaixa, TipoMovimentacao } from '../caixa/entities/movimentacao-caixa.entity';
import { TurnoFuncionario } from '../turno/entities/turno-funcionario.entity';
import { PedidoStatus } from '../pedido/enums/pedido-status.enum';
import { PaginationDto, PaginatedResponse } from '../../common/dto/pagination.dto';

// Gateways
import { PedidosGateway } from '../pedido/pedidos.gateway';

// Serviços
import { CaixaService } from '../caixa/caixa.service';
import { PublicComandaAccessDto } from '../../common/public-comanda/public-comanda-access.dto';
import { PublicComandaCreateResponseDto } from '../../common/public-comanda/public-comanda-create-response.dto';
import { PublicComandaTokenService } from '../../common/public-comanda/public-comanda-token.service';
import { PUBLIC_COMANDA_SCOPE } from '../../common/public-comanda/public-comanda.constants';

import Decimal from 'decimal.js';

@Injectable({ scope: Scope.REQUEST })
export class ComandaService {
  private readonly logger = new Logger(ComandaService.name);

  constructor(
    private readonly comandaRepository: ComandaRepository,
    private readonly mesaRepository: MesaRepository,
    private readonly clienteRepository: ClienteRepository,
    private readonly paginaEventoRepository: PaginaEventoRepository,
    private readonly eventoRepository: EventoRepository,
    private readonly pedidoRepository: PedidoRepository,
    private readonly itemPedidoRepository: ItemPedidoRepository,
    private readonly pontoEntregaRepository: PontoEntregaRepository,
    private readonly comandaAgregadoRepository: ComandaAgregadoRepository,
    private readonly pedidosGateway: PedidosGateway,
    private readonly caixaService: CaixaService,
    @Inject(CACHE_MANAGER)
    private cacheManager: Cache,
    private readonly cacheInvalidationService: CacheInvalidationService,
    @Optional() private readonly tenantContext?: TenantContextService,
    @Optional() @Inject(REQUEST) private readonly request?: any,
    @Optional() private readonly publicComandaTokenService?: PublicComandaTokenService,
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
    // Usar o tenant já resolvido pelo TenantInterceptor (UUID garantido)
    // NUNCA usar headers['x-tenant-id'] diretamente — pode conter slug em vez de UUID
    if (this.request?.tenant?.id) return this.request.tenant.id;
    return null;
  }

  /**
   * Gera chave de cache com namespace do tenant
   */
  private async getCacheKey(params: string): Promise<string | null> {
    const tenantId = this.getTenantId();
    if (!tenantId) return null;
    return this.cacheInvalidationService.generateCacheKey('comandas', params, tenantId);
  }

  private async resolveTrustedPublicCreateTenantId(
    createComandaDto: CreateComandaDto,
  ): Promise<string> {
    const sources = [
      {
        id: createComandaDto.paginaEventoId,
        label: 'Página de evento',
        repository: this.paginaEventoRepository.rawRepository,
      },
      {
        id: createComandaDto.eventoId,
        label: 'Evento',
        repository: this.eventoRepository.rawRepository,
      },
      {
        id: createComandaDto.mesaId,
        label: 'Mesa',
        repository: this.mesaRepository.rawRepository,
      },
      {
        id: createComandaDto.pontoEntregaId,
        label: 'Ponto de entrega',
        repository: this.pontoEntregaRepository.rawRepository,
      },
    ];

    const tenantIds = new Set<string>();

    for (const source of sources) {
      if (!source.id) continue;

      const resource = await source.repository.findOne({
        where: { id: source.id },
        select: ['id', 'tenantId'],
      });

      if (!resource?.tenantId) {
        throw new NotFoundException(`${source.label} não encontrada.`);
      }

      tenantIds.add(resource.tenantId);
    }

    if (tenantIds.size === 0) {
      throw new BadRequestException(
        'Nenhum recurso tenant-bound informado. Impossível criar comanda pública.',
      );
    }

    if (tenantIds.size > 1) {
      throw new ForbiddenException(
        'Os recursos informados pertencem a tenants diferentes.',
      );
    }

    return [...tenantIds][0];
  }

  /**
   * Executa uma unidade tenant-scoped em conexão dedicada.
   * SET LOCAL e todas as queries do manager compartilham este QueryRunner,
   * mantendo o contexto na transação e evitando vazamento pelo pool.
   */
  private async withTenantTransaction<T>(
    tenantId: string,
    operation: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    const queryRunner = this.comandaRepository.rawRepository.manager.connection.createQueryRunner();
    let connected = false;
    try {
      await queryRunner.connect();
      connected = true;
      await queryRunner.startTransaction();
      await queryRunner.query(
        "SELECT set_config('app.current_tenant_id', $1, true)",
        [tenantId],
      );

      const result = await operation(queryRunner.manager);
      await queryRunner.commitTransaction();
      return result;
    } catch (error) {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
      throw error;
    } finally {
      if (connected && !queryRunner.isReleased) {
        await queryRunner.release();
      }
    }
  }

  async createPublicWithAccess(
    createComandaDto: CreateComandaDto,
  ): Promise<PublicComandaCreateResponseDto> {
    const trustedTenantId = await this.resolveTrustedPublicCreateTenantId(
      createComandaDto,
    );

    const existingTenantId = this.getTenantId();
    if (existingTenantId && existingTenantId !== trustedTenantId) {
      throw new ForbiddenException('Tenant do contexto não corresponde ao recurso.');
    }

    if (!this.publicComandaTokenService) {
      throw new ForbiddenException('Emissão de capability pública indisponível.');
    }

    if (this.request) {
      this.request.tenant = {
        ...(this.request.tenant ?? {}),
        id: trustedTenantId,
      };
      this.request.tenantSource = 'public-resource';
    }

    if (!existingTenantId) {
      this.tenantContext?.setTenantId?.(trustedTenantId);
    }

    const comanda = await this.create(createComandaDto);

    if (
      !comanda?.id ||
      !comanda.tenantId ||
      comanda.status !== ComandaStatus.ABERTA ||
      comanda.tenantId !== trustedTenantId
    ) {
      throw new ForbiddenException(
        'Comanda pública criada sem binding tenant válido.',
      );
    }

    const publicAccessToken = this.publicComandaTokenService.issue(
      comanda.tenantId,
      comanda.id,
    );
    const payload = this.publicComandaTokenService.verify(
      publicAccessToken,
      comanda.id,
    );

    if (
      payload.tenantId !== comanda.tenantId ||
      payload.comandaId !== comanda.id ||
      payload.scope !== PUBLIC_COMANDA_SCOPE
    ) {
      throw new ForbiddenException('Binding da capability pública inválido.');
    }

    return new PublicComandaCreateResponseDto(
      comanda,
      publicAccessToken,
      this.publicComandaTokenService.getExpiresAt(payload),
    );
  }

  async create(createComandaDto: CreateComandaDto): Promise<Comanda> {
    const {
      mesaId,
      pontoEntregaId,
      clienteId,
      paginaEventoId,
      eventoId,
      agregados,
    } = createComandaDto;

    // Validação: Mesa XOR Ponto de Entrega (não pode ter ambos)
    if (mesaId && pontoEntregaId) {
      throw new BadRequestException(
        'A comanda não pode ter mesa E ponto de entrega ao mesmo tempo.',
      );
    }

    // Validação: Se não tiver mesa, precisa ter cliente (balcão/delivery/ponto)
    if (!mesaId && !clienteId) {
      throw new BadRequestException(
        'Comandas sem mesa precisam estar associadas a um cliente.',
      );
    }

    // Obter tenantId do contexto ANTES da transação (imutável durante a request)
    let tenantId = this.getTenantId();

    // Fallback para rotas públicas: resolver tenantId a partir da paginaEvento
    // O TenantInterceptor pode não resolver o slug quando a request vem de domínio externo
    if (!tenantId && paginaEventoId) {
      const paginaRaw = await this.paginaEventoRepository.rawRepository.findOne({
        where: { id: paginaEventoId },
        select: ['tenantId'],
      });
      if (paginaRaw?.tenantId) {
        tenantId = paginaRaw.tenantId;
        this.logger.debug(`🏢 tenantId resolvido via paginaEvento: ${tenantId}`);
      }
    }

    // Fallback secundário: resolver tenantId via eventoId (quando evento não tem paginaEvento)
    if (!tenantId && eventoId) {
      const eventoRaw = await this.eventoRepository.rawRepository.findOne({
        where: { id: eventoId },
        select: ['tenantId'],
      });
      if (eventoRaw?.tenantId) {
        tenantId = eventoRaw.tenantId;
        this.logger.debug(`🏢 tenantId resolvido via evento: ${tenantId}`);
      }
    }

    // Fallback terciário: resolver tenantId via mesaId
    // Cobre o caso do funcionário/admin abrindo mesa pelo painel (rota @Public sem JWT obrigatório)
    if (!tenantId && mesaId) {
      const mesaRaw = await this.mesaRepository.rawRepository.findOne({
        where: { id: mesaId },
        select: ['tenantId'],
      });
      if (mesaRaw?.tenantId) {
        tenantId = mesaRaw.tenantId;
        this.logger.debug(`🏢 tenantId resolvido via mesaId: ${tenantId}`);
      }
    }

    if (!tenantId) {
      throw new BadRequestException('Tenant não identificado. Impossível criar comanda.');
    }

    // Sincronizar tenant resolvido via fallback com request.tenant
    // Garante que BaseTenantRepository.getTenantId() funcione em findOne() após a transação
    if (this.request && !this.request.tenant?.id) {
      this.request.tenant = { id: tenantId };
    }

    // ✅ USAR TRANSAÇÃO COM LOCK PESSIMISTA PARA EVITAR RACE CONDITION
    // IMPORTANTE: Todas as queries dentro da transação DEVEM filtrar por tenantId
    // pois transactionalEntityManager bypassa BaseTenantRepository
    return await this.comandaRepository.manager
      .transaction(async (transactionalEntityManager) => {
        let mesa: Mesa | null = null;
        if (mesaId) {
          mesa = await transactionalEntityManager.findOne(Mesa, {
            where: { id: mesaId, tenantId },
            lock: { mode: 'pessimistic_write' },
          });
          if (!mesa)
            throw new NotFoundException(
              `Mesa com ID "${mesaId}" não encontrada.`,
            );
          if (!clienteId && mesa.status !== MesaStatus.LIVRE) {
            throw new BadRequestException(
              `A Mesa ${mesa.numero} já está ocupada.`,
            );
          }
        }

        let cliente: Cliente | null = null;
        if (clienteId) {
          // Busca sem filtro de tenant: clientes criados via rota pública têm tenantId = null
          cliente = await transactionalEntityManager.findOne(Cliente, {
            where: { id: clienteId },
          });
          if (!cliente)
            throw new NotFoundException(
              `Cliente com ID "${clienteId}" não encontrado.`,
            );

          // ✅ REGRA DE NEGÓCIO: UMA COMANDA ABERTA POR CLIENTE (BLOQUEIO TOTAL)
          const comandaAbertaExistente =
            await transactionalEntityManager.findOne(Comanda, {
              where: {
                cliente: { id: clienteId },
                status: ComandaStatus.ABERTA,
                tenantId,
              },
            });

          if (comandaAbertaExistente) {
            this.logger.warn(
              `BLOQUEIO: Cliente ${clienteId} tentou criar nova comanda, mas já possui comanda aberta: ${comandaAbertaExistente.id}.`,
            );
            throw new BadRequestException(
              `O Cliente "${cliente.nome}" já possui uma comanda aberta (ID: ${comandaAbertaExistente.id}). Por favor, feche a comanda anterior.`,
            );
          }
        }

        let paginaEvento: PaginaEvento | null = null;
        if (paginaEventoId) {
          paginaEvento = await transactionalEntityManager.findOne(
            PaginaEvento,
            { where: { id: paginaEventoId, tenantId } },
          );
          if (!paginaEvento) {
            this.logger.warn(
              `Página de Evento com ID "${paginaEventoId}" não encontrada.`,
            );
          }
        }

        // Validar Ponto de Entrega
        let pontoEntrega: PontoEntrega | null = null;
        if (pontoEntregaId) {
          pontoEntrega = await transactionalEntityManager.findOne(
            PontoEntrega,
            {
              where: { id: pontoEntregaId, tenantId },
            },
          );
          if (!pontoEntrega) {
            throw new NotFoundException(
              `Ponto de entrega com ID "${pontoEntregaId}" não encontrado.`,
            );
          }
          if (!pontoEntrega.ativo) {
            throw new BadRequestException(
              `O ponto de entrega "${pontoEntrega.nome}" está desativado.`,
            );
          }
          this.logger.log(
            `📍 Comanda será criada no ponto: ${pontoEntrega.nome}`,
          );
        }

        const comanda = transactionalEntityManager.create(Comanda, {
          mesa,
          cliente,
          pontoEntrega,
          paginaEvento,
          status: ComandaStatus.ABERTA,
          tenantId,
        });

        const novaComanda = await transactionalEntityManager.save(comanda);

        // Criar agregados se fornecidos
        if (agregados && agregados.length > 0) {
          const agregadosEntities = agregados.map((agr, index) =>
            transactionalEntityManager.create(ComandaAgregado, {
              comandaId: novaComanda.id,
              nome: agr.nome,
              cpf: agr.cpf,
              ordem: index + 1,
              tenantId,
            }),
          );
          await transactionalEntityManager.save(agregadosEntities);
          this.logger.log(
            `✅ ${agregados.length} agregado(s) adicionado(s) à comanda ${novaComanda.id}`,
          );
        }

        // ✅ LÓGICA PARA ADICIONAR O VALOR DE ENTRADA DO EVENTO (COVER ARTÍSTICO)
        if (eventoId) {
          const evento = await transactionalEntityManager.findOne(Evento, {
            where: { id: eventoId, tenantId },
          });
          if (evento && evento.valor > 0) {
            this.logger.log(
              `Adicionando entrada de R$ ${evento.valor} do evento "${evento.titulo}" à comanda ${novaComanda.id}`,
            );

            const itemEntrada = transactionalEntityManager.create(ItemPedido, {
              produto: null,
              quantidade: 1,
              precoUnitario: evento.valor,
              observacao: `Couvert Artístico - ${evento.titulo}`,
              status: PedidoStatus.ENTREGUE,
              tenantId,
            });

            const pedidoEntrada = transactionalEntityManager.create(Pedido, {
              comanda: novaComanda,
              itens: [itemEntrada],
              total: evento.valor,
              status: PedidoStatus.ENTREGUE,
              tenantId,
            });

            await transactionalEntityManager.save(itemEntrada);
            await transactionalEntityManager.save(pedidoEntrada);
          }
        }

        if (mesa) {
          mesa.status = MesaStatus.OCUPADA;
          await transactionalEntityManager.save(mesa);
        }

        return novaComanda;
      })
      .then(async (novaComanda) => {
        // Recarregamos a comanda para garantir que ela retorne com o novo pedido de entrada incluído
        const comandaCompleta = await this.findOne(novaComanda.id);
        
        // Invalidar cache após criar comanda (afeta comandas e mesas)
        await this.cacheInvalidationService.invalidateComandas();
        
        // Emite evento WebSocket para notificar nova comanda
        this.pedidosGateway.emitNovaComanda(comandaCompleta);
        
        return comandaCompleta;
      });
  }

  async findAll(paginationDto?: PaginationDto): Promise<PaginatedResponse<Comanda>> {
    const { page = 1, limit = 20, sortBy = 'dataAbertura', sortOrder = 'DESC' } = paginationDto || {};
    const cacheKey = await this.getCacheKey(`page:${page}:limit:${limit}:sort:${sortBy}:${sortOrder}`);

    // Tentar buscar do cache (apenas se tenant disponível)
    if (cacheKey) {
      const cached = await this.cacheManager.get<PaginatedResponse<Comanda>>(cacheKey);
      if (cached) {
        this.logger.debug(`🎯 Cache HIT: ${cacheKey}`);
        return cached;
      }
      this.logger.debug(`❌ Cache MISS: ${cacheKey}`);
    }

    // Buscar do banco com paginação
    const [data, total] = await this.comandaRepository.findAndCount({
      relations: [
        'mesa',
        'mesa.ambiente',
        'cliente',
        'paginaEvento',
        'pontoEntrega',
        'pontoEntrega.ambienteAtendimento',
        'pontoEntrega.ambientePreparo',
      ],
      order: { [sortBy]: sortOrder },
      skip: (page - 1) * limit,
      take: limit,
    });

    const totalPages = Math.ceil(total / limit);

    const response: PaginatedResponse<Comanda> = {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };

    // Armazenar no cache por 5 minutos (apenas se tenant disponível)
    if (cacheKey) {
      await this.cacheManager.set(cacheKey, response, 300000);
      CacheInvalidationService.trackKey(cacheKey);
    }

    return response;
  }

  /**
   * Busca comandas abertas de um ponto de entrega específico.
   * Aplica filtro de tenant automaticamente via BaseTenantRepository.
   */
  async findByPontoEntrega(pontoEntregaId: string): Promise<Comanda[]> {
    const queryBuilder = this.comandaRepository.createQueryBuilder('comanda');
    queryBuilder
      .leftJoinAndSelect('comanda.cliente', 'cliente')
      .leftJoinAndSelect('comanda.pontoEntrega', 'pontoEntrega')
      .leftJoinAndSelect('comanda.pedidos', 'pedidos')
      .leftJoinAndSelect('pedidos.itens', 'itens')
      .leftJoinAndSelect('itens.produto', 'produto')
      .andWhere('comanda.status = :status', { status: ComandaStatus.ABERTA })
      .andWhere('pontoEntrega.id = :pontoEntregaId', { pontoEntregaId })
      .orderBy('comanda.dataAbertura', 'DESC');

    return queryBuilder.getMany();
  }

  async search(term: string): Promise<Comanda[]> {
    const queryBuilder = this.comandaRepository.createQueryBuilder('comanda');
    queryBuilder
      .leftJoinAndSelect('comanda.mesa', 'mesa')
      .leftJoinAndSelect('mesa.ambiente', 'ambiente')
      .leftJoinAndSelect('comanda.cliente', 'cliente')
      .leftJoinAndSelect('comanda.pontoEntrega', 'pontoEntrega')
      .leftJoinAndSelect('comanda.pedidos', 'pedidos')
      .leftJoinAndSelect('pedidos.itens', 'itens')
      .leftJoinAndSelect('itens.produto', 'produto')
      .andWhere('comanda.status = :status', { status: ComandaStatus.ABERTA });

    if (term) {
      const searchTerm = term.trim();
      queryBuilder.andWhere(
        new Brackets((qb) => {
          // Busca por nome do cliente (parcial, case-insensitive)
          qb.where('LOWER(cliente.nome) LIKE LOWER(:nomeTerm)', {
            nomeTerm: `%${searchTerm}%`,
          });

          // Busca por CPF (parcial ou completo, apenas números)
          const cpfNumeros = searchTerm.replace(/\D/g, ''); // Remove tudo que não é número
          if (cpfNumeros) {
            qb.orWhere('cliente.cpf LIKE :cpfTerm', {
              cpfTerm: `%${cpfNumeros}%`,
            });
          }

          // Busca por número de mesa (apenas se for um número pequeno, não um CPF)
          // CPF tem 11 dígitos, então só considera número de mesa se tiver menos de 5 dígitos
          const numeroMesa = parseInt(searchTerm, 10);
          if (!isNaN(numeroMesa) && searchTerm.length < 5) {
            qb.orWhere('mesa.numero = :numero', { numero: numeroMesa });
          }
        }),
      );
    }

    return queryBuilder.getMany();
  }

  async findOne(id: string): Promise<Comanda> {
    const comanda = await this.comandaRepository.findOne({
      where: { id },
      relations: [
        'mesa',
        'cliente',
        'paginaEvento',
        'pontoEntrega',
        'pontoEntrega.mesaProxima',
        'pontoEntrega.ambientePreparo',
        'agregados',
        'pedidos',
        'pedidos.itens',
        'pedidos.itens.produto',
        'pedidos.itens.ambienteRetirada', // Carrega ambiente onde item foi deixado
      ],
      order: {
        agregados: {
          ordem: 'ASC',
        },
        pedidos: {
          data: 'ASC',
        },
      },
    });

    if (!comanda) {
      throw new NotFoundException(`Comanda com ID "${id}" não encontrada.`);
    }

    let totalComandaCalculado = new Decimal(0);
    if (comanda.pedidos) {
      comanda.pedidos.forEach((pedido) => {
        const totalPedidoCalculado = pedido.itens.reduce((sum, item) => {
          // Itens de entrada (sem produto) também devem ser somados
          if (item.status !== PedidoStatus.CANCELADO) {
            const itemTotal = new Decimal(item.precoUnitario).times(
              new Decimal(item.quantidade),
            );
            return sum.plus(itemTotal);
          }
          return sum;
        }, new Decimal(0));

        pedido.total = totalPedidoCalculado.toNumber();
        totalComandaCalculado =
          totalComandaCalculado.plus(totalPedidoCalculado);
      });
    }
    (comanda as any).total = totalComandaCalculado.toNumber();

    return comanda;
  }

  async findAbertaByMesaId(mesaId: string): Promise<Comanda> {
    const comanda = await this.comandaRepository.findOne({
      where: { mesa: { id: mesaId }, status: ComandaStatus.ABERTA },
    });
    if (!comanda) {
      throw new NotFoundException(
        `Nenhuma comanda aberta encontrada para a mesa com ID "${mesaId}".`,
      );
    }
    return this.findOne(comanda.id);
  }

  // Método público para clientes recuperarem comanda por ID ou CPF
  async recuperarComandaPublica(termo: string) {
    if (!termo || termo.trim().length === 0) {
      throw new NotFoundException('Termo de busca não informado');
    }

    const searchTerm = termo.trim();
    
    // Verifica se é um CPF (apenas números, 11 dígitos)
    const cpfNumeros = searchTerm.replace(/\D/g, '');
    const isCpf = cpfNumeros.length === 11;
    
    // Verifica se é um UUID (formato de ID da comanda)
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const isUuid = uuidRegex.test(searchTerm);

    let comanda: Comanda | null = null;

    if (isCpf) {
      const tenantId = this.getTenantId();
      if (!tenantId) {
        throw new BadRequestException(
          'Estabelecimento não identificado. Acesse a recuperação pelo link ou QR Code do estabelecimento.',
        );
      }

      // Busca por CPF - retorna a comanda ABERTA mais recente
      // ⚠️ Não usar findOne({ where: { cliente: { cpf } } }) — TypeORM não faz JOIN
      //    automático em relações aninhadas; é necessário QueryBuilder explícito.
      comanda = await this.comandaRepository.rawRepository.manager
        .createQueryBuilder(Comanda, 'comanda')
        .leftJoinAndSelect('comanda.cliente', 'cliente')
        .leftJoinAndSelect('comanda.mesa', 'mesa')
        .leftJoinAndSelect('comanda.pontoEntrega', 'pontoEntrega')
        .where('cliente.cpf = :cpf', { cpf: cpfNumeros })
        .andWhere('comanda.status = :status', { status: ComandaStatus.ABERTA })
        .andWhere('comanda.tenantId = :tenantId', { tenantId })
        .orderBy('comanda.dataAbertura', 'DESC')
        .getOne();
    } else if (isUuid) {
      // Busca por ID da comanda (UUID)
      comanda = await this.comandaRepository.rawRepository.findOne({
        where: {
          id: searchTerm,
          status: ComandaStatus.ABERTA,
        },
        relations: ['cliente', 'mesa', 'pontoEntrega'],
      });
    } else {
      throw new NotFoundException(
        'Formato inválido. Use o CPF (11 dígitos) ou o ID da comanda.',
      );
    }

    if (!comanda) {
      throw new NotFoundException(
        isCpf
          ? 'Nenhuma comanda aberta encontrada para este CPF'
          : 'Comanda não encontrada ou já foi fechada.',
      );
    }

    // Retorna dados básicos para o cliente
    return {
      id: comanda.id,
      status: comanda.status,
      cliente: comanda.cliente ? { nome: comanda.cliente.nome } : null,
      mesa: comanda.mesa
        ? { id: comanda.mesa.id, numero: comanda.mesa.numero }
        : null,
      pontoEntrega: comanda.pontoEntrega
        ? { id: comanda.pontoEntrega.id, nome: comanda.pontoEntrega.nome }
        : null,
    };
  }

  async findAgregadosPublic(id: string) {
    const comanda = await this.comandaRepository.rawRepository.findOne({
      where: { id },
      relations: ['agregados'],
    });
    if (!comanda) throw new NotFoundException(`Comanda "${id}" não encontrada.`);
    return comanda.agregados || [];
  }

  async findPublicOne(id: string) {
    const comanda = await this.comandaRepository.rawRepository.findOne({
      where: { id },
      relations: [
        'mesa',
        'cliente',
        'paginaEvento',
        'pontoEntrega',
        'pontoEntrega.mesaProxima',
        'pontoEntrega.ambientePreparo',
        'agregados',
        'pedidos',
        'pedidos.itens',
        'pedidos.itens.produto',
        'pedidos.itens.ambienteRetirada',
      ],
      order: { agregados: { ordem: 'ASC' } },
    });
    if (!comanda) throw new NotFoundException(`Comanda "${id}" não encontrada.`);

    // Simplificamos o retorno dos itens para o frontend não se confundir
    const pedidosSimplificados = comanda.pedidos.map((p) => ({
      ...p,
      itens: p.itens.map((i) => ({
        ...i,
        produto: i.produto ? { nome: i.produto.nome } : null, // Envia só o nome do produto
        ambienteRetirada: i.ambienteRetirada
          ? {
              id: i.ambienteRetirada.id,
              nome: i.ambienteRetirada.nome,
            }
          : null, // Inclui ambiente de retirada quando item foi deixado no ambiente
      })),
    }));

    return {
      id: comanda.id,
      status: comanda.status,
      mesa: comanda.mesa
        ? { id: comanda.mesa.id, numero: comanda.mesa.numero }
        : null,
      pontoEntrega: comanda.pontoEntrega
        ? {
            id: comanda.pontoEntrega.id,
            nome: comanda.pontoEntrega.nome,
            descricao: comanda.pontoEntrega.descricao,
          }
        : null,
      agregados: comanda.agregados || [],
      cliente: comanda.cliente ? { nome: comanda.cliente.nome } : null,
      pedidos: pedidosSimplificados, // Usa a versão simplificada
      totalComanda: (comanda as any).total,
      paginaEvento: comanda.paginaEvento,
      publicAccessToken: this.publicComandaTokenService
        ? this.publicComandaTokenService.issue(
            (comanda as any).tenantId || '',
            comanda.id,
          )
        : undefined,
    };
  }

  async issuePublicAccess(id: string): Promise<PublicComandaAccessDto> {
    const comanda = await this.comandaRepository.findOne({ where: { id } });

    if (!comanda) {
      throw new NotFoundException(`Comanda "${id}" não encontrada.`);
    }

    if (comanda.status !== ComandaStatus.ABERTA) {
      throw new ForbiddenException(
        'A capability pública só pode ser emitida para comandas abertas.',
      );
    }

    if (!comanda.tenantId || !this.publicComandaTokenService) {
      throw new ForbiddenException('Emissão de capability pública indisponível.');
    }

    const publicAccessToken = this.publicComandaTokenService.issue(
      comanda.tenantId,
      comanda.id,
    );
    const payload = this.publicComandaTokenService.verify(
      publicAccessToken,
      comanda.id,
    );

    if (payload.tenantId !== comanda.tenantId) {
      throw new ForbiddenException('Binding de tenant da capability inválido.');
    }

    return new PublicComandaAccessDto(
      comanda.id,
      publicAccessToken,
      this.publicComandaTokenService.getExpiresAt(payload),
    );
  }

  async fecharComanda(
    id: string,
    dto: FecharComandaDto,
    operador: { id: string; cargo: string },
  ): Promise<Comanda> {
    this.logger.log(
      `🔒 Iniciando fechamento da comanda ${id} - Forma: ${dto.formaPagamento}`,
    );

    const tenantId = this.getTenantId();
    if (!tenantId) {
      throw new ForbiddenException('Tenant não identificado para fechar a comanda.');
    }
    if (!operador?.id || !['ADMIN', 'GERENTE', 'CAIXA'].includes(operador.cargo)) {
      throw new ForbiddenException('Operador não autorizado a fechar comandas.');
    }

    const resultado = await this.withTenantTransaction(tenantId, async (manager) => {
      // O lock da linha serializa retries/fechamentos concorrentes da mesma comanda.
      const comandaBloqueada = await manager.findOne(Comanda, {
        where: { id, tenantId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!comandaBloqueada) {
        throw new NotFoundException(`Comanda com ID "${id}" não encontrada.`);
      }
      if (comandaBloqueada.status === ComandaStatus.FECHADA) {
        const movimentoConcluido = await manager.findOne(MovimentacaoCaixa, {
          where: {
            tenantId,
            comandaId: id,
            tipo: TipoMovimentacao.VENDA,
            ...(operador.cargo === 'CAIXA' ? { funcionarioId: operador.id } : {}),
          },
        });
        // Retries after a lost response are successful only when this actor can
        // see the committed sale. A foreign tenant/operator receives no details.
        if (movimentoConcluido && movimentoConcluido.formaPagamento === dto.formaPagamento) {
          const fechada = await manager.createQueryBuilder(Comanda, 'comanda')
            .leftJoinAndSelect('comanda.mesa', 'mesa', 'mesa.tenantId = :tenantId', { tenantId })
            .leftJoinAndSelect('comanda.cliente', 'cliente', '(cliente.tenantId = :tenantId OR cliente.tenantId IS NULL)', { tenantId })
            .leftJoinAndSelect('comanda.pedidos', 'pedido', 'pedido.tenantId = :tenantId', { tenantId })
            .leftJoinAndSelect('pedido.itens', 'item', 'item.tenantId = :tenantId', { tenantId })
            .leftJoinAndSelect('item.produto', 'produto', 'produto.tenantId = :tenantId', { tenantId })
            .where('comanda.id = :id AND comanda.tenantId = :tenantId', { id, tenantId })
            .getOne();
          if (fechada) {
            const totalPersistido = fechada.pedidos.reduce((totalComanda, pedido) => {
              const totalPedido = pedido.itens.reduce((sum, item) =>
                sum.plus(new Decimal(item.precoUnitario).times(item.quantidade)), new Decimal(0));
              return totalComanda.plus(totalPedido);
            }, new Decimal(0));
            const descricaoEsperada = dto.observacao || `Venda - Comanda ${fechada.id}`;
            // valorPago is validation-only in the existing contract and is not stored on the movement.
            const mesmoValor = new Decimal(movimentoConcluido.valor).equals(totalPersistido);
            const mesmaDescricao = movimentoConcluido.descricao === descricaoEsperada;
            if (mesmoValor && mesmaDescricao) {
              return {
                comandaFechada: fechada,
                caixaId: movimentoConcluido.aberturaCaixaId,
              };
            }
          }
        }
        if (operador.cargo === 'ADMIN' || operador.cargo === 'GERENTE') {
          throw new BadRequestException('Apenas comandas com status ABERTA podem ser fechadas.');
        }
        throw new NotFoundException('Comanda não encontrada.');
      }
      if (comandaBloqueada.status !== ComandaStatus.ABERTA) {
        if (operador.cargo === 'CAIXA') {
          throw new NotFoundException('Comanda não encontrada.');
        }
        throw new BadRequestException(
          'Apenas comandas com status ABERTA podem ser fechadas.',
        );
      }

      // Carregar relações após adquirir o lock da linha raiz evita FOR UPDATE em joins nullable.
      const comanda = await manager.createQueryBuilder(Comanda, 'comanda')
        .leftJoinAndSelect('comanda.mesa', 'mesa', 'mesa.tenantId = :tenantId', { tenantId })
        .leftJoinAndSelect('comanda.cliente', 'cliente', '(cliente.tenantId = :tenantId OR cliente.tenantId IS NULL)', { tenantId })
        .leftJoinAndSelect('comanda.pedidos', 'pedido', 'pedido.tenantId = :tenantId', { tenantId })
        .leftJoinAndSelect('pedido.itens', 'item', 'item.tenantId = :tenantId', { tenantId })
        .leftJoinAndSelect('item.produto', 'produto', 'produto.tenantId = :tenantId', { tenantId })
        .where('comanda.id = :id AND comanda.tenantId = :tenantId', { id, tenantId })
        .getOne();
      if (!comanda) {
        throw new NotFoundException(`Comanda com ID "${id}" não encontrada.`);
      }

      const total = comanda.pedidos.reduce((totalComanda, pedido) => {
        const totalPedido = pedido.itens.reduce((sum, item) => {
          const valorItem = new Decimal(item.precoUnitario).times(item.quantidade);
          return sum.plus(valorItem);
        }, new Decimal(0));
        return totalComanda.plus(totalPedido);
      }, new Decimal(0));
      const totalNumber = total.toNumber();

      this.logger.log(`💰 Total da comanda: R$ ${totalNumber.toFixed(2)}`);
      if (dto.formaPagamento === 'DINHEIRO') {
        if (!dto.valorPago) {
          throw new BadRequestException(
            'Valor pago é obrigatório quando a forma de pagamento é DINHEIRO.',
          );
        }
        if (dto.valorPago < totalNumber) {
          throw new BadRequestException(
            `Valor pago (R$ ${dto.valorPago.toFixed(2)}) é menor que o total da comanda (R$ ${totalNumber.toFixed(2)}).`,
          );
        }
      }

      // Busca tenant-aware existente e depois bloqueia/revalida a mesma linha dentro da transação.
      const caixaAberto = await manager.findOne(AberturaCaixa, {
        where: {
          tenantId,
          funcionarioId: operador.id,
          status: StatusCaixa.ABERTO,
        },
        order: { criadoEm: 'DESC' },
        lock: { mode: 'pessimistic_write' },
      });
      if (!caixaAberto) {
        throw new BadRequestException(
          'Não há caixa aberto para este operador neste tenant. Abra o caixa antes de fechar comandas.',
        );
      }
      if (operador.cargo === 'CAIXA') {
        if (!caixaAberto.turnoFuncionarioId) {
          throw new BadRequestException('É necessário um turno ativo para fechar comandas.');
        }
        const turnoAtivo = await manager.findOne(TurnoFuncionario, {
          where: {
            id: caixaAberto.turnoFuncionarioId,
            tenantId,
            funcionarioId: operador.id,
            ativo: true,
            checkOut: IsNull(),
          },
          lock: { mode: 'pessimistic_write' },
        });
        if (!turnoAtivo) {
          throw new BadRequestException('É necessário um turno ativo para fechar comandas.');
        }
      }

      try {
        await this.caixaService.registrarVenda(
          {
            aberturaCaixaId: caixaAberto.id,
            comandaId: comanda.id,
            comandaNumero: comanda.id,
            valor: totalNumber,
            formaPagamento: dto.formaPagamento,
            descricao: dto.observacao,
          },
          { manager, tenantId },
        );
      } catch (error) {
        this.logger.error(
          `❌ Falha ao registrar venda no caixa para comanda ${comanda.id}: ${error.message}`,
        );
        throw new BadRequestException(
          `Não foi possível registrar a venda no caixa: ${error.message}. ` +
          'A comanda permanece aberta. Verifique se o caixa está aberto e tente novamente.',
        );
      }

      if (comanda.mesa) {
        comanda.mesa.status = MesaStatus.LIVRE;
        await manager.save(Mesa, comanda.mesa);
      }
      comanda.status = ComandaStatus.FECHADA;
      comanda.dataFechamento = new Date();
      const comandaFechada = await manager.save(Comanda, comanda);
      return { comandaFechada, caixaId: caixaAberto.id };
    });

    // Eventos e caches são efeitos pós-commit: falha externa não regrava a venda.
    try {
      this.pedidosGateway.emitCaixaAtualizado(resultado.caixaId, tenantId);
    } catch (error) {
      this.logger.error(`Falha pós-commit ao emitir atualização do caixa ${resultado.caixaId}: ${error?.message ?? error}`);
    }
    this.logger.log(`🪑 Comanda ${id} fechada ou retry confirmado após commit`);
    const comandaFechada = resultado.comandaFechada;
    // Invalidar cache após fechar comanda (afeta comandas e mesas)
    try {
      await this.cacheInvalidationService.invalidateComandas();
    } catch (error) {
      this.logger.error(`Falha pós-commit ao invalidar cache da comanda ${id}: ${error?.message ?? error}`);
    }
    
    try {
      this.pedidosGateway.emitComandaAtualizada(comandaFechada);
    } catch (error) {
      this.logger.error(`Falha pós-commit ao emitir atualização da comanda ${id}: ${error?.message ?? error}`);
    }

    this.logger.log(`✅ Comanda ${id} fechada com sucesso`);

    return comandaFechada;
  }

  async update(id: string, updateComandaDto: any): Promise<Comanda> {
    const tenantId = this.getTenantId();
    if (!tenantId) {
      throw new NotFoundException(`Comanda com ID "${id}" não encontrada.`);
    }

    const comanda = await this.comandaRepository.findOne({
      where: { id, tenantId },
    });
    if (!comanda) {
      throw new NotFoundException(`Comanda com ID "${id}" não encontrada.`);
    }
    Object.assign(comanda, updateComandaDto, { tenantId });
    const comandaAtualizada = await this.comandaRepository.save(comanda);
    
    // Invalidar cache após atualizar comanda
    await this.cacheInvalidationService.invalidateComandas();
    
    this.pedidosGateway.emitComandaAtualizada(comandaAtualizada);
    return comandaAtualizada;
  }

  async remove(id: string): Promise<void> {
    const comanda = await this.findOne(id);
    await this.comandaRepository.remove(comanda);
  }

  async updateLocal(
    comandaId: string,
    dto: { mesaId?: string | null; pontoEntregaId?: string | null },
  ): Promise<Comanda> {
    const comanda = await this.comandaRepository.rawRepository.findOne({
      where: { id: comandaId },
      relations: ['mesa', 'pontoEntrega'],
    });
    if (!comanda) throw new NotFoundException(`Comanda "${comandaId}" não encontrada.`);

    if (comanda.status !== ComandaStatus.ABERTA) {
      throw new BadRequestException(
        'Apenas comandas abertas podem ter o local alterado.',
      );
    }

    // Se for mesa
    if (dto.mesaId) {
      const mesa = await this.mesaRepository.rawRepository.findOne({
        where: { id: dto.mesaId },
      });
      if (!mesa) {
        throw new NotFoundException(
          `Mesa com ID "${dto.mesaId}" não encontrada.`,
        );
      }
      if (mesa.tenantId !== comanda.tenantId) {
        throw new BadRequestException(
          'A mesa informada não pertence ao mesmo tenant da comanda.',
        );
      }
      comanda.mesa = mesa;
      comanda.pontoEntrega = null;
      comanda.pontoEntregaId = null;
      this.logger.log(
        `🔄 Comanda ${comandaId} vinculada à Mesa ${mesa.numero}`,
      );
    }
    // Se for ponto de entrega
    else if (dto.pontoEntregaId) {
      const ponto = await this.pontoEntregaRepository.rawRepository.findOne({
        where: { id: dto.pontoEntregaId },
      });
      if (!ponto) {
        throw new NotFoundException(
          `Ponto de entrega com ID "${dto.pontoEntregaId}" não encontrado.`,
        );
      }
      if (ponto.tenantId !== comanda.tenantId) {
        throw new BadRequestException(
          'O ponto de entrega informado não pertence ao mesmo tenant da comanda.',
        );
      }
      if (!ponto.ativo) {
        throw new BadRequestException(
          `O ponto de entrega "${ponto.nome}" está desativado.`,
        );
      }
      comanda.pontoEntrega = ponto;
      comanda.pontoEntregaId = dto.pontoEntregaId;
      comanda.mesa = null;
      this.logger.log(
        `🔄 Comanda ${comandaId} vinculada ao Ponto ${ponto.nome}`,
      );
    }
    // Se for remover ambos
    else {
      comanda.mesa = null;
      comanda.pontoEntrega = null;
      comanda.pontoEntregaId = null;
      this.logger.log(`🔄 Comanda ${comandaId} sem local definido`);
    }

    const comandaAtualizada = await this.comandaRepository.rawRepository.save(comanda);
    this.pedidosGateway.emitComandaAtualizada(comandaAtualizada);

    return comandaAtualizada;
  }

  async updatePontoEntrega(
    comandaId: string,
    dto: UpdatePontoEntregaComandaDto,
  ): Promise<Comanda> {
    const comanda = await this.comandaRepository.rawRepository.findOne({
      where: { id: comandaId },
      relations: ['pontoEntrega'],
    });
    if (!comanda) throw new NotFoundException(`Comanda "${comandaId}" não encontrada.`);

    if (comanda.status !== ComandaStatus.ABERTA) {
      throw new BadRequestException(
        'Apenas comandas abertas podem ter o ponto de entrega alterado.',
      );
    }

    // Verifica se tem pedidos EM_PREPARO
    const pedidosEmPreparo = await this.pedidoRepository
      .createQueryBuilder('pedido')
      .leftJoin('pedido.itens', 'item')
      .where('pedido.comanda.id = :comandaId', { comandaId })
      .andWhere('item.status = :status', { status: PedidoStatus.EM_PREPARO })
      .getCount();

    if (pedidosEmPreparo > 0) {
      this.logger.warn(
        `⚠️ Cliente mudou ponto de entrega com ${pedidosEmPreparo} pedido(s) em preparo - Comanda ${comandaId}`,
      );
      // Não bloqueia, apenas alerta
    }

    const novoPonto = await this.pontoEntregaRepository.rawRepository.findOne({
      where: { id: dto.pontoEntregaId },
    });

    if (!novoPonto) {
      throw new NotFoundException(
        `Ponto de entrega com ID "${dto.pontoEntregaId}" não encontrado.`,
      );
    }

    if (novoPonto.tenantId !== comanda.tenantId) {
      throw new BadRequestException(
        'O ponto de entrega informado não pertence ao mesmo tenant da comanda.',
      );
    }

    if (!novoPonto.ativo) {
      throw new BadRequestException(
        `O ponto de entrega "${novoPonto.nome}" está desativado.`,
      );
    }

    comanda.pontoEntrega = novoPonto;
    comanda.pontoEntregaId = dto.pontoEntregaId;

    const comandaAtualizada = await this.comandaRepository.rawRepository.save(comanda);

    this.logger.log(
      `🔄 Ponto de entrega alterado: Comanda ${comandaId} → ${novoPonto.nome}`,
    );

    // Emite evento WebSocket para notificar mudança de local
    this.pedidosGateway.emitComandaAtualizada(comandaAtualizada);
    this.logger.log(
      `📡 Evento 'comanda_atualizada' emitido para comanda ${comandaId}`,
    );

    return this.comandaRepository.rawRepository.findOne({
      where: { id: comandaId },
      relations: ['pontoEntrega', 'mesa', 'cliente', 'pedidos', 'pedidos.itens'],
    });
  }
}
