import { Test, TestingModule } from '@nestjs/testing';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { REQUEST } from '@nestjs/core';
import { getDataSourceToken } from '@nestjs/typeorm';
import { PedidoService } from './pedido.service';
import { PedidoRepository } from './pedido.repository';
import { ItemPedidoRepository } from './item-pedido.repository';
import { RetiradaItemRepository } from './retirada-item.repository';
import { ComandaRepository } from '../comanda/comanda.repository';
import { ProdutoRepository } from '../produto/produto.repository';
import { AmbienteRepository } from '../ambiente/ambiente.repository';
import { FuncionarioRepository } from '../funcionario/funcionario.repository';
import { TurnoRepository } from '../turno/turno.repository';
import { PedidosGateway } from './pedidos.gateway';
import { CacheInvalidationService } from '../../cache/cache-invalidation.service';
import { TenantContextService } from '../../common/tenant/tenant-context.service';
import { PedidoStatus } from './enums/pedido-status.enum';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { TenantRecoveryMaintenanceCoordinator } from '../tenant-recovery/tenant-recovery-maintenance-coordinator';

describe('PedidoService', () => {
  let service: PedidoService;
  let pedidoRepository: any;
  let itemPedidoRepository: any;
  let retiradaItemRepository: any;
  let comandaRepository: any;
  let produtoRepository: any;
  let ambienteRepository: any;
  let funcionarioRepository: any;
  let turnoRepository: any;
  let pedidosGateway: any;
  let cacheInvalidationService: any;

  const mockPedidoRepository = {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
    preload: jest.fn(),
    remove: jest.fn(),
    createQueryBuilder: jest.fn(),
    findByStatusComItens: jest.fn(),
    findByComandaId: jest.fn(),
    count: jest.fn(),
    rawRepository: {
      findOne: jest.fn(),
      save: jest.fn(),
      create: jest.fn(),
    },
  };

  const mockItemPedidoRepository = {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
    rawRepository: {
      findOne: jest.fn(),
      save: jest.fn(),
      create: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue({
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 1 }),
      }),
    },
  };

  const mockRetiradaItemRepository = {
    create: jest.fn(),
    save: jest.fn(),
  };

  const mockComandaRepository = {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
  };

  const mockProdutoRepository = {
    findOne: jest.fn(),
    findByIds: jest.fn(),
    rawRepository: {
      findOne: jest.fn(),
      findByIds: jest.fn(),
    },
  };

  const mockAmbienteRepository = {
    findOne: jest.fn(),
  };

  const mockFuncionarioRepository = {
    findOne: jest.fn(),
  };

  const mockTurnoRepository = {
    findOne: jest.fn(),
  };

  const mockPedidosGateway = {
    emitNovoPedido: jest.fn(),
    emitStatusAtualizado: jest.fn(),
    server: {
      to: jest.fn().mockReturnThis(),
      emit: jest.fn(),
    },
  };

  // Mock data
  const mockComanda = {
    id: '123e4567-e89b-12d3-a456-426614174000',
    status: 'ABERTA',
    cliente: { id: 'cliente-1', nome: 'Cliente Teste' },
    mesa: { id: 'mesa-1', numero: 1 },
  };

  const mockProduto = {
    id: '123e4567-e89b-12d3-a456-426614174001',
    nome: 'Cerveja',
    preco: 15.0,
    ambiente: { id: 'ambiente-1', nome: 'Bar' },
  };

  const mockPedido = {
    id: '123e4567-e89b-12d3-a456-426614174002',
    tenantId: 'tenant-uuid',
    status: PedidoStatus.FEITO,
    total: 30.0,
    data: new Date(),
    comanda: mockComanda,
    itens: [],
  };

  const mockItemPedido = {
    id: '123e4567-e89b-12d3-a456-426614174003',
    tenantId: 'tenant-uuid',
    quantidade: 2,
    precoUnitario: 15.0,
    status: PedidoStatus.FEITO,
    produto: mockProduto,
    pedido: mockPedido,
  };

  const mockFuncionario = {
    id: '123e4567-e89b-12d3-a456-426614174004',
    nome: 'Garçom Teste',
    role: 'GARCOM',
    cargo: 'GARCOM',
  };

  const mockTurno = {
    id: '123e4567-e89b-12d3-a456-426614174005',
    funcionarioId: mockFuncionario.id,
    ativo: true,
    checkOut: null,
  };

  const txUpdateBuilder = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  const txRepository = {
    save: jest.fn(async (value) => value),
    createQueryBuilder: jest.fn(() => txUpdateBuilder),
  };
  const txManager = {
    query: jest.fn().mockResolvedValue([]),
    getRepository: jest.fn(() => txRepository),
  };
  const mockDataSource = {
    transaction: jest.fn(async (work: (manager: any) => Promise<any>) => work(txManager)),
  };
  const mockAdmission = {
    acquireWriteAdmission: jest.fn(async () => ({ release: jest.fn().mockResolvedValue(undefined) })),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PedidoService,
        {
          provide: PedidoRepository,
          useValue: mockPedidoRepository,
        },
        {
          provide: ItemPedidoRepository,
          useValue: mockItemPedidoRepository,
        },
        {
          provide: RetiradaItemRepository,
          useValue: mockRetiradaItemRepository,
        },
        {
          provide: ComandaRepository,
          useValue: mockComandaRepository,
        },
        {
          provide: ProdutoRepository,
          useValue: mockProdutoRepository,
        },
        {
          provide: AmbienteRepository,
          useValue: mockAmbienteRepository,
        },
        {
          provide: FuncionarioRepository,
          useValue: mockFuncionarioRepository,
        },
        {
          provide: TurnoRepository,
          useValue: mockTurnoRepository,
        },
        {
          provide: PedidosGateway,
          useValue: mockPedidosGateway,
        },
        {
          provide: CACHE_MANAGER,
          useValue: { get: jest.fn(), set: jest.fn(), del: jest.fn() },
        },
        {
          provide: CacheInvalidationService,
          useValue: { invalidateAmbientes: jest.fn(), invalidateProdutos: jest.fn(), invalidateMesas: jest.fn(), invalidateComandas: jest.fn(), invalidatePedidos: jest.fn(), invalidatePattern: jest.fn(), invalidateMultiple: jest.fn() },
        },
        { provide: getDataSourceToken(), useValue: mockDataSource },
        { provide: TenantRecoveryMaintenanceCoordinator, useValue: mockAdmission },
        {
          provide: TenantContextService,
          useValue: { getTenantId: jest.fn().mockReturnValue('tenant-uuid'), hasTenant: jest.fn().mockReturnValue(true) },
        },
        {
          provide: REQUEST,
          useValue: { tenantId: 'tenant-uuid' },
        },
      ],
    }).compile();

    service = await module.resolve<PedidoService>(PedidoService);
    pedidoRepository = module.get(PedidoRepository);
    itemPedidoRepository = module.get(ItemPedidoRepository);
    retiradaItemRepository = module.get(RetiradaItemRepository);
    comandaRepository = module.get(ComandaRepository);
    produtoRepository = module.get(ProdutoRepository);
    ambienteRepository = module.get(AmbienteRepository);
    funcionarioRepository = module.get(FuncionarioRepository);
    turnoRepository = module.get(TurnoRepository);
    pedidosGateway = module.get(PedidosGateway);
    cacheInvalidationService = module.get(CacheInvalidationService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('deve estar definido', () => {
    expect(service).toBeDefined();
  });

  // ============================================
  // TESTES: create()
  // ============================================
  describe('create', () => {
    const createPedidoDto = {
      comandaId: mockComanda.id,
      itens: [
        { produtoId: mockProduto.id, quantidade: 2, observacao: 'Bem gelada' },
      ],
    };

    it('deve criar um pedido com sucesso', async () => {
      mockComandaRepository.findOne.mockResolvedValue(mockComanda);
      mockProdutoRepository.findByIds.mockResolvedValue([mockProduto]);
      mockItemPedidoRepository.create.mockReturnValue(mockItemPedido);
      mockPedidoRepository.create.mockReturnValue(mockPedido);
      mockPedidoRepository.save.mockResolvedValue(mockPedido);
      mockPedidoRepository.findOne.mockResolvedValue({
        ...mockPedido,
        itens: [mockItemPedido],
      });

      const result = await service.create(createPedidoDto);

      expect(result).toBeDefined();
      expect(mockComandaRepository.findOne).toHaveBeenCalledWith({
        where: { id: createPedidoDto.comandaId },
      });
      expect(mockProdutoRepository.findByIds).toHaveBeenCalled();
      expect(mockPedidoRepository.save).toHaveBeenCalled();
      expect(mockPedidosGateway.emitNovoPedido).toHaveBeenCalled();
    });

    it('deve lançar NotFoundException se comanda não existir', async () => {
      mockComandaRepository.findOne.mockResolvedValue(null);

      await expect(service.create(createPedidoDto)).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.create(createPedidoDto)).rejects.toThrow(
        `Comanda com ID "${createPedidoDto.comandaId}" não encontrada.`,
      );
    });

    it('deve lançar BadRequestException se pedido não tiver itens', async () => {
      mockComandaRepository.findOne.mockResolvedValue(mockComanda);

      const dtoSemItens = { comandaId: mockComanda.id, itens: [] };

      await expect(service.create(dtoSemItens)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.create(dtoSemItens)).rejects.toThrow(
        'Um pedido não pode ser criado sem itens.',
      );
    });

    it('deve lançar NotFoundException se produto não existir', async () => {
      mockComandaRepository.findOne.mockResolvedValue(mockComanda);
      mockProdutoRepository.findByIds.mockResolvedValue([]);

      await expect(service.create(createPedidoDto)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('deve calcular total corretamente usando Decimal.js', async () => {
      const produtoComPrecoDecimal = { ...mockProduto, preco: 15.99 };
      const itemComQuantidade = { ...mockItemPedido, quantidade: 3, precoUnitario: 15.99 };

      mockComandaRepository.findOne.mockResolvedValue(mockComanda);
      mockProdutoRepository.findByIds.mockResolvedValue([produtoComPrecoDecimal]);
      mockItemPedidoRepository.create.mockReturnValue(itemComQuantidade);
      mockPedidoRepository.create.mockImplementation((data) => ({
        ...mockPedido,
        ...data,
      }));
      mockPedidoRepository.save.mockImplementation((pedido) =>
        Promise.resolve(pedido),
      );
      mockPedidoRepository.findOne.mockResolvedValue({
        ...mockPedido,
        total: 47.97, // 3 * 15.99
        itens: [itemComQuantidade],
      });

      const result = await service.create(createPedidoDto);

      expect(result.total).toBe(47.97);
    });

    it('deve salvar pedido com tenantId herdado da comanda', async () => {
      const comandaComTenant = { ...mockComanda, tenantId: 'tenant-uuid' };
      const pedidoComTenant = { ...mockPedido, tenantId: 'tenant-uuid' };

      mockComandaRepository.findOne.mockResolvedValue(comandaComTenant);
      mockProdutoRepository.findByIds.mockResolvedValue([mockProduto]);
      mockItemPedidoRepository.create.mockReturnValue(mockItemPedido);
      mockPedidoRepository.create.mockImplementation((data) => ({ ...mockPedido, ...data }));
      mockPedidoRepository.save.mockResolvedValue(pedidoComTenant);
      mockPedidoRepository.findOne.mockResolvedValue(pedidoComTenant);

      const result = await service.create(createPedidoDto);

      expect(result.tenantId).toBe('tenant-uuid');
    });
  });

  // ============================================
  // TESTES: createPedidoGarcom()
  // ============================================
  describe('createPedidoGarcom', () => {
    const garcomDto = {
      clienteId: mockComanda.cliente.id,
      mesaId: mockComanda.mesa.id,
      itens: [{ produtoId: mockProduto.id, quantidade: 1, observacao: '' }],
    };
    const executorId = mockFuncionario.id;

    it('deve criar pedido pelo garçom com tenantId via BaseTenantRepository', async () => {
      const comandaComTenant = { ...mockComanda, tenantId: 'tenant-uuid' };
      const pedidoComTenant = { ...mockPedido, tenantId: 'tenant-uuid' };

      mockComandaRepository.findOne.mockResolvedValueOnce(null);
      mockComandaRepository.create.mockReturnValue(comandaComTenant);
      mockComandaRepository.save.mockResolvedValue(comandaComTenant);
      mockProdutoRepository.findOne.mockResolvedValue(mockProduto);
      mockItemPedidoRepository.create.mockReturnValue(mockItemPedido);
      mockPedidoRepository.create.mockReturnValue(pedidoComTenant);
      mockPedidoRepository.save.mockResolvedValue(pedidoComTenant);
      mockPedidoRepository.findOne.mockResolvedValue(pedidoComTenant);

      const result = await service.createPedidoGarcom(garcomDto, executorId);

      expect(result).toBeDefined();
      expect(result.tenantId).toBe('tenant-uuid');
      expect(mockPedidoRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          criadoPorId: executorId,
          criadoPorTipo: 'GARCOM',
        }),
      );
      expect(mockComandaRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ cliente: expect.anything() }),
      );
    });

    it('deve reusar comanda aberta existente ao criar pedido pelo garçom', async () => {
      const comandaExistente = { ...mockComanda, tenantId: 'tenant-uuid' };
      const pedidoComTenant = { ...mockPedido, tenantId: 'tenant-uuid' };

      mockComandaRepository.findOne.mockResolvedValueOnce(comandaExistente);
      mockProdutoRepository.findOne.mockResolvedValue(mockProduto);
      mockItemPedidoRepository.create.mockReturnValue(mockItemPedido);
      mockPedidoRepository.create.mockReturnValue(pedidoComTenant);
      mockPedidoRepository.save.mockResolvedValue(pedidoComTenant);
      mockPedidoRepository.findOne.mockResolvedValue(pedidoComTenant);

      await service.createPedidoGarcom(garcomDto, executorId);

      expect(mockComandaRepository.create).not.toHaveBeenCalled();
    });

    it('deve lançar BadRequestException se não houver itens no pedido do garçom', async () => {
      mockComandaRepository.findOne.mockResolvedValueOnce(mockComanda);

      await expect(
        service.createPedidoGarcom({ ...garcomDto, itens: [] }, executorId),
      ).rejects.toThrow(BadRequestException);
    });

    it('deve lançar NotFoundException se produto não existir no pedido do garçom', async () => {
      mockComandaRepository.findOne.mockResolvedValueOnce(null);
      mockComandaRepository.create.mockReturnValue(mockComanda);
      mockComandaRepository.save.mockResolvedValue(mockComanda);
      mockProdutoRepository.findOne.mockResolvedValue(null);

      await expect(service.createPedidoGarcom(garcomDto, executorId)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ============================================
  // TESTES: findOne()
  // ============================================
  describe('findOne', () => {
    it('deve retornar um pedido por ID', async () => {
      mockPedidoRepository.findOne.mockResolvedValue(mockPedido);

      const result = await service.findOne(mockPedido.id);

      expect(result).toBeDefined();
      expect(result.id).toBe(mockPedido.id);
      expect(mockPedidoRepository.findOne).toHaveBeenCalledWith({
        where: { id: mockPedido.id, tenantId: 'tenant-uuid' },
        relations: expect.any(Array),
      });
      expect(mockPedidoRepository.rawRepository.findOne).not.toHaveBeenCalled();
    });

    it('deve lançar NotFoundException se pedido não existir', async () => {
      mockPedidoRepository.findOne.mockResolvedValue(null);

      await expect(service.findOne('invalid-id')).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.findOne('invalid-id')).rejects.toThrow(
        'Pedido com ID "invalid-id" não encontrado.',
      );
      expect(mockPedidoRepository.rawRepository.findOne).not.toHaveBeenCalled();
    });

    it('deve negar leitura quando não há tenant resolvido', async () => {
      (service as any).tenantContext.getTenantId.mockReturnValueOnce(null);

      await expect(service.findOne(mockPedido.id)).rejects.toThrow(
        NotFoundException,
      );
      expect(mockPedidoRepository.findOne).not.toHaveBeenCalled();
      expect(mockPedidoRepository.rawRepository.findOne).not.toHaveBeenCalled();
    });
  });

  // ============================================
  // TESTES: updateItemStatus()
  // ============================================
  describe('updateItemStatus', () => {
    it('deve atualizar status de item para EM_PREPARO', async () => {
      const itemParaAtualizar = { ...mockItemPedido, iniciadoEm: null };
      mockItemPedidoRepository.findOne.mockResolvedValue(itemParaAtualizar);
      mockItemPedidoRepository.save.mockImplementation((item) =>
        Promise.resolve(item),
      );
      mockPedidoRepository.findOne.mockResolvedValue(mockPedido);

      const result = await service.updateItemStatus(mockItemPedido.id, {
        status: PedidoStatus.EM_PREPARO,
      });

      expect(result.status).toBe(PedidoStatus.EM_PREPARO);
      expect(result.iniciadoEm).toBeDefined();
      expect(mockPedidosGateway.emitStatusAtualizado).toHaveBeenCalled();
    });

    it('deve atualizar status de item para PRONTO e registrar prontoEm', async () => {
      const itemEmPreparo = {
        ...mockItemPedido,
        status: PedidoStatus.EM_PREPARO,
        iniciadoEm: new Date(Date.now() - 600000), // 10 min atrás
        prontoEm: null,
      };
      mockItemPedidoRepository.findOne.mockResolvedValue(itemEmPreparo);
      mockItemPedidoRepository.save.mockImplementation((item) =>
        Promise.resolve(item),
      );
      mockPedidoRepository.findOne.mockResolvedValue(mockPedido);

      const result = await service.updateItemStatus(mockItemPedido.id, {
        status: PedidoStatus.PRONTO,
      });

      expect(result.status).toBe(PedidoStatus.PRONTO);
      expect(result.prontoEm).toBeDefined();
    });

    it('deve rejeitar transição inválida de PRONTO para ENTREGUE', async () => {
      const itemPronto = {
        ...mockItemPedido,
        status: PedidoStatus.PRONTO,
        iniciadoEm: new Date(Date.now() - 900000),
        prontoEm: new Date(Date.now() - 300000),
        entregueEm: null,
      };
      mockItemPedidoRepository.findOne.mockResolvedValue(itemPronto);
      mockItemPedidoRepository.save.mockImplementation((item) =>
        Promise.resolve(item),
      );
      mockPedidoRepository.findOne.mockResolvedValue(mockPedido);

      await expect(
        service.updateItemStatus(mockItemPedido.id, {
          status: PedidoStatus.ENTREGUE,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('deve registrar motivo de cancelamento', async () => {
      mockItemPedidoRepository.findOne.mockResolvedValue(mockItemPedido);
      mockItemPedidoRepository.save.mockImplementation((item) =>
        Promise.resolve(item),
      );
      mockPedidoRepository.findOne.mockResolvedValue(mockPedido);

      const result = await service.updateItemStatus(mockItemPedido.id, {
        status: PedidoStatus.CANCELADO,
        motivoCancelamento: 'Cliente desistiu',
      });

      expect(result.status).toBe(PedidoStatus.CANCELADO);
      expect(result.motivoCancelamento).toBe('Cliente desistiu');
    });

    it('deve lançar NotFoundException se item não existir', async () => {
      mockItemPedidoRepository.findOne.mockResolvedValue(null);

      await expect(
        service.updateItemStatus('invalid-id', { status: PedidoStatus.PRONTO }),
      ).rejects.toThrow(NotFoundException);
    });

    it('deve falhar fechado se o item estiver ligado a pedido de outro tenant', async () => {
      const itemAComPedidoB = {
        ...mockItemPedido,
        tenantId: 'tenant-uuid',
        pedido: { ...mockPedido, tenantId: 'tenant-b' },
      };
      mockItemPedidoRepository.findOne.mockResolvedValue(itemAComPedidoB);

      await expect(
        service.updateItemStatus(mockItemPedido.id, {
          status: PedidoStatus.EM_PREPARO,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(mockItemPedidoRepository.save).not.toHaveBeenCalled();
      expect(mockPedidoRepository.findOne).not.toHaveBeenCalled();
      expect(cacheInvalidationService.invalidatePedidos).not.toHaveBeenCalled();
      expect(mockPedidosGateway.emitStatusAtualizado).not.toHaveBeenCalled();
    });

    it('deve rejeitar o pedido pai se a leitura tenant-aware não o confirmar', async () => {
      const itemA = {
        ...mockItemPedido,
        tenantId: 'tenant-uuid',
        pedido: { ...mockPedido, tenantId: 'tenant-uuid' },
      };
      mockItemPedidoRepository.findOne.mockResolvedValue(itemA);
      mockPedidoRepository.findOne.mockResolvedValue({
        ...mockPedido,
        tenantId: 'tenant-b',
      });

      await expect(
        service.updateItemStatus(mockItemPedido.id, {
          status: PedidoStatus.EM_PREPARO,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(mockItemPedidoRepository.save).not.toHaveBeenCalled();
      expect(cacheInvalidationService.invalidatePedidos).not.toHaveBeenCalled();
      expect(mockPedidosGateway.emitStatusAtualizado).not.toHaveBeenCalled();
    });
  });

  // ============================================
  // TESTES: retirarItem()
  // ============================================
  describe('retirarItem', () => {
    const retirarItemDto = {};
    const executorId = mockFuncionario.id;

    it('deve marcar item como RETIRADO com sucesso', async () => {
      const itemPronto = {
        ...mockItemPedido,
        status: PedidoStatus.PRONTO,
        prontoEm: new Date(Date.now() - 120000), // 2 min atrás
        produto: mockProduto,
        pedido: { ...mockPedido, comanda: mockComanda },
      };

      mockItemPedidoRepository.findOne.mockResolvedValue(itemPronto);
      mockFuncionarioRepository.findOne.mockResolvedValue(mockFuncionario);
      mockTurnoRepository.findOne.mockResolvedValue(mockTurno);

      const result = await service.retirarItem(mockItemPedido.id, executorId, retirarItemDto);

      expect(result.status).toBe(PedidoStatus.RETIRADO);
      expect(result.retiradoEm).toBeDefined();
      expect(result.retiradoPorGarcomId).toBe(mockFuncionario.id);
      expect(result.tempoReacaoMinutos).toBeDefined();
      expect(cacheInvalidationService.invalidatePattern).toHaveBeenCalledWith('pedidos:tenant-uuid:*');
      expect(mockAdmission.acquireWriteAdmission).toHaveBeenCalledWith('tenant-uuid');
      expect(txManager.query).toHaveBeenCalledWith("SELECT set_config('app.current_tenant_id', $1, true)", ['tenant-uuid']);
      expect(txRepository.save).toHaveBeenCalledWith(expect.objectContaining({
        tenantId: 'tenant-uuid', itemPedidoId: mockItemPedido.id, garcomId: executorId,
      }));
    });

    it('deve lançar BadRequestException se item não estiver PRONTO', async () => {
      const itemEmPreparo = {
        ...mockItemPedido,
        status: PedidoStatus.EM_PREPARO,
      };
      mockItemPedidoRepository.findOne.mockResolvedValue(itemEmPreparo);

      await expect(
        service.retirarItem(mockItemPedido.id, executorId, retirarItemDto),
      ).rejects.toThrow(BadRequestException);
    });

    it('deve lançar NotFoundException se garçom não existir', async () => {
      const itemPronto = { ...mockItemPedido, status: PedidoStatus.PRONTO };
      mockItemPedidoRepository.findOne.mockResolvedValue(itemPronto);
      mockFuncionarioRepository.findOne.mockResolvedValue(null);

      await expect(
        service.retirarItem(mockItemPedido.id, executorId, retirarItemDto),
      ).rejects.toThrow(NotFoundException);
    });

    it('deve lançar BadRequestException se garçom não tiver turno ativo', async () => {
      const itemPronto = { ...mockItemPedido, status: PedidoStatus.PRONTO };
      mockItemPedidoRepository.findOne.mockResolvedValue(itemPronto);
      mockFuncionarioRepository.findOne.mockResolvedValue(mockFuncionario);
      mockTurnoRepository.findOne.mockResolvedValue(null);

      await expect(
        service.retirarItem(mockItemPedido.id, executorId, retirarItemDto),
      ).rejects.toThrow(BadRequestException);
    });

    it('deve retornar item sem alterações quando já retirado pelo mesmo garçom', async () => {
      const itemRetirado = {
        ...mockItemPedido,
        status: PedidoStatus.RETIRADO,
        retiradoPorGarcomId: executorId,
        retiradoEm: new Date(Date.now() - 60000),
      };
      mockItemPedidoRepository.findOne.mockResolvedValue(itemRetirado);

      const result = await service.retirarItem(
        mockItemPedido.id,
        executorId,
        retirarItemDto,
      );

      expect(result.status).toBe(PedidoStatus.RETIRADO);
      expect(result.retiradoPorGarcomId).toBe(executorId);
      expect(
        mockItemPedidoRepository.rawRepository.createQueryBuilder,
      ).not.toHaveBeenCalled();
    });

    it('deve lançar BadRequestException quando item já foi retirado por outro garçom', async () => {
      const itemRetirado = {
        ...mockItemPedido,
        status: PedidoStatus.RETIRADO,
        retiradoPorGarcomId: 'outro-garcom-id',
        retiradoEm: new Date(Date.now() - 60000),
      };
      mockItemPedidoRepository.findOne.mockResolvedValue(itemRetirado);

      await expect(
        service.retirarItem(mockItemPedido.id, executorId, retirarItemDto),
      ).rejects.toThrow(BadRequestException);
    });

    it('deve tratar race condition quando item é retirado pelo mesmo garçom durante a requisição', async () => {
      const itemPronto = {
        ...mockItemPedido,
        status: PedidoStatus.PRONTO,
        prontoEm: new Date(Date.now() - 120000),
        produto: mockProduto,
        pedido: { ...mockPedido, comanda: mockComanda },
      };
      const itemRetirado = {
        ...itemPronto,
        status: PedidoStatus.RETIRADO,
        retiradoPorGarcomId: executorId,
        retiradoEm: new Date(),
        tempoReacaoMinutos: 2,
      };

      mockItemPedidoRepository.findOne.mockResolvedValue(itemPronto);
      mockFuncionarioRepository.findOne.mockResolvedValue(mockFuncionario);
      mockTurnoRepository.findOne.mockResolvedValue(mockTurno);
      mockItemPedidoRepository.rawRepository.findOne.mockResolvedValueOnce(itemRetirado);
      txUpdateBuilder.execute.mockResolvedValueOnce({ affected: 0 });

      const result = await service.retirarItem(
        mockItemPedido.id,
        executorId,
        retirarItemDto,
      );

      expect(result.status).toBe(PedidoStatus.RETIRADO);
      expect(result.retiradoPorGarcomId).toBe(executorId);
    });
  });

  // ============================================
  // TESTES: marcarComoEntregue()
  // ============================================
  describe('marcarComoEntregue', () => {
    const marcarEntregueDto = {};
    const executorId = mockFuncionario.id;

    it('deve marcar item como ENTREGUE com sucesso', async () => {
      const itemRetirado = {
        ...mockItemPedido,
        status: PedidoStatus.RETIRADO,
        prontoEm: new Date(Date.now() - 300000), // 5 min atrás
        retiradoEm: new Date(Date.now() - 60000), // 1 min atrás
        pedido: { ...mockPedido, comanda: mockComanda },
      };

      mockItemPedidoRepository.findOne.mockResolvedValue(itemRetirado);
      mockFuncionarioRepository.findOne.mockResolvedValue(mockFuncionario);
      mockTurnoRepository.findOne.mockResolvedValue(mockTurno);
      mockItemPedidoRepository.save.mockImplementation((item) =>
        Promise.resolve(item),
      );

      const result = await service.marcarComoEntregue(
        mockItemPedido.id,
        executorId,
        marcarEntregueDto,
      );

      expect(result.status).toBe(PedidoStatus.ENTREGUE);
      expect(result.entregueEm).toBeDefined();
      expect(result.garcomEntregaId).toBe(mockFuncionario.id);
      expect(result.tempoEntregaMinutos).toBeDefined();
      expect(result.tempoEntregaFinalMinutos).toBeDefined();
      expect(cacheInvalidationService.invalidatePattern).toHaveBeenCalledWith('pedidos:tenant-uuid:*');
    });

    it('deve lançar BadRequestException se item não estiver RETIRADO', async () => {
      const itemPronto = { ...mockItemPedido, status: PedidoStatus.PRONTO };
      mockItemPedidoRepository.findOne.mockResolvedValue(itemPronto);

      await expect(
        service.marcarComoEntregue(mockItemPedido.id, executorId, marcarEntregueDto),
      ).rejects.toThrow(BadRequestException);
    });

    it('deve lançar BadRequestException se garçom não tiver turno ativo', async () => {
      const itemRetirado = { ...mockItemPedido, status: PedidoStatus.RETIRADO };
      mockItemPedidoRepository.findOne.mockResolvedValue(itemRetirado);
      mockFuncionarioRepository.findOne.mockResolvedValue(mockFuncionario);
      mockTurnoRepository.findOne.mockResolvedValue(null);

      await expect(
        service.marcarComoEntregue(mockItemPedido.id, executorId, marcarEntregueDto),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // ============================================
  // TESTES: deixarNoAmbiente()
  // ============================================
  describe('deixarNoAmbiente', () => {
    const deixarNoAmbienteDto = { motivo: 'Cliente não encontrado' };
    const executorId = mockFuncionario.id;

    it('deve marcar item como DEIXADO_NO_AMBIENTE', async () => {
      const itemRetirado = {
        ...mockItemPedido,
        status: PedidoStatus.RETIRADO,
        retiradoPorGarcomId: mockFuncionario.id,
        retiradoEm: new Date(),
        ambienteRetirada: { id: 'ambiente-1', nome: 'Bar' },
        ambienteRetiradaId: 'ambiente-1',
        pedido: {
          ...mockPedido,
          comanda: {
            ...mockComanda,
            pontoEntrega: {
              ambientePreparoId: 'ambiente-1',
            },
          },
        },
      };

      const mockAmbiente = { id: 'ambiente-1', nome: 'Bar' };

      mockItemPedidoRepository.findOne.mockResolvedValue(itemRetirado);
      mockAmbienteRepository.findOne.mockResolvedValue(mockAmbiente);
      mockFuncionarioRepository.findOne.mockResolvedValue(mockFuncionario);
      mockTurnoRepository.findOne.mockResolvedValue(mockTurno);
      mockItemPedidoRepository.save.mockImplementation((item) =>
        Promise.resolve(item),
      );

      const result = await service.deixarNoAmbiente(
        mockItemPedido.id,
        executorId,
        deixarNoAmbienteDto,
      );

      expect(result.status).toBe(PedidoStatus.DEIXADO_NO_AMBIENTE);
      expect(result.ambienteRetiradaId).toBe(mockAmbiente.id);
      expect(cacheInvalidationService.invalidatePattern).toHaveBeenCalledWith('pedidos:tenant-uuid:*');
      expect(mockAdmission.acquireWriteAdmission).toHaveBeenCalledWith('tenant-uuid');
      expect(txManager.query).toHaveBeenCalledWith("SELECT set_config('app.current_tenant_id', $1, true)", ['tenant-uuid']);
      expect(txRepository.save).toHaveBeenCalledTimes(2);
      expect(txRepository.save).toHaveBeenNthCalledWith(2, expect.objectContaining({
        tenantId: 'tenant-uuid', itemPedidoId: mockItemPedido.id, garcomId: executorId,
      }));
    });

    it('emite allowlist sanitizada para a room pública e preserva payload interno nas rooms autenticadas', async () => {
      const itemRetirado = {
        ...mockItemPedido,
        status: PedidoStatus.RETIRADO,
        retiradoPorGarcomId: mockFuncionario.id,
        retiradoEm: new Date(),
        ambienteRetirada: { id: 'ambiente-1', nome: 'Bar' },
        pedido: {
          ...mockPedido,
          comanda: {
            ...mockComanda,
            pontoEntrega: { id: 'ponto-1', nome: 'Balcão' },
          },
        },
      };

      mockItemPedidoRepository.findOne.mockResolvedValue(itemRetirado);
      mockFuncionarioRepository.findOne.mockResolvedValue(mockFuncionario);
      mockTurnoRepository.findOne.mockResolvedValue(mockTurno);
      mockItemPedidoRepository.save.mockImplementation((item) => Promise.resolve(item));

      await service.deixarNoAmbiente(mockItemPedido.id, executorId, deixarNoAmbienteDto);

      expect(mockPedidosGateway.server.to).toHaveBeenNthCalledWith(
        3,
        `public_comanda_tenant-uuid_${mockComanda.id}`,
      );
      const publicPayload = mockPedidosGateway.server.emit.mock.calls[2][1];
      expect(publicPayload).toEqual({
        itemId: mockItemPedido.id,
        pedidoId: mockPedido.id,
        comandaId: mockComanda.id,
        status: PedidoStatus.DEIXADO_NO_AMBIENTE,
        ambienteRetirada: { id: 'ambiente-1', nome: 'Bar' },
        produto: { id: mockProduto.id, nome: mockProduto.nome },
      });
      expect(publicPayload).not.toHaveProperty('tenantId');
      expect(publicPayload).not.toHaveProperty('comanda.cliente');
      expect(publicPayload).not.toHaveProperty('garcom');
      expect(publicPayload).not.toHaveProperty('motivo');

      expect(mockPedidosGateway.server.to).toHaveBeenNthCalledWith(4, `comanda_tenant-uuid_${mockComanda.id}`);
      expect(mockPedidosGateway.server.emit.mock.calls[0][1]).toHaveProperty('garcom');
    });

    it('deve lançar BadRequestException se item não estiver RETIRADO', async () => {
      const itemPronto = {
        ...mockItemPedido,
        status: PedidoStatus.PRONTO,
      };
      mockItemPedidoRepository.findOne.mockResolvedValue(itemPronto);

      await expect(
        service.deixarNoAmbiente(mockItemPedido.id, executorId, deixarNoAmbienteDto),
      ).rejects.toThrow(BadRequestException);
    });

    it('deve lançar NotFoundException se item não existir', async () => {
      mockItemPedidoRepository.findOne.mockResolvedValue(null);

      await expect(
        service.deixarNoAmbiente('invalid-id', executorId, deixarNoAmbienteDto),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ============================================
  // TESTES: listarItensDeixadosNoAmbiente()
  // ============================================
  describe('listarItensDeixadosNoAmbiente', () => {
    it('deve retornar itens deixados no ambiente formatados', async () => {
      const itemDeixado = {
        ...mockItemPedido,
        status: PedidoStatus.DEIXADO_NO_AMBIENTE,
        deixadoNoAmbienteEm: new Date(Date.now() - 300000),
        deixadoPorGarcom: mockFuncionario,
        produto: mockProduto,
        pedido: {
          ...mockPedido,
          comanda: {
            ...mockComanda,
            cliente: { id: 'cliente-1', nome: 'Cliente Teste' },
            mesa: { id: 'mesa-1', numero: 5, ambiente: { nome: 'Área externa' } },
          },
        },
      };

      mockItemPedidoRepository.find.mockResolvedValue([itemDeixado]);

      const result = await service.listarItensDeixadosNoAmbiente();

      expect(result).toHaveLength(1);
      expect(result[0].itemId).toBe(mockItemPedido.id);
      expect(result[0].status).toBe(PedidoStatus.DEIXADO_NO_AMBIENTE);
      expect(result[0].comanda.cliente.nome).toBe('Cliente Teste');
      expect(result[0].comanda.mesa.numero).toBe(5);
      expect(result[0].deixadoPorGarcom.nome).toBe(mockFuncionario.nome);
      expect(result[0].produto.nome).toBe(mockProduto.nome);
      expect(mockItemPedidoRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: PedidoStatus.DEIXADO_NO_AMBIENTE },
        }),
      );
    });

    it('deve retornar lista vazia quando não houver itens deixados no ambiente', async () => {
      mockItemPedidoRepository.find.mockResolvedValue([]);

      const result = await service.listarItensDeixadosNoAmbiente();

      expect(result).toHaveLength(0);
    });
  });

  // ============================================
  // TESTES: marcarComoRetiradoPeloCliente()
  // ============================================
  describe('marcarComoRetiradoPeloCliente', () => {
    const marcarEntregueDto = {};
    const executorId = mockFuncionario.id;

    it('deve marcar item DEIXADO_NO_AMBIENTE como ENTREGUE pelo cliente', async () => {
      const itemDeixado = {
        ...mockItemPedido,
        status: PedidoStatus.DEIXADO_NO_AMBIENTE,
        prontoEm: new Date(Date.now() - 300000),
        deixadoNoAmbienteEm: new Date(Date.now() - 60000),
        deixadoPorGarcomId: mockFuncionario.id,
        pedido: { ...mockPedido, comanda: mockComanda },
      };

      mockItemPedidoRepository.findOne.mockResolvedValue(itemDeixado);
      mockFuncionarioRepository.findOne.mockResolvedValue(mockFuncionario);
      mockTurnoRepository.findOne.mockResolvedValue(mockTurno);
      mockItemPedidoRepository.save.mockImplementation((item) =>
        Promise.resolve(item),
      );

      const result = await service.marcarComoRetiradoPeloCliente(
        mockItemPedido.id,
        executorId,
        marcarEntregueDto,
      );

      expect(result.status).toBe(PedidoStatus.ENTREGUE);
      expect(result.entregueEm).toBeDefined();
      expect(result.garcomEntregaId).toBe(mockFuncionario.id);
      expect(result.tempoEntregaMinutos).toBeDefined();
      expect(result.tempoEntregaFinalMinutos).toBeDefined();
      expect(cacheInvalidationService.invalidatePattern).toHaveBeenCalledWith('pedidos:tenant-uuid:*');
    });

    it('deve lançar BadRequestException se item não estiver DEIXADO_NO_AMBIENTE ou PRONTO', async () => {
      const itemEmPreparo = { ...mockItemPedido, status: PedidoStatus.EM_PREPARO };
      mockItemPedidoRepository.findOne.mockResolvedValue(itemEmPreparo);

      await expect(
        service.marcarComoRetiradoPeloCliente(
          mockItemPedido.id,
          executorId,
          marcarEntregueDto,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('deve lançar NotFoundException se item não existir', async () => {
      mockItemPedidoRepository.findOne.mockResolvedValue(null);

      await expect(
        service.marcarComoRetiradoPeloCliente(
          'invalid-id',
          executorId,
          marcarEntregueDto,
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('Fluxo C: deve marcar item PRONTO como ENTREGUE via cliente-retirou', async () => {
      const itemPronto = {
        ...mockItemPedido,
        status: PedidoStatus.PRONTO,
        prontoEm: new Date(Date.now() - 300000),
        pedido: { ...mockPedido, comanda: mockComanda },
      };

      mockItemPedidoRepository.findOne.mockResolvedValue(itemPronto);
      mockFuncionarioRepository.findOne.mockResolvedValue(mockFuncionario);
      mockTurnoRepository.findOne.mockResolvedValue(mockTurno);
      mockItemPedidoRepository.save.mockImplementation((item) => Promise.resolve(item));

      const result = await service.marcarComoRetiradoPeloCliente(
        mockItemPedido.id,
        executorId,
        marcarEntregueDto,
      );

      expect(result.status).toBe(PedidoStatus.ENTREGUE);
      expect(result.entregueEm).toBeDefined();
      expect(result.garcomEntregaId).toBe(mockFuncionario.id);
      expect(cacheInvalidationService.invalidatePattern).toHaveBeenCalledWith('pedidos:tenant-uuid:*');
    });

    it('Fluxo B/C: funcionario de preparo (BARTENDER) NAO contamina garcomEntregaId', async () => {
      const mockBartender = {
        id: 'bartender-uuid-001',
        nome: 'Bartender Teste',
        cargo: 'BARTENDER',
      };
      const itemDeixado = {
        ...mockItemPedido,
        status: PedidoStatus.DEIXADO_NO_AMBIENTE,
        prontoEm: new Date(Date.now() - 300000),
        deixadoNoAmbienteEm: new Date(Date.now() - 60000),
        deixadoPorGarcomId: mockFuncionario.id,
        pedido: { ...mockPedido, comanda: mockComanda },
      };

      mockItemPedidoRepository.findOne.mockResolvedValue(itemDeixado);
      mockFuncionarioRepository.findOne.mockResolvedValue(mockBartender);
      mockTurnoRepository.findOne.mockResolvedValue({ ...mockTurno, funcionarioId: mockBartender.id });
      mockItemPedidoRepository.save.mockImplementation((item) => Promise.resolve(item));

      const result = await service.marcarComoRetiradoPeloCliente(
        mockItemPedido.id,
        mockBartender.id,
        marcarEntregueDto,
      );

      expect(result.status).toBe(PedidoStatus.ENTREGUE);
      expect(result.garcomEntregaId).toBeUndefined();
      expect(cacheInvalidationService.invalidatePattern).toHaveBeenCalledWith('pedidos:tenant-uuid:*');
    });
  });

  // ============================================
  // TESTES: update()
  // ============================================
  describe('update', () => {
    it('deve atualizar um pedido', async () => {
      const updateDto = { comandaId: mockComanda.id, itens: [] };
      mockPedidoRepository.findOne.mockResolvedValue(mockPedido);
      mockPedidoRepository.preload.mockResolvedValue({
        ...mockPedido,
        ...updateDto,
      });
      mockPedidoRepository.save.mockImplementation((pedido) =>
        Promise.resolve(pedido),
      );

      const result = await service.update(mockPedido.id, updateDto);

      expect(result).toBeDefined();
      expect(mockPedidoRepository.findOne).toHaveBeenCalledWith({
        where: { id: mockPedido.id },
      });
      expect(mockPedidoRepository.preload).toHaveBeenCalledWith({
        id: mockPedido.id,
        ...updateDto,
      });
    });

    it('deve lançar NotFoundException se pedido não existir', async () => {
      mockPedidoRepository.findOne.mockResolvedValue(null);

      await expect(
        service.update('invalid-id', { comandaId: mockComanda.id, itens: [] }),
      ).rejects.toThrow(NotFoundException);

      expect(mockPedidoRepository.preload).not.toHaveBeenCalled();
      expect(mockPedidoRepository.save).not.toHaveBeenCalled();
    });
  });

  // ============================================
  // TESTES: remove()
  // ============================================
  describe('remove', () => {
    it('deve remover um pedido', async () => {
      mockPedidoRepository.findOne.mockResolvedValue(mockPedido);
      mockPedidoRepository.remove.mockResolvedValue(mockPedido);

      await expect(service.remove(mockPedido.id)).resolves.not.toThrow();
      expect(mockPedidoRepository.remove).toHaveBeenCalledWith(mockPedido);
    });

    it('deve lançar NotFoundException se pedido não existir', async () => {
      mockPedidoRepository.findOne.mockResolvedValue(null);

      await expect(service.remove('invalid-id')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ============================================
  // TESTES H6: tenantId obrigatório em itens e retiradas
  // ============================================
  describe('tenantId obrigatório (H6)', () => {
    it('create() chama itemPedidoRepository.create com dados do item', async () => {
      const dto = {
        comandaId: mockComanda.id,
        itens: [{ produtoId: mockProduto.id, quantidade: 2, observacao: null }],
      };

      const pedidoComTenant = { ...mockPedido, tenantId: 'tenant-uuid', itens: [{ ...mockItemPedido, tenantId: 'tenant-uuid' }], comanda: mockComanda };
      mockComandaRepository.findOne.mockResolvedValue(mockComanda);
      mockProdutoRepository.findByIds.mockResolvedValue([mockProduto]);
      mockPedidoRepository.create.mockReturnValue(pedidoComTenant);
      mockPedidoRepository.save.mockResolvedValue(pedidoComTenant);
      mockPedidoRepository.findOne.mockResolvedValue(pedidoComTenant);
      mockItemPedidoRepository.create.mockReturnValue({ ...mockItemPedido, tenantId: 'tenant-uuid' });
      mockItemPedidoRepository.save.mockResolvedValue({ ...mockItemPedido, tenantId: 'tenant-uuid' });

      await service.create(dto);

      expect(mockItemPedidoRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ quantidade: 2 }),
      );
    });

    it('retirarItem grava status e retirada no mesmo manager com admission tenant-scoped', async () => {
      const itemComRetirada = {
        ...mockItemPedido,
        tenantId: 'tenant-uuid',
        status: PedidoStatus.PRONTO,
        ambienteRetiradaId: 'ambiente-1',
        pedido: { ...mockPedido, comanda: { ...mockComanda, mesa: { id: 'mesa-1', numero: 1 } } },
      };
      mockItemPedidoRepository.findOne.mockResolvedValue(itemComRetirada);
      mockTurnoRepository.findOne.mockResolvedValue(mockTurno);
      mockFuncionarioRepository.findOne.mockResolvedValue(mockFuncionario);

      await service.retirarItem(mockItemPedido.id, mockFuncionario.id, {});

      expect(mockAdmission.acquireWriteAdmission).toHaveBeenCalledWith('tenant-uuid');
      expect(mockDataSource.transaction).toHaveBeenCalledTimes(1);
      expect(txManager.query).toHaveBeenCalledWith("SELECT set_config('app.current_tenant_id', $1, true)", ['tenant-uuid']);
      expect(txRepository.save).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant-uuid', itemPedidoId: mockItemPedido.id, garcomId: mockFuncionario.id }));
    });
  });
});
