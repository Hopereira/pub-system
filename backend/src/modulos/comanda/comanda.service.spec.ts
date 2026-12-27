import { Test, TestingModule } from '@nestjs/testing';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { REQUEST } from '@nestjs/core';
import { ComandaService } from './comanda.service';
import { ComandaRepository } from './comanda.repository';
import { ComandaAgregadoRepository } from './comanda-agregado.repository';
import { MesaRepository } from '../mesa/mesa.repository';
import { ClienteRepository } from '../cliente/cliente.repository';
import { PaginaEventoRepository } from '../pagina-evento/pagina-evento.repository';
import { EventoRepository } from '../evento/evento.repository';
import { PedidoRepository } from '../pedido/pedido.repository';
import { ItemPedidoRepository } from '../pedido/item-pedido.repository';
import { PontoEntregaRepository } from '../ponto-entrega/ponto-entrega.repository';
import { PedidosGateway } from '../pedido/pedidos.gateway';
import { CaixaService } from '../caixa/caixa.service';
import { CacheInvalidationService } from '../../cache/cache-invalidation.service';
import { TenantContextService } from '../../common/tenant/tenant-context.service';
import { Comanda, ComandaStatus } from './entities/comanda.entity';
import { MesaStatus } from '../mesa/entities/mesa.entity';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PedidoStatus } from '../pedido/enums/pedido-status.enum';
import { FormaPagamento } from '../caixa/dto/create-venda.dto';
import { PublicComandaTokenService } from '../../common/public-comanda/public-comanda-token.service';

describe('ComandaService', () => {
  let service: ComandaService;
  let comandaRepository: any;
  let mesaRepository: any;
  let clienteRepository: any;
  let pontoEntregaRepository: any;
  let pedidosGateway: any;
  let caixaService: any;

  // Mock do EntityManager para transações
  const mockTransactionManager = {
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    createQueryBuilder: jest.fn(),
  };

  const mockTenantQueryRunner = {
    connect: jest.fn(),
    startTransaction: jest.fn(),
    query: jest.fn(),
    manager: mockTransactionManager,
    commitTransaction: jest.fn(),
    rollbackTransaction: jest.fn(),
    release: jest.fn(),
    isTransactionActive: true,
    isReleased: false,
  };

  const mockComandaRepository = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    preload: jest.fn(),
    remove: jest.fn(),
    createQueryBuilder: jest.fn(),
    findAbertasComRelacoes: jest.fn(),
    findByMesaId: jest.fn(),
    findByIdPublic: jest.fn(),
    count: jest.fn(),
    findAndCount: jest.fn(),
    manager: {
      transaction: jest.fn((cb) => cb(mockTransactionManager)),
    },
    rawRepository: {
      findOne: jest.fn(),
      find: jest.fn(),
      save: jest.fn(),
      manager: {
        transaction: jest.fn((cb) => cb(mockTransactionManager)),
        createQueryBuilder: jest.fn(),
        connection: {
          createQueryRunner: jest.fn(() => mockTenantQueryRunner),
        },
      },
    },
  };

  const mockMesaRepository = {
    findOne: jest.fn(),
    save: jest.fn(),
    rawRepository: {
      findOne: jest.fn(),
      save: jest.fn(),
    },
  };

  const mockClienteRepository = {
    findOne: jest.fn(),
  };

  const mockPaginaEventoRepository = {
    findOne: jest.fn(),
    rawRepository: { findOne: jest.fn() },
  };

  const mockEventoRepository = {
    findOne: jest.fn(),
    rawRepository: { findOne: jest.fn() },
  };

  const mockPedidoRepository = {
    createQueryBuilder: jest.fn(),
  };

  const mockItemPedidoRepository = {
    findOne: jest.fn(),
  };

  const mockPontoEntregaRepository = {
    findOne: jest.fn(),
    rawRepository: {
      findOne: jest.fn(),
      save: jest.fn(),
    },
  };

  const mockComandaAgregadoRepository = {
    create: jest.fn(),
    save: jest.fn(),
  };

  const mockPedidosGateway = {
    emitComandaAtualizada: jest.fn(),
    emitCaixaAtualizado: jest.fn(),
    emitNovoPedido: jest.fn(),
    emitNovaComanda: jest.fn(),
  };

  const mockCaixaService = {
    getCaixaAbertoAtual: jest.fn(),
    registrarVenda: jest.fn(),
  };
  const mockCacheInvalidationService = {
    generateCacheKey: jest.fn(async (entity: string, params: string, tenantId: string) => `${entity}:${tenantId}:epoch:local:0:${params}`),
    invalidateAmbientes: jest.fn(), invalidateProdutos: jest.fn(), invalidateMesas: jest.fn(),
    invalidateComandas: jest.fn(), invalidatePedidos: jest.fn(), invalidatePattern: jest.fn(),
    invalidateMultiple: jest.fn(),
  };

  // Mock data
  const mockMesa = {
    id: 'mesa-uuid-1',
    numero: 1,
    status: MesaStatus.LIVRE,
    ambiente: { id: 'ambiente-1', nome: 'Salão' },
  };

  const mockCliente = {
    id: 'cliente-uuid-1',
    nome: 'João Silva',
    cpf: '12345678901',
  };

  const mockPontoEntrega = {
    id: 'ponto-uuid-1',
    nome: 'Balcão Principal',
    ativo: true,
  };

  const mockComanda = {
    id: 'comanda-uuid-1',
    status: ComandaStatus.ABERTA,
    mesa: mockMesa,
    cliente: mockCliente,
    pedidos: [],
    agregados: [],
  };

  const mockPedido = {
    id: 'pedido-uuid-1',
    status: PedidoStatus.FEITO,
    total: 50.0,
    itens: [
      {
        id: 'item-uuid-1',
        quantidade: 2,
        precoUnitario: 25.0,
        status: PedidoStatus.FEITO,
        produto: { nome: 'Cerveja' },
      },
    ],
  };

  const mockCaixaAberto = {
    id: 'caixa-uuid-1',
    valorInicial: 100,
    status: 'ABERTO',
  };

  const mockPublicComandaTokenService = {
    issue: jest.fn().mockReturnValue('public-capability-token'),
    verify: jest.fn().mockReturnValue({
      tenantId: 'tenant-uuid-1',
      comandaId: 'comanda-uuid-1',
      scope: 'public_comanda',
      iat: 1_750_000_000,
      exp: 1_750_043_200,
    }),
    getExpiresAt: jest.fn().mockReturnValue('2026-08-21T00:00:00.000Z'),
  };

  const mockTenantContext = {
    getTenantId: jest.fn().mockReturnValue('tenant-uuid'),
    hasTenant: jest.fn().mockReturnValue(true),
    setTenantId: jest.fn(),
  };

  const mockRequest: any = { tenantId: 'tenant-uuid' };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ComandaService,
        {
          provide: ComandaRepository,
          useValue: mockComandaRepository,
        },
        {
          provide: MesaRepository,
          useValue: mockMesaRepository,
        },
        {
          provide: ClienteRepository,
          useValue: mockClienteRepository,
        },
        {
          provide: PaginaEventoRepository,
          useValue: mockPaginaEventoRepository,
        },
        {
          provide: EventoRepository,
          useValue: mockEventoRepository,
        },
        {
          provide: PedidoRepository,
          useValue: mockPedidoRepository,
        },
        {
          provide: ItemPedidoRepository,
          useValue: mockItemPedidoRepository,
        },
        {
          provide: PontoEntregaRepository,
          useValue: mockPontoEntregaRepository,
        },
        {
          provide: ComandaAgregadoRepository,
          useValue: mockComandaAgregadoRepository,
        },
        {
          provide: PedidosGateway,
          useValue: mockPedidosGateway,
        },
        {
          provide: CaixaService,
          useValue: mockCaixaService,
        },
        {
          provide: CACHE_MANAGER,
          useValue: { get: jest.fn(), set: jest.fn(), del: jest.fn() },
        },
        {
          provide: CacheInvalidationService,
          useValue: mockCacheInvalidationService,
        },
        {
          provide: TenantContextService,
          useValue: mockTenantContext,
        },
        {
          provide: REQUEST,
          useValue: mockRequest,
        },
        {
          provide: PublicComandaTokenService,
          useValue: mockPublicComandaTokenService,
        },
      ],
    }).compile();

    service = await module.resolve<ComandaService>(ComandaService);
    comandaRepository = module.get(ComandaRepository);
    mesaRepository = module.get(MesaRepository);
    clienteRepository = module.get(ClienteRepository);
    pontoEntregaRepository = module.get(PontoEntregaRepository);
    pedidosGateway = module.get(PedidosGateway);
    caixaService = module.get(CaixaService);
  });

  afterEach(() => {
    jest.clearAllMocks();
    mockTenantContext.getTenantId.mockReturnValue('tenant-uuid');
    mockTenantContext.hasTenant.mockReturnValue(true);
    mockRequest.tenant = undefined;
    mockRequest.user = undefined;
    mockRequest.headers = undefined;
  });

  it('deve estar definido', () => {
    expect(service).toBeDefined();
  });

  describe('issuePublicAccess', () => {
    const issuerTenantId = 'tenant-uuid-1';

    beforeEach(() => {
      mockComandaRepository.findOne.mockResolvedValue({
        id: mockComanda.id,
        tenantId: issuerTenantId,
        status: ComandaStatus.ABERTA,
      });
    });

    it('emite DTO mínimo usando lookup tenant-aware e exp real', async () => {
      const result = await service.issuePublicAccess(mockComanda.id);

      expect(mockComandaRepository.findOne).toHaveBeenCalledWith({
        where: { id: mockComanda.id },
      });
      expect(mockComandaRepository.rawRepository.findOne).not.toHaveBeenCalled();
      expect(mockPublicComandaTokenService.issue).toHaveBeenCalledWith(
        issuerTenantId,
        mockComanda.id,
      );
      expect(mockPublicComandaTokenService.verify).toHaveBeenCalledWith(
        'public-capability-token',
        mockComanda.id,
      );
      expect(mockPublicComandaTokenService.getExpiresAt).toHaveBeenCalledWith(
        expect.objectContaining({ exp: 1_750_043_200 }),
      );
      expect(result).toEqual({
        comandaId: mockComanda.id,
        publicAccessToken: 'public-capability-token',
        expiresAt: '2026-08-21T00:00:00.000Z',
      });
    });

    it('não emite para comanda fechada', async () => {
      mockComandaRepository.findOne.mockResolvedValue({
        ...mockComanda,
        status: ComandaStatus.FECHADA,
      });

      await expect(service.issuePublicAccess(mockComanda.id)).rejects.toThrow(
        ForbiddenException,
      );
      expect(mockPublicComandaTokenService.issue).not.toHaveBeenCalled();
    });

    it('não emite para comanda paga', async () => {
      mockComandaRepository.findOne.mockResolvedValue({
        ...mockComanda,
        status: ComandaStatus.PAGA,
      });

      await expect(service.issuePublicAccess(mockComanda.id)).rejects.toThrow(
        ForbiddenException,
      );
      expect(mockPublicComandaTokenService.issue).not.toHaveBeenCalled();
    });

    it('retorna 404 quando o lookup tenant-aware não encontra a comanda', async () => {
      mockComandaRepository.findOne.mockResolvedValue(null);

      await expect(service.issuePublicAccess(mockComanda.id)).rejects.toThrow(
        NotFoundException,
      );
      expect(mockPublicComandaTokenService.issue).not.toHaveBeenCalled();
    });

    it('falha fechado quando tenantId está ausente', async () => {
      mockComandaRepository.findOne.mockResolvedValue({
        ...mockComanda,
        tenantId: null,
      });

      await expect(service.issuePublicAccess(mockComanda.id)).rejects.toThrow(
        ForbiddenException,
      );
      expect(mockPublicComandaTokenService.issue).not.toHaveBeenCalled();
    });

    it('não retorna DTO parcial quando a emissão falha', async () => {
      mockPublicComandaTokenService.issue.mockImplementationOnce(() => {
        throw new Error('issuer failure');
      });

      await expect(service.issuePublicAccess(mockComanda.id)).rejects.toThrow('issuer failure');
    });

    it('não aceita binding de tenant divergente no token emitido', async () => {
      mockPublicComandaTokenService.verify.mockReturnValueOnce({
        ...mockPublicComandaTokenService.verify(),
        tenantId: 'other-tenant',
      });

      await expect(service.issuePublicAccess(mockComanda.id)).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('createPublicWithAccess', () => {
    const publicComanda = {
      ...mockComanda,
      id: 'comanda-uuid-1',
      tenantId: 'tenant-uuid-1',
      status: ComandaStatus.ABERTA,
    } as Comanda;

    const sourceCases = [
      ['paginaEventoId', mockPaginaEventoRepository],
      ['eventoId', mockEventoRepository],
      ['mesaId', mockMesaRepository],
      ['pontoEntregaId', mockPontoEntregaRepository],
    ] as const;

    beforeEach(() => {
      mockTenantContext.hasTenant.mockReturnValue(false);
      mockTenantContext.getTenantId.mockReturnValue(null);
      mockRequest.tenant = undefined;
      mockRequest.user = undefined;
      jest.spyOn(service, 'create').mockResolvedValue(publicComanda);
      mockPublicComandaTokenService.verify.mockReturnValue({
        tenantId: publicComanda.tenantId,
        comandaId: publicComanda.id,
        scope: 'public_comanda',
        iat: 1_750_000_000,
        exp: 1_750_043_200,
      });
    });

    it.each(sourceCases)('resolve tenant via %s', async (field, repository) => {
      repository.rawRepository.findOne.mockResolvedValue({
        id: `${field}-id`,
        tenantId: publicComanda.tenantId,
      });

      const result = await service.createPublicWithAccess({
        [field]: `${field}-id`,
      } as any);

      expect(result).toEqual({
        comanda: publicComanda,
        publicAccessToken: 'public-capability-token',
        expiresAt: '2026-08-21T00:00:00.000Z',
      });
    });

    it('permite múltiplas fontes do mesmo tenant', async () => {
      mockPaginaEventoRepository.rawRepository.findOne.mockResolvedValue({
        id: 'pagina-1',
        tenantId: publicComanda.tenantId,
      });
      mockEventoRepository.rawRepository.findOne.mockResolvedValue({
        id: 'evento-1',
        tenantId: publicComanda.tenantId,
      });

      await expect(
        service.createPublicWithAccess({
          paginaEventoId: 'pagina-1',
          eventoId: 'evento-1',
        } as any),
      ).resolves.toMatchObject({ comanda: publicComanda });
    });

    it('nega múltiplas fontes de tenants diferentes', async () => {
      mockPaginaEventoRepository.rawRepository.findOne.mockResolvedValue({
        id: 'pagina-1',
        tenantId: 'tenant-a',
      });
      mockEventoRepository.rawRepository.findOne.mockResolvedValue({
        id: 'evento-1',
        tenantId: 'tenant-b',
      });

      await expect(
        service.createPublicWithAccess({
          paginaEventoId: 'pagina-1',
          eventoId: 'evento-1',
        } as any),
      ).rejects.toThrow(ForbiddenException);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('nega conflito entre recurso confiável e tenant do request', async () => {
      mockPaginaEventoRepository.rawRepository.findOne.mockResolvedValue({
        id: 'pagina-1',
        tenantId: 'tenant-b',
      });
      mockRequest.tenant = { id: 'tenant-a' };

      await expect(
        service.createPublicWithAccess({ paginaEventoId: 'pagina-1' } as any),
      ).rejects.toThrow(ForbiddenException);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('nega criação sem recurso tenant-bound', async () => {
      await expect(
        service.createPublicWithAccess({ clienteId: 'cliente-1' } as any),
      ).rejects.toThrow(BadRequestException);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('não emite token quando create falha', async () => {
      mockPaginaEventoRepository.rawRepository.findOne.mockResolvedValue({
        id: 'pagina-1',
        tenantId: publicComanda.tenantId,
      });
      jest.spyOn(service, 'create').mockRejectedValueOnce(new Error('create failure'));

      await expect(
        service.createPublicWithAccess({ paginaEventoId: 'pagina-1' } as any),
      ).rejects.toThrow('create failure');
      expect(mockPublicComandaTokenService.issue).not.toHaveBeenCalled();
      expect(mockPublicComandaTokenService.verify).not.toHaveBeenCalled();
    });

    it('falha antes de criar quando o token service não está disponível', async () => {
      mockPaginaEventoRepository.rawRepository.findOne.mockResolvedValue({
        id: 'pagina-1',
        tenantId: publicComanda.tenantId,
      });
      (service as any).publicComandaTokenService = undefined;

      await expect(
        service.createPublicWithAccess({ paginaEventoId: 'pagina-1' } as any),
      ).rejects.toThrow(ForbiddenException);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('falha fechado se o resultado não for ABERTA', async () => {
      mockPaginaEventoRepository.rawRepository.findOne.mockResolvedValue({
        id: 'pagina-1',
        tenantId: publicComanda.tenantId,
      });
      jest.spyOn(service, 'create').mockResolvedValueOnce({
        ...publicComanda,
        status: ComandaStatus.FECHADA,
      });

      await expect(
        service.createPublicWithAccess({ paginaEventoId: 'pagina-1' } as any),
      ).rejects.toThrow(ForbiddenException);
      expect(mockPublicComandaTokenService.issue).not.toHaveBeenCalled();
    });

    it('valida binding do token e exp real', async () => {
      mockPaginaEventoRepository.rawRepository.findOne.mockResolvedValue({
        id: 'pagina-1',
        tenantId: publicComanda.tenantId,
      });

      const result = await service.createPublicWithAccess({
        paginaEventoId: 'pagina-1',
      } as any);

      expect(mockPublicComandaTokenService.issue).toHaveBeenCalledWith(
        publicComanda.tenantId,
        publicComanda.id,
      );
      expect(mockPublicComandaTokenService.verify).toHaveBeenCalledWith(
        'public-capability-token',
        publicComanda.id,
      );
      expect(mockPublicComandaTokenService.getExpiresAt).toHaveBeenCalledWith(
        expect.objectContaining({ exp: 1_750_043_200 }),
      );
      expect(result.expiresAt).toBe('2026-08-21T00:00:00.000Z');
    });

    it('nega token com tenant divergente', async () => {
      mockPaginaEventoRepository.rawRepository.findOne.mockResolvedValue({
        id: 'pagina-1',
        tenantId: publicComanda.tenantId,
      });
      mockPublicComandaTokenService.verify.mockReturnValueOnce({
        tenantId: 'tenant-other',
        comandaId: publicComanda.id,
        scope: 'public_comanda',
        iat: 1_750_000_000,
        exp: 1_750_043_200,
      });

      await expect(
        service.createPublicWithAccess({ paginaEventoId: 'pagina-1' } as any),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  // ============================================
  // TESTES: create()
  // ============================================
  describe('create', () => {
    it('deve criar comanda com mesa', async () => {
      const createDto = { mesaId: mockMesa.id, clienteId: mockCliente.id };

      mockTransactionManager.findOne
        .mockResolvedValueOnce({ ...mockMesa, status: MesaStatus.LIVRE }) // Mesa
        .mockResolvedValueOnce(mockCliente) // Cliente
        .mockResolvedValueOnce(null); // Comanda aberta existente

      mockTransactionManager.create.mockReturnValue(mockComanda);
      mockTransactionManager.save.mockResolvedValue(mockComanda);
      mockComandaRepository.findOne.mockResolvedValue(mockComanda);

      const result = await service.create(createDto);

      expect(result).toBeDefined();
      expect(mockComandaRepository.manager.transaction).toHaveBeenCalled();
    });

    it('deve lançar erro se mesa E ponto de entrega forem informados', async () => {
      const createDto = {
        mesaId: mockMesa.id,
        pontoEntregaId: mockPontoEntrega.id,
        clienteId: mockCliente.id,
      };

      await expect(service.create(createDto)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.create(createDto)).rejects.toThrow(
        'A comanda não pode ter mesa E ponto de entrega ao mesmo tempo.',
      );
    });

    it('deve lançar erro se não tiver mesa nem cliente', async () => {
      const createDto = { pontoEntregaId: mockPontoEntrega.id };

      await expect(service.create(createDto)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.create(createDto)).rejects.toThrow(
        'Comandas sem mesa precisam estar associadas a um cliente.',
      );
    });

    it('deve lançar erro se mesa não existir', async () => {
      const createDto = { mesaId: 'mesa-inexistente', clienteId: mockCliente.id };

      mockTransactionManager.findOne.mockResolvedValueOnce(null);

      await expect(service.create(createDto)).rejects.toThrow(NotFoundException);
    });

    it('deve lançar erro se mesa já estiver ocupada', async () => {
      const createDto = { mesaId: mockMesa.id };

      mockTransactionManager.findOne.mockResolvedValueOnce({
        ...mockMesa,
        status: MesaStatus.OCUPADA,
      });

      await expect(service.create(createDto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('deve lançar erro se cliente já tiver comanda aberta', async () => {
      const createDto = { mesaId: mockMesa.id, clienteId: mockCliente.id };

      // Resetar mocks para este teste específico
      mockTransactionManager.findOne.mockReset();
      mockTransactionManager.findOne
        .mockResolvedValueOnce({ ...mockMesa, status: MesaStatus.LIVRE }) // Mesa
        .mockResolvedValueOnce(mockCliente) // Cliente
        .mockResolvedValueOnce({ id: 'comanda-existente' }); // Comanda aberta existente

      await expect(service.create(createDto)).rejects.toThrow(
        BadRequestException,
      );

      // Resetar novamente para segunda verificação
      mockTransactionManager.findOne.mockReset();
      mockTransactionManager.findOne
        .mockResolvedValueOnce({ ...mockMesa, status: MesaStatus.LIVRE })
        .mockResolvedValueOnce(mockCliente)
        .mockResolvedValueOnce({ id: 'comanda-existente' });

      await expect(service.create(createDto)).rejects.toThrow(
        /já possui uma comanda aberta/,
      );
    });

    it('deve lançar BadRequestException se tenant não puder ser resolvido', async () => {
      const createDto = { mesaId: mockMesa.id, clienteId: mockCliente.id };

      mockMesaRepository.rawRepository.findOne.mockResolvedValue(null);
      mockPaginaEventoRepository.findOne.mockResolvedValue(null);
      mockEventoRepository.findOne.mockResolvedValue(null);

      const moduleSemTenant: TestingModule = await Test.createTestingModule({
        providers: [
          ComandaService,
          { provide: ComandaRepository, useValue: mockComandaRepository },
          { provide: MesaRepository, useValue: { ...mockMesaRepository, rawRepository: { findOne: jest.fn().mockResolvedValue(null) } } },
          { provide: ClienteRepository, useValue: mockClienteRepository },
          { provide: PaginaEventoRepository, useValue: { rawRepository: { findOne: jest.fn().mockResolvedValue(null) } } },
          { provide: EventoRepository, useValue: { rawRepository: { findOne: jest.fn().mockResolvedValue(null) } } },
          { provide: PedidoRepository, useValue: mockPedidoRepository },
          { provide: ItemPedidoRepository, useValue: mockItemPedidoRepository },
          { provide: PontoEntregaRepository, useValue: mockPontoEntregaRepository },
          { provide: ComandaAgregadoRepository, useValue: mockComandaAgregadoRepository },
          { provide: PedidosGateway, useValue: mockPedidosGateway },
          { provide: CaixaService, useValue: mockCaixaService },
          { provide: CACHE_MANAGER, useValue: { get: jest.fn(), set: jest.fn(), del: jest.fn() } },
          { provide: CacheInvalidationService, useValue: { generateCacheKey: jest.fn(async (entity: string, params: string, tenantId: string) => `${entity}:${tenantId}:epoch:local:0:${params}`), invalidateAmbientes: jest.fn(), invalidateProdutos: jest.fn(), invalidateMesas: jest.fn(), invalidateComandas: jest.fn(), invalidatePedidos: jest.fn(), invalidatePattern: jest.fn(), invalidateMultiple: jest.fn() } },
          { provide: TenantContextService, useValue: { getTenantId: jest.fn().mockImplementation(() => { throw new Error('no tenant'); }), hasTenant: jest.fn().mockReturnValue(false) } },
          { provide: REQUEST, useValue: {} },
        ],
      }).compile();

      const serviceSemTenant = await moduleSemTenant.resolve<ComandaService>(ComandaService);

      await expect(serviceSemTenant.create(createDto)).rejects.toThrow(
        'Tenant não identificado. Impossível criar comanda.',
      );
    });

    it('deve salvar comanda com tenantId do contexto', async () => {
      const createDto = { mesaId: mockMesa.id, clienteId: mockCliente.id };

      mockTransactionManager.findOne
        .mockResolvedValueOnce({ ...mockMesa, status: MesaStatus.LIVRE })
        .mockResolvedValueOnce(mockCliente)
        .mockResolvedValueOnce(null);

      const comandaComTenant = { ...mockComanda, tenantId: 'tenant-uuid' };
      mockTransactionManager.create.mockReturnValue(comandaComTenant);
      mockTransactionManager.save.mockResolvedValue(comandaComTenant);
      mockComandaRepository.findOne.mockResolvedValue(comandaComTenant);

      const result = await service.create(createDto);

      expect(result).toBeDefined();
      expect((result as any).tenantId).toBe('tenant-uuid');
    });

    it('deve permitir cliente global (tenant_id NULL) associado a comanda tenant-scoped', async () => {
      const createDto = { mesaId: mockMesa.id, clienteId: mockCliente.id };

      const clienteGlobal = { ...mockCliente, tenantId: null };
      mockTransactionManager.findOne
        .mockResolvedValueOnce({ ...mockMesa, status: MesaStatus.LIVRE })
        .mockResolvedValueOnce(clienteGlobal)
        .mockResolvedValueOnce(null);

      const comandaComTenant = { ...mockComanda, tenantId: 'tenant-uuid', cliente: clienteGlobal };
      mockTransactionManager.create.mockReturnValue(comandaComTenant);
      mockTransactionManager.save.mockResolvedValue(comandaComTenant);
      mockComandaRepository.findOne.mockResolvedValue(comandaComTenant);

      const result = await service.create(createDto);

      expect(result).toBeDefined();
      expect((result as any).tenantId).toBe('tenant-uuid');
      expect((result as any).cliente.tenantId).toBeNull();
    });
  });

  // ============================================
  // TESTES: findAll()
  // ============================================
  describe('findAll', () => {
    it('deve retornar lista paginada de comandas', async () => {
      mockComandaRepository.findAndCount.mockResolvedValue([[mockComanda], 1]);

      const result = await service.findAll();

      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
      expect(mockComandaRepository.findAndCount).toHaveBeenCalled();
    });

    it('deve retornar lista vazia se não houver comandas', async () => {
      mockComandaRepository.findAndCount.mockResolvedValue([[], 0]);

      const result = await service.findAll();

      expect(result.data).toHaveLength(0);
      expect(result.meta.total).toBe(0);
    });
  });

  // ============================================
  // TESTES: findOne()
  // ============================================
  describe('findOne', () => {
    it('deve retornar comanda por ID', async () => {
      const comandaComPedidos = {
        ...mockComanda,
        pedidos: [mockPedido],
      };
      mockComandaRepository.findOne.mockResolvedValue(comandaComPedidos);

      const result = await service.findOne(mockComanda.id);

      expect(result).toBeDefined();
      expect(result.id).toBe(mockComanda.id);
    });

    it('deve lançar NotFoundException se comanda não existir', async () => {
      mockComandaRepository.findOne.mockResolvedValue(null);

      await expect(service.findOne('id-invalido')).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.findOne('id-invalido')).rejects.toThrow(
        'Comanda com ID "id-invalido" não encontrada.',
      );
    });

    it('deve calcular total da comanda corretamente', async () => {
      const comandaComPedidos = {
        ...mockComanda,
        pedidos: [
          {
            ...mockPedido,
            itens: [
              { quantidade: 2, precoUnitario: 25.0, status: PedidoStatus.FEITO },
              { quantidade: 1, precoUnitario: 30.0, status: PedidoStatus.FEITO },
            ],
          },
        ],
      };
      mockComandaRepository.findOne.mockResolvedValue(comandaComPedidos);

      const result = await service.findOne(mockComanda.id);

      expect((result as any).total).toBe(80); // 2*25 + 1*30
    });

    it('deve ignorar itens cancelados no cálculo do total', async () => {
      const comandaComPedidos = {
        ...mockComanda,
        pedidos: [
          {
            ...mockPedido,
            itens: [
              { quantidade: 2, precoUnitario: 25.0, status: PedidoStatus.FEITO },
              { quantidade: 1, precoUnitario: 100.0, status: PedidoStatus.CANCELADO },
            ],
          },
        ],
      };
      mockComandaRepository.findOne.mockResolvedValue(comandaComPedidos);

      const result = await service.findOne(mockComanda.id);

      expect((result as any).total).toBe(50); // Apenas 2*25, ignora cancelado
    });
  });

  // ============================================
  // TESTES: fecharComanda()
  // ============================================
  describe('fecharComanda', () => {
    const fecharDto = { formaPagamento: FormaPagamento.PIX };
    const operadorAdmin = { id: 'admin-uuid', cargo: 'ADMIN' };
    const makeComandaQuery = (comanda: any) => {
      const query = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(comanda),
      };
      mockTransactionManager.createQueryBuilder.mockReturnValue(query);
      return query;
    };
    const prepareClose = (comanda: any, caixa: any = mockCaixaAberto) => {
      mockTransactionManager.findOne.mockReset();
      mockTransactionManager.findOne
        .mockResolvedValueOnce(comanda)
        .mockResolvedValueOnce(caixa);
      makeComandaQuery(comanda);
      mockTransactionManager.save.mockImplementation(async (_target, entity) => entity ?? _target);
      mockCaixaService.getCaixaAbertoAtual.mockResolvedValue(caixa);
      mockCaixaService.registrarVenda.mockResolvedValue({});
    };

    it('deve fechar comanda com sucesso', async () => {
      const comandaAberta = {
        ...mockComanda,
        status: ComandaStatus.ABERTA,
        pedidos: [mockPedido],
      };

      prepareClose(comandaAberta);

      const result = await service.fecharComanda(mockComanda.id, fecharDto, operadorAdmin);

      expect(result.status).toBe(ComandaStatus.FECHADA);
      expect(result.dataFechamento).toBeInstanceOf(Date);
      expect(mockTransactionManager.save).toHaveBeenCalledWith(
        Comanda,
        expect.objectContaining({
          status: ComandaStatus.FECHADA,
          dataFechamento: expect.any(Date),
        }),
      );
      expect(mockTenantQueryRunner.query).toHaveBeenCalledWith(
        "SELECT set_config('app.current_tenant_id', $1, true)",
        ['tenant-uuid'],
      );
      expect(mockTenantQueryRunner.startTransaction.mock.invocationCallOrder[0])
        .toBeLessThan(mockTenantQueryRunner.query.mock.invocationCallOrder[0]);
      expect(mockTenantQueryRunner.query.mock.invocationCallOrder[0])
        .toBeLessThan(mockTransactionManager.findOne.mock.invocationCallOrder[0]);
      expect(mockTenantQueryRunner.commitTransaction).toHaveBeenCalledTimes(1);
      expect(mockTenantQueryRunner.release).toHaveBeenCalledTimes(1);
      expect(mockCaixaService.registrarVenda).toHaveBeenCalled();
      expect(mockCaixaService.registrarVenda).toHaveBeenCalledWith(
        expect.objectContaining({ comandaId: mockComanda.id }),
        expect.objectContaining({ tenantId: 'tenant-uuid' }),
      );
      expect(mockPedidosGateway.emitCaixaAtualizado).toHaveBeenCalledWith(
        mockCaixaAberto.id,
        'tenant-uuid',
      );
      expect(mockPedidosGateway.emitComandaAtualizada).toHaveBeenCalled();
    });

    it('deve liberar mesa ao fechar comanda', async () => {
      const comandaComMesa = {
        ...mockComanda,
        status: ComandaStatus.ABERTA,
        mesa: { ...mockMesa, status: MesaStatus.OCUPADA },
        pedidos: [mockPedido],
      };

      prepareClose(comandaComMesa);

      await service.fecharComanda(mockComanda.id, fecharDto, operadorAdmin);

      expect(mockTransactionManager.save).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ status: MesaStatus.LIVRE }),
      );
    });

    it('exige turno ativo do próprio caixa dentro da transação', async () => {
      const comandaAberta = { ...mockComanda, status: ComandaStatus.ABERTA, pedidos: [mockPedido] };
      const caixaDoOperador = {
        ...mockCaixaAberto,
        tenantId: 'tenant-uuid',
        funcionarioId: 'cashier-uuid',
        turnoFuncionarioId: 'shift-uuid',
      };
      prepareClose(comandaAberta, caixaDoOperador);
      mockTransactionManager.findOne.mockReset()
        .mockResolvedValueOnce(comandaAberta)
        .mockResolvedValueOnce(caixaDoOperador)
        .mockResolvedValueOnce(null);

      await expect(service.fecharComanda(mockComanda.id, fecharDto, {
        id: 'cashier-uuid', cargo: 'CAIXA',
      })).rejects.toThrow(/turno ativo/);
      expect(mockTransactionManager.findOne).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({
          where: expect.objectContaining({
            id: 'shift-uuid', tenantId: 'tenant-uuid', funcionarioId: 'cashier-uuid',
            ativo: true, checkOut: expect.anything(),
          }),
          lock: { mode: 'pessimistic_write' },
        }),
      );
      expect(mockCaixaService.registrarVenda).not.toHaveBeenCalled();
    });

    it('aceita retry do mesmo operador quando a venda já foi confirmada', async () => {
      const originalDataFechamento = new Date('2026-12-15T14:30:00.000Z');
      const comandaFechada = {
        ...mockComanda,
        status: ComandaStatus.FECHADA,
        dataFechamento: originalDataFechamento,
        pedidos: [mockPedido],
      };
      const movement = {
        tenantId: 'tenant-uuid', comandaId: mockComanda.id, tipo: 'VENDA',
        formaPagamento: FormaPagamento.PIX, aberturaCaixaId: mockCaixaAberto.id,
        funcionarioId: operadorAdmin.id, valor: '50.00',
        descricao: `Venda - Comanda ${mockComanda.id}`,
      };
      mockTransactionManager.findOne.mockReset()
        .mockResolvedValueOnce(comandaFechada)
        .mockResolvedValueOnce(movement);
      makeComandaQuery(comandaFechada);

      const result = await service.fecharComanda(mockComanda.id, fecharDto, operadorAdmin);

      expect(result.status).toBe(ComandaStatus.FECHADA);
      expect(result.dataFechamento).toBe(originalDataFechamento);
      expect(mockCaixaService.registrarVenda).not.toHaveBeenCalled();
      expect(mockTransactionManager.save).not.toHaveBeenCalled();
      expect(mockTransactionManager.createQueryBuilder).toHaveBeenCalled();
    });

    it.each([
      ['valor', { valor: '49.99' }],
      ['descrição', { descricao: 'Outro motivo' }],
    ])('não confirma retry com mesma forma, mas %s divergente', async (_label, mismatch) => {
      const comandaFechada = { ...mockComanda, status: ComandaStatus.FECHADA, pedidos: [mockPedido] };
      const movement = {
        tenantId: 'tenant-uuid', comandaId: mockComanda.id, tipo: 'VENDA',
        formaPagamento: FormaPagamento.PIX, aberturaCaixaId: mockCaixaAberto.id,
        funcionarioId: operadorAdmin.id, valor: '50.00',
        descricao: `Venda - Comanda ${mockComanda.id}`,
        ...mismatch,
      };
      mockTransactionManager.findOne.mockReset()
        .mockResolvedValueOnce(comandaFechada)
        .mockResolvedValueOnce(movement);
      makeComandaQuery(comandaFechada);

      await expect(service.fecharComanda(mockComanda.id, fecharDto, operadorAdmin))
        .rejects.toThrow(BadRequestException);
      expect(mockTransactionManager.createQueryBuilder).toHaveBeenCalled();
      expect(mockCaixaService.registrarVenda).not.toHaveBeenCalled();
    });

    it('reaplica efeitos pós-commit no retry sem registrar uma segunda venda', async () => {
      const comandaAberta = { ...mockComanda, status: ComandaStatus.ABERTA, pedidos: [mockPedido] };
      prepareClose(comandaAberta);
      mockPedidosGateway.emitCaixaAtualizado.mockImplementationOnce(() => { throw new Error('socket transient'); });
      mockPedidosGateway.emitComandaAtualizada.mockImplementationOnce(() => { throw new Error('socket transient'); });
      mockCacheInvalidationService.invalidateComandas.mockRejectedValueOnce(new Error('cache transient'));

      await service.fecharComanda(mockComanda.id, fecharDto, operadorAdmin);

      const comandaFechada = { ...comandaAberta, status: ComandaStatus.FECHADA };
      mockTransactionManager.findOne.mockReset()
        .mockResolvedValueOnce(comandaFechada)
        .mockResolvedValueOnce({
          tenantId: 'tenant-uuid', comandaId: mockComanda.id, tipo: 'VENDA',
          formaPagamento: FormaPagamento.PIX, aberturaCaixaId: mockCaixaAberto.id,
          funcionarioId: operadorAdmin.id, valor: '50.00',
          descricao: `Venda - Comanda ${mockComanda.id}`,
        });
      makeComandaQuery(comandaFechada);

      await service.fecharComanda(mockComanda.id, fecharDto, operadorAdmin);

      expect(mockCaixaService.registrarVenda).toHaveBeenCalledTimes(1);
      expect(mockPedidosGateway.emitCaixaAtualizado).toHaveBeenCalledTimes(2);
      expect(mockPedidosGateway.emitComandaAtualizada).toHaveBeenCalledTimes(2);
      expect(mockCacheInvalidationService.invalidateComandas).toHaveBeenCalledTimes(2);
    });

    it('não revela comanda fechada a outro operador de caixa', async () => {
      const comandaFechada = { ...mockComanda, status: ComandaStatus.FECHADA };
      mockTransactionManager.findOne.mockReset()
        .mockResolvedValueOnce(comandaFechada)
        .mockResolvedValueOnce(null);
      await expect(service.fecharComanda(mockComanda.id, fecharDto, {
        id: 'other-cashier', cargo: 'CAIXA',
      })).rejects.toThrow(NotFoundException);
      expect(mockTransactionManager.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('não revela comanda já paga a operador de caixa sem venda autorizada', async () => {
      mockTransactionManager.findOne.mockReset().mockResolvedValueOnce({
        ...mockComanda, status: ComandaStatus.PAGA,
      });
      await expect(service.fecharComanda(mockComanda.id, fecharDto, {
        id: 'other-cashier', cargo: 'CAIXA',
      })).rejects.toThrow(NotFoundException);
    });

    it('não transforma falha de evento/cache pós-commit em falha do fechamento', async () => {
      const comandaAberta = { ...mockComanda, status: ComandaStatus.ABERTA, pedidos: [mockPedido] };
      prepareClose(comandaAberta);
      mockPedidosGateway.emitCaixaAtualizado.mockImplementation(() => { throw new Error('socket offline'); });
      mockCacheInvalidationService.invalidateComandas.mockRejectedValue(new Error('cache offline'));
      await expect(service.fecharComanda(mockComanda.id, fecharDto, operadorAdmin))
        .resolves.toMatchObject({ status: ComandaStatus.FECHADA });
      expect(mockCaixaService.registrarVenda).toHaveBeenCalledTimes(1);
      mockPedidosGateway.emitCaixaAtualizado.mockReset();
      mockCacheInvalidationService.invalidateComandas.mockReset();
    });

    it('deve lançar erro se comanda não existir', async () => {
      mockTransactionManager.findOne.mockReset().mockResolvedValueOnce(null);

      await expect(
        service.fecharComanda('id-invalido', fecharDto, operadorAdmin),
      ).rejects.toThrow(NotFoundException);
      expect(mockTenantQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(mockTenantQueryRunner.release).toHaveBeenCalledTimes(1);
    });

    it('falha fechada sem executar queries de domínio quando SET LOCAL falha', async () => {
      mockTenantQueryRunner.query.mockRejectedValueOnce(new Error('set local failed'));

      await expect(
        service.fecharComanda(mockComanda.id, fecharDto, operadorAdmin),
      ).rejects.toThrow('set local failed');

      expect(mockTransactionManager.findOne).not.toHaveBeenCalled();
      expect(mockTenantQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(mockTenantQueryRunner.release).toHaveBeenCalledTimes(1);
    });

    it('deve lançar erro se comanda já estiver fechada', async () => {
      const comandaFechada = {
        ...mockComanda,
        status: ComandaStatus.FECHADA,
      };
      mockTransactionManager.findOne.mockReset().mockResolvedValue(comandaFechada);

      await expect(
        service.fecharComanda(mockComanda.id, fecharDto, operadorAdmin),
      ).rejects.toThrow(BadRequestException);
    });

    it('deve lançar erro se não houver caixa aberto', async () => {
      const comandaAberta = {
        ...mockComanda,
        status: ComandaStatus.ABERTA,
        pedidos: [mockPedido],
      };
      mockTransactionManager.findOne.mockReset()
        .mockResolvedValueOnce(comandaAberta)
        .mockResolvedValueOnce(null);

      await expect(
        service.fecharComanda(mockComanda.id, fecharDto, operadorAdmin),
      ).rejects.toThrow(BadRequestException);
    });

    it('deve validar valor pago para pagamento em DINHEIRO', async () => {
      const dtoDinheiro = {
        formaPagamento: FormaPagamento.DINHEIRO,
        valorPago: 30, // Menor que o total
      };

      const comandaAberta = {
        ...mockComanda,
        status: ComandaStatus.ABERTA,
        pedidos: [mockPedido], // Total = 50
      };
      mockTransactionManager.findOne.mockReset().mockResolvedValue(comandaAberta);
      mockCaixaService.getCaixaAbertoAtual.mockResolvedValue(mockCaixaAberto);

      await expect(
        service.fecharComanda(mockComanda.id, dtoDinheiro, operadorAdmin),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.fecharComanda(mockComanda.id, dtoDinheiro, operadorAdmin),
      ).rejects.toThrow(/Valor pago.*é menor que o total/);
    });

    it('deve exigir valor pago para pagamento em DINHEIRO', async () => {
      const dtoDinheiro = { formaPagamento: FormaPagamento.DINHEIRO };

      const comandaAberta = {
        ...mockComanda,
        status: ComandaStatus.ABERTA,
        pedidos: [mockPedido],
      };
      mockTransactionManager.findOne.mockReset().mockResolvedValue(comandaAberta);
      mockCaixaService.getCaixaAbertoAtual.mockResolvedValue(mockCaixaAberto);

      await expect(
        service.fecharComanda(mockComanda.id, dtoDinheiro, operadorAdmin),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.fecharComanda(mockComanda.id, dtoDinheiro, operadorAdmin),
      ).rejects.toThrow(/Valor pago é obrigatório/);
    });

    it('CRITICAL: deve manter comanda ABERTA se registrarVenda falhar', async () => {
      // Mock: Caixa aberto
      const mockCaixaAberto = {
        id: 'caixa-uuid',
        status: 'ABERTO',
      };
      // Mock: Comanda ABERTA e abertura bloqueada no contexto transacional
      const comandaAberta = {
        ...mockComanda,
        status: ComandaStatus.ABERTA,
      };
      prepareClose(comandaAberta);

      // Mock: registrarVenda FALHA
      mockCaixaService.registrarVenda.mockRejectedValue(
        new BadRequestException('Erro simulado no caixa'),
      );

      // Tenta fechar comanda
      await expect(
        service.fecharComanda(mockComanda.id, fecharDto, operadorAdmin),
      ).rejects.toThrow(/Não foi possível registrar a venda no caixa/);

      // Verifica que save NÃO foi chamado (comanda permanece ABERTA)
      expect(mockComandaRepository.save).not.toHaveBeenCalled();
      expect(mockTransactionManager.save).not.toHaveBeenCalledWith(
        Comanda,
        expect.objectContaining({ dataFechamento: expect.any(Date) }),
      );
    });
  });

  // ============================================
  // TESTES: update()
  // ============================================
  describe('update', () => {
    it('deve atualizar comanda', async () => {
      const updateDto = { status: ComandaStatus.FECHADA };
      mockComandaRepository.findOne.mockResolvedValue({ ...mockComanda });
      mockComandaRepository.save.mockImplementation((comanda) => Promise.resolve(comanda));

      const result = await service.update(mockComanda.id, updateDto);

      expect(result.status).toBe(ComandaStatus.FECHADA);
      expect(result.tenantId).toBe('tenant-uuid');
      expect(mockComandaRepository.findOne).toHaveBeenCalledWith({
        where: { id: mockComanda.id, tenantId: 'tenant-uuid' },
      });
      expect(mockPedidosGateway.emitComandaAtualizada).toHaveBeenCalled();
    });

    it('deve lançar NotFoundException se comanda não existir', async () => {
      mockComandaRepository.findOne.mockResolvedValue(null);

      await expect(service.update('id-invalido', {})).rejects.toThrow(
        NotFoundException,
      );
    });

    it('deve negar atualização quando não há tenant resolvido', async () => {
      mockTenantContext.getTenantId.mockReturnValueOnce(null);
      mockRequest.tenant = undefined;
      mockRequest.user = undefined;

      await expect(service.update(mockComanda.id, {})).rejects.toThrow(
        NotFoundException,
      );
      expect(mockComandaRepository.findOne).not.toHaveBeenCalled();
      expect(mockComandaRepository.save).not.toHaveBeenCalled();
    });
  });

  // ============================================
  // TESTES: remove()
  // ============================================
  describe('remove', () => {
    it('deve remover comanda', async () => {
      mockComandaRepository.findOne.mockResolvedValue(mockComanda);
      mockComandaRepository.remove.mockResolvedValue(mockComanda);

      await expect(service.remove(mockComanda.id)).resolves.not.toThrow();
      expect(mockComandaRepository.remove).toHaveBeenCalledWith(mockComanda);
    });

    it('deve lançar NotFoundException se comanda não existir', async () => {
      mockComandaRepository.findOne.mockResolvedValue(null);

      await expect(service.remove('id-invalido')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ============================================
  // TESTES: updateLocal()
  // ============================================
  describe('updateLocal', () => {
    it('deve vincular comanda a uma mesa', async () => {
      mockComandaRepository.rawRepository.findOne.mockResolvedValue({
        ...mockComanda,
        status: ComandaStatus.ABERTA,
      });
      mockMesaRepository.rawRepository.findOne.mockResolvedValue(mockMesa);
      mockComandaRepository.rawRepository.save.mockResolvedValue({
        ...mockComanda,
        mesa: mockMesa,
        pontoEntrega: null,
      });

      const result = await service.updateLocal(mockComanda.id, {
        mesaId: mockMesa.id,
      });

      expect(result.mesa).toBeDefined();
      expect(mockPedidosGateway.emitComandaAtualizada).toHaveBeenCalled();
    });

    it('deve vincular comanda a um ponto de entrega', async () => {
      mockComandaRepository.rawRepository.findOne.mockResolvedValue({
        ...mockComanda,
        status: ComandaStatus.ABERTA,
      });
      mockPontoEntregaRepository.rawRepository.findOne.mockResolvedValue(mockPontoEntrega);
      mockComandaRepository.rawRepository.save.mockResolvedValue({
        ...mockComanda,
        mesa: null,
        pontoEntrega: mockPontoEntrega,
      });

      const result = await service.updateLocal(mockComanda.id, {
        pontoEntregaId: mockPontoEntrega.id,
      });

      expect(result.pontoEntrega).toBeDefined();
    });

    it('deve lançar erro se comanda não estiver aberta', async () => {
      mockComandaRepository.rawRepository.findOne.mockResolvedValue({
        ...mockComanda,
        status: ComandaStatus.FECHADA,
      });

      await expect(
        service.updateLocal(mockComanda.id, { mesaId: mockMesa.id }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.updateLocal(mockComanda.id, { mesaId: mockMesa.id }),
      ).rejects.toThrow('Apenas comandas abertas podem ter o local alterado.');
    });

    it('deve lançar erro se ponto de entrega estiver desativado', async () => {
      mockComandaRepository.rawRepository.findOne.mockResolvedValue({
        ...mockComanda,
        status: ComandaStatus.ABERTA,
      });
      mockPontoEntregaRepository.rawRepository.findOne.mockResolvedValue({
        ...mockPontoEntrega,
        ativo: false,
      });

      await expect(
        service.updateLocal(mockComanda.id, {
          pontoEntregaId: mockPontoEntrega.id,
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.updateLocal(mockComanda.id, {
          pontoEntregaId: mockPontoEntrega.id,
        }),
      ).rejects.toThrow(/está desativado/);
    });
  });

  // ============================================
  // TESTES: recuperarComandaPublica()
  // ============================================
  describe('recuperarComandaPublica', () => {
    it('exige tenant no branch CPF e falha fechado sem contexto', async () => {
      mockTenantContext.hasTenant.mockReturnValue(false);

      await expect(
        service.recuperarComandaPublica('12345678901'),
      ).rejects.toMatchObject({
        response: {
          statusCode: 400,
          message:
            'Estabelecimento não identificado. Acesse a recuperação pelo link ou QR Code do estabelecimento.',
        },
      });

      expect(
        mockComandaRepository.rawRepository.manager.createQueryBuilder,
      ).not.toHaveBeenCalled();
    });

    it('filtra o branch CPF por tenant e mantém CPF/status/data de abertura', async () => {
      const mockQueryBuilder = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(mockComanda),
      };
      mockComandaRepository.rawRepository.manager.createQueryBuilder.mockReturnValue(
        mockQueryBuilder as any,
      );

      const result = await service.recuperarComandaPublica('123.456.789-01');

      expect(result.id).toBe(mockComanda.id);
      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'cliente.cpf = :cpf',
        { cpf: '12345678901' },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'comanda.status = :status',
        { status: ComandaStatus.ABERTA },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'comanda.tenantId = :tenantId',
        { tenantId: 'tenant-uuid' },
      );
      expect(mockQueryBuilder.orderBy).toHaveBeenCalledWith(
        'comanda.dataAbertura',
        'DESC',
      );
    });

    it('preserva a recuperação por UUID sem exigir tenant', async () => {
      mockTenantContext.hasTenant.mockReturnValue(false);
      mockComandaRepository.rawRepository.findOne.mockResolvedValue(mockComanda);
      const validComandaUuid = '00000000-0000-0000-0000-000000000001';

      const result = await service.recuperarComandaPublica(validComandaUuid);

      expect(result.id).toBe(mockComanda.id);
      expect(mockComandaRepository.rawRepository.findOne).toHaveBeenCalledWith({
        where: {
          id: validComandaUuid,
          status: ComandaStatus.ABERTA,
        },
        relations: ['cliente', 'mesa', 'pontoEntrega'],
      });
      expect(
        mockComandaRepository.rawRepository.manager.createQueryBuilder,
      ).not.toHaveBeenCalled();
    });
  });

  // ============================================
  // TESTES: search()
  // ============================================
  describe('search', () => {
    it('deve buscar comandas por termo', async () => {
      const mockQueryBuilder = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([mockComanda]),
      };
      mockComandaRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder as any);

      const result = await service.search('João');

      expect(result).toHaveLength(1);
      expect(mockQueryBuilder.andWhere).toHaveBeenCalled();
    });

    it('deve retornar comandas abertas sem filtro', async () => {
      const mockQueryBuilder = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([mockComanda]),
      };
      mockComandaRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder as any);

      const result = await service.search('');

      expect(result).toHaveLength(1);
    });
  });
});
