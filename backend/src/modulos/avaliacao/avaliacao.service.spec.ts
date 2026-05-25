import { Test, TestingModule } from '@nestjs/testing';
import { AvaliacaoService } from './avaliacao.service';
import { AvaliacaoRepository } from './avaliacao.repository';
import { ComandaRepository } from '../comanda/comanda.repository';
import { BadRequestException, NotFoundException } from '@nestjs/common';

describe('AvaliacaoService', () => {
  let service: AvaliacaoService;

  const mockAvaliacaoRepository = {
    findByComandaIdPublic: jest.fn(),
    createPublic: jest.fn(),
    createQueryBuilder: jest.fn(),
    rawRepository: {
      findOne: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
    },
  };

  const mockComandaRepository = {
    rawRepository: {
      findOne: jest.fn(),
    },
  };

  const mockComanda = {
    id: '123e4567-e89b-12d3-a456-426614174000',
    status: 'FECHADA',
    tenantId: 'tenant-uuid-1',
    dataAbertura: new Date(Date.now() - 3600000),
    cliente: { id: 'cliente-1', nome: 'João' },
    mesa: null,
    pedidos: [],
  };

  const mockAvaliacao = {
    id: 'aval-uuid-1',
    comandaId: mockComanda.id,
    tenantId: 'tenant-uuid-1',
    nota: 5,
    comentario: 'Ótimo atendimento',
    tempoEstadia: 60,
    valorGasto: 0,
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AvaliacaoService,
        { provide: AvaliacaoRepository, useValue: mockAvaliacaoRepository },
        { provide: ComandaRepository, useValue: mockComandaRepository },
      ],
    }).compile();

    service = await module.resolve<AvaliacaoService>(AvaliacaoService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('deve estar definido', () => {
    expect(service).toBeDefined();
  });

  describe('create (rota pública)', () => {
    const createDto = {
      comandaId: mockComanda.id,
      nota: 5,
      comentario: 'Ótimo',
    };

    it('deve criar avaliação com tenantId inferido da comanda', async () => {
      mockComandaRepository.rawRepository.findOne.mockResolvedValue(mockComanda);
      mockAvaliacaoRepository.findByComandaIdPublic.mockResolvedValue(null);
      mockAvaliacaoRepository.createPublic.mockResolvedValue(mockAvaliacao);

      const result = await service.create(createDto);

      expect(result).toBeDefined();
      expect(mockAvaliacaoRepository.createPublic).toHaveBeenCalledWith(
        expect.objectContaining({ comandaId: createDto.comandaId }),
        mockComanda.tenantId,
      );
    });

    it('tenantId passado para createPublic é o mesmo da comanda', async () => {
      mockComandaRepository.rawRepository.findOne.mockResolvedValue(mockComanda);
      mockAvaliacaoRepository.findByComandaIdPublic.mockResolvedValue(null);
      mockAvaliacaoRepository.createPublic.mockResolvedValue(mockAvaliacao);

      await service.create(createDto);

      const [, tenantIdPassado] = mockAvaliacaoRepository.createPublic.mock.calls[0];
      expect(tenantIdPassado).toBe('tenant-uuid-1');
    });

    it('deve lançar NotFoundException se comanda não existir', async () => {
      mockComandaRepository.rawRepository.findOne.mockResolvedValue(null);

      await expect(service.create(createDto)).rejects.toThrow(NotFoundException);
    });

    it('deve lançar BadRequestException se comanda não estiver FECHADA', async () => {
      mockComandaRepository.rawRepository.findOne.mockResolvedValue({
        ...mockComanda,
        status: 'ABERTA',
      });

      await expect(service.create(createDto)).rejects.toThrow(BadRequestException);
    });

    it('deve lançar BadRequestException se comanda já foi avaliada', async () => {
      mockComandaRepository.rawRepository.findOne.mockResolvedValue(mockComanda);
      mockAvaliacaoRepository.findByComandaIdPublic.mockResolvedValue(mockAvaliacao);

      await expect(service.create(createDto)).rejects.toThrow(BadRequestException);
    });
  });

  // ============================================
  // TESTES H6: tenantId obrigatório em avaliações
  // ============================================
  describe('tenantId obrigatório (H6)', () => {
    it('findAll usa createQueryBuilder com filtro automático de tenant (BaseTenantRepository)', () => {
      const mockQb = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([]),
      };
      mockAvaliacaoRepository.createQueryBuilder.mockReturnValue(mockQb);

      service.findAll();

      expect(mockAvaliacaoRepository.createQueryBuilder).toHaveBeenCalledWith('avaliacao');
    });

    it('getEstatisticas usa createQueryBuilder com filtro automático de tenant', () => {
      const mockQb = {
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([]),
      };
      mockAvaliacaoRepository.createQueryBuilder.mockReturnValue(mockQb);

      service.getEstatisticas();

      expect(mockAvaliacaoRepository.createQueryBuilder).toHaveBeenCalledWith('avaliacao');
    });

    it('create não aceita comanda de outro tenant — tenantId vem sempre da comanda', async () => {
      const comandaTenantDiferente = { ...mockComanda, tenantId: 'outro-tenant-uuid' };
      mockComandaRepository.rawRepository.findOne.mockResolvedValue(comandaTenantDiferente);
      mockAvaliacaoRepository.findByComandaIdPublic.mockResolvedValue(null);
      mockAvaliacaoRepository.createPublic.mockResolvedValue({
        ...mockAvaliacao,
        tenantId: 'outro-tenant-uuid',
      });

      const dto = { comandaId: mockComanda.id, nota: 4, comentario: null };
      await service.create(dto);

      const [, tenantUsado] = mockAvaliacaoRepository.createPublic.mock.calls[0];
      expect(tenantUsado).toBe('outro-tenant-uuid');
    });
  });
});
