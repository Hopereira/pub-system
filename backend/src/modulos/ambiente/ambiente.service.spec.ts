import { Test, TestingModule } from '@nestjs/testing';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { AmbienteService } from './ambiente.service';
import { AmbienteRepository } from './ambiente.repository';
import { Ambiente, TipoAmbiente } from './entities/ambiente.entity';
import { CacheInvalidationService } from '../../cache/cache-invalidation.service';
import { TenantContextService } from '../../common/tenant/tenant-context.service';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';

describe('AmbienteService', () => {
  let service: AmbienteService;
  let ambienteRepository: any;

  const mockAmbienteRepository = {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    preload: jest.fn(),
    remove: jest.fn(),
    count: jest.fn(),
    createQueryBuilder: jest.fn(),
    findComMesasEProdutos: jest.fn(),
  };

  // Mock data
  const mockAmbiente: Partial<Ambiente> = {
    id: 'ambiente-uuid-1',
    nome: 'Cozinha',
    descricao: 'Área de preparo principal',
    tipo: TipoAmbiente.PREPARO,
    isPontoDeRetirada: false,
  };

  const mockAmbiente2: Partial<Ambiente> = {
    id: 'ambiente-uuid-2',
    nome: 'Salão Principal',
    descricao: 'Área de atendimento',
    tipo: TipoAmbiente.ATENDIMENTO,
    isPontoDeRetirada: false,
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AmbienteService,
        {
          provide: AmbienteRepository,
          useValue: mockAmbienteRepository,
        },
        {
          provide: CACHE_MANAGER,
          useValue: { get: jest.fn(), set: jest.fn(), del: jest.fn() },
        },
        {
          provide: CacheInvalidationService,
          useValue: { generateCacheKey: jest.fn(async (entity: string, params: string, tenantId: string) => `${entity}:${tenantId}:epoch:local:0:${params}`), invalidateAmbientes: jest.fn(), invalidateProdutos: jest.fn(), invalidateMesas: jest.fn(), invalidateComandas: jest.fn(), invalidatePedidos: jest.fn(), invalidatePattern: jest.fn(), invalidateMultiple: jest.fn() },
        },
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

    service = await module.resolve<AmbienteService>(AmbienteService);
    ambienteRepository = module.get(AmbienteRepository);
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
    const createDto = {
      nome: 'Bar',
      descricao: 'Área de bebidas',
      tipo: TipoAmbiente.PREPARO,
      isPontoDeRetirada: true,
    };

    it('deve criar ambiente com sucesso', async () => {
      // Mock para queryBuilder da validação de duplicidade
      const mockQueryBuilder = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(null), // Não existe duplicidade
      };
      mockAmbienteRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder);
      
      mockAmbienteRepository.create.mockReturnValue(createDto);
      mockAmbienteRepository.save.mockResolvedValue({
        id: 'new-ambiente-uuid',
        ...createDto,
      });

      const result = await service.create(createDto);

      expect(result).toBeDefined();
      expect(result.nome).toBe(createDto.nome);
      expect(mockAmbienteRepository.create).toHaveBeenCalledWith(createDto);
    });

    it('deve lançar ConflictException se nome já existe no mesmo tenant', async () => {
      // Mock para queryBuilder que retorna ambiente existente
      const mockQueryBuilder = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(mockAmbiente), // Já existe
      };
      mockAmbienteRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder);

      await expect(service.create(createDto)).rejects.toThrow(
        ConflictException
      );

      expect(mockAmbienteRepository.createQueryBuilder).toHaveBeenCalledWith('ambiente');
      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'ambiente.nome = :nome',
        { nome: createDto.nome }
      );
    });
  });

  // ============================================
  // TESTES: findAll()
  // ============================================
  describe('findAll', () => {
    it('deve retornar lista de ambientes com contagens', async () => {
      const mockQueryBuilder = {
        leftJoin: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([
          {
            id: mockAmbiente.id,
            nome: mockAmbiente.nome,
            descricao: mockAmbiente.descricao,
            tipo: mockAmbiente.tipo,
            isPontoDeRetirada: false,
            productCount: '5',
            tableCount: '0',
          },
          {
            id: mockAmbiente2.id,
            nome: mockAmbiente2.nome,
            descricao: mockAmbiente2.descricao,
            tipo: mockAmbiente2.tipo,
            isPontoDeRetirada: false,
            productCount: '0',
            tableCount: '10',
          },
        ]),
      };
      mockAmbienteRepository.createQueryBuilder.mockReturnValue(
        mockQueryBuilder as any,
      );

      const result = await service.findAll();

      expect(result).toHaveLength(2);
      expect(result[0].productCount).toBe(5);
      expect(result[1].tableCount).toBe(10);
    });

    it('deve retornar lista vazia', async () => {
      const mockQueryBuilder = {
        leftJoin: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([]),
      };
      mockAmbienteRepository.createQueryBuilder.mockReturnValue(
        mockQueryBuilder as any,
      );

      const result = await service.findAll();

      expect(result).toHaveLength(0);
    });
  });

  // ============================================
  // TESTES: findOne()
  // ============================================
  describe('findOne', () => {
    it('deve retornar ambiente por ID', async () => {
      mockAmbienteRepository.findOne.mockResolvedValue(mockAmbiente);

      const result = await service.findOne(mockAmbiente.id);

      expect(result).toBeDefined();
      expect(result.id).toBe(mockAmbiente.id);
    });

    it('deve lançar NotFoundException se ambiente não existir', async () => {
      mockAmbienteRepository.findOne.mockResolvedValue(null);

      await expect(service.findOne('id-invalido')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ============================================
  // TESTES: update()
  // ============================================
  describe('update', () => {
    const updateDto = { nome: 'Cozinha Principal' };

    it('deve atualizar ambiente', async () => {
      mockAmbienteRepository.preload.mockResolvedValue({
        ...mockAmbiente,
        ...updateDto,
      });
      mockAmbienteRepository.save.mockResolvedValue({
        ...mockAmbiente,
        ...updateDto,
      });

      const result = await service.update(mockAmbiente.id, updateDto);

      expect(result.nome).toBe(updateDto.nome);
    });

    it('deve lançar NotFoundException se ambiente não existir', async () => {
      mockAmbienteRepository.preload.mockResolvedValue(null);

      await expect(service.update('id-invalido', updateDto)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ============================================
  // TESTES: remove()
  // ============================================
  describe('remove', () => {
    it('deve remover ambiente', async () => {
      mockAmbienteRepository.findOne.mockResolvedValue(mockAmbiente);
      mockAmbienteRepository.remove.mockResolvedValue(mockAmbiente);

      await service.remove(mockAmbiente.id);

      expect(mockAmbienteRepository.remove).toHaveBeenCalledWith(mockAmbiente);
    });

    it('deve lançar NotFoundException se ambiente não existir', async () => {
      mockAmbienteRepository.findOne.mockResolvedValue(null);

      await expect(service.remove('id-invalido')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('deve lançar ConflictException se ambiente estiver em uso', async () => {
      mockAmbienteRepository.findOne.mockResolvedValue(mockAmbiente);
      mockAmbienteRepository.remove.mockRejectedValue({ code: '23503' });

      await expect(service.remove(mockAmbiente.id)).rejects.toThrow(
        ConflictException,
      );
    });
  });

  // ============================================
  // TESTES H4: tenantId obrigatório em ambientes
  // ============================================
  describe('tenantId obrigatório (H4)', () => {
    const createDto = {
      nome: 'Choperia',
      descricao: 'Área de chopes',
      tipo: TipoAmbiente.PREPARO,
      isPontoDeRetirada: false,
    };

    it('deve salvar ambiente com tenantId do contexto', async () => {
      const mockQueryBuilder = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(null),
      };
      mockAmbienteRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder);
      mockAmbienteRepository.create.mockReturnValue({ ...createDto });
      const ambienteComTenant = { id: 'new-uuid', ...createDto, tenantId: 'tenant-uuid' };
      mockAmbienteRepository.save.mockResolvedValue(ambienteComTenant);

      const result = await service.create(createDto);

      expect(result).toBeDefined();
      expect((result as any).tenantId).toBe('tenant-uuid');
    });

    it('deve chamar repository.create com os dados do DTO', async () => {
      const mockQueryBuilder = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(null),
      };
      mockAmbienteRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder);
      mockAmbienteRepository.create.mockReturnValue({ ...createDto });
      mockAmbienteRepository.save.mockResolvedValue({ id: 'new-uuid', ...createDto, tenantId: 'tenant-uuid' });

      await service.create(createDto);

      expect(mockAmbienteRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ nome: createDto.nome }),
      );
    });
  });

  // ============================================
  // TESTES I2: 1º ambiente deve ser PREPARO
  // ============================================
  describe('I2 - Regra primeiro ambiente PREPARO', () => {
    it('deve permitir criar 1º ambiente como PREPARO', async () => {
      const createDto = {
        nome: 'Cozinha',
        descricao: 'Cozinha principal',
        tipo: TipoAmbiente.PREPARO,
        isPontoDeRetirada: false,
      };
      
      // Simula: não existe nenhum ambiente ainda (count = 0)
      mockAmbienteRepository.count = jest.fn().mockResolvedValue(0);
      
      const mockQueryBuilder = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(null),
      };
      mockAmbienteRepository.createQueryBuilder = jest.fn().mockReturnValue(mockQueryBuilder);
      mockAmbienteRepository.create = jest.fn().mockReturnValue({ ...createDto });
      mockAmbienteRepository.save = jest.fn().mockResolvedValue({ id: 'new-uuid', ...createDto, tenantId: 'tenant-uuid' });

      const result = await service.create(createDto);

      expect(result).toBeDefined();
      expect(result.tipo).toBe(TipoAmbiente.PREPARO);
    });

    it('deve rejeitar 1º ambiente como ATENDIMENTO (BadRequestException)', async () => {
      const createDto = {
        nome: 'Salão',
        descricao: 'Área de atendimento',
        tipo: TipoAmbiente.ATENDIMENTO,
        isPontoDeRetirada: false,
      };
      
      // Simula: não existe nenhum ambiente ainda (count = 0)
      mockAmbienteRepository.count = jest.fn().mockResolvedValue(0);
      
      const mockQueryBuilder = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(null),
      };
      mockAmbienteRepository.createQueryBuilder = jest.fn().mockReturnValue(mockQueryBuilder);

      await expect(service.create(createDto)).rejects.toThrow(
        'O primeiro ambiente do estabelecimento deve ser de tipo PREPARO'
      );
    });

    it('deve permitir 2º ambiente como ATENDIMENTO após ter PREPARO', async () => {
      const createDto = {
        nome: 'Salão',
        descricao: 'Área de atendimento',
        tipo: TipoAmbiente.ATENDIMENTO,
        isPontoDeRetirada: false,
      };
      
      // Simula: já existe 1 ambiente (Cozinha criada antes)
      mockAmbienteRepository.count = jest.fn().mockResolvedValue(1);
      
      const mockQueryBuilder = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(null),
      };
      mockAmbienteRepository.createQueryBuilder = jest.fn().mockReturnValue(mockQueryBuilder);
      mockAmbienteRepository.create = jest.fn().mockReturnValue({ ...createDto });
      mockAmbienteRepository.save = jest.fn().mockResolvedValue({ id: 'new-uuid', ...createDto, tenantId: 'tenant-uuid' });

      const result = await service.create(createDto);

      expect(result).toBeDefined();
      expect(result.tipo).toBe(TipoAmbiente.ATENDIMENTO);
    });
  });
});
