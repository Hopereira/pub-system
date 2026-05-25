import { Test, TestingModule } from '@nestjs/testing';
import { REQUEST } from '@nestjs/core';
import { PaginaEventoService } from './pagina-evento.service';
import { PaginaEventoRepository } from './pagina-evento.repository';
import { PaginaEvento } from './entities/pagina-evento.entity';
import { GcsStorageService } from '../../shared/storage/gcs-storage.service';
import { NotFoundException } from '@nestjs/common';
import { TenantContextService } from '../../common/tenant/tenant-context.service';

describe('PaginaEventoService', () => {
  let service: PaginaEventoService;

  const mockPaginaEventoRepository = {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    preload: jest.fn(),
    remove: jest.fn(),
    rawRepository: {
      find: jest.fn(),
      findOne: jest.fn(),
    },
  };

  const mockGcsStorageService = {
    uploadFile: jest.fn(),
    deleteFile: jest.fn(),
  };

  const mockTenantContext = {
    getTenantIdOrNull: jest.fn().mockReturnValue('tenant-uuid-1'),
  };

  const mockPaginaEvento: Partial<PaginaEvento> = {
    id: 'pagina-uuid-1',
    titulo: 'Landing Page Festinha',
    ativa: true,
    tenantId: 'tenant-uuid-1',
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaginaEventoService,
        { provide: PaginaEventoRepository, useValue: mockPaginaEventoRepository },
        { provide: GcsStorageService, useValue: mockGcsStorageService },
        { provide: TenantContextService, useValue: mockTenantContext },
        {
          provide: REQUEST,
          useValue: { tenant: { id: 'tenant-uuid-1' }, user: { tenantId: 'tenant-uuid-1' } },
        },
      ],
    }).compile();

    service = await module.resolve<PaginaEventoService>(PaginaEventoService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('deve estar definido', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('deve criar página de evento', async () => {
      const dto = { titulo: 'Nova Página', ativa: true };
      mockPaginaEventoRepository.create.mockReturnValue({ id: 'new-pg', ...dto, tenantId: 'tenant-uuid-1' });
      mockPaginaEventoRepository.save.mockResolvedValue({ id: 'new-pg', ...dto, tenantId: 'tenant-uuid-1' });

      const result = await service.create(dto);

      expect(result).toBeDefined();
      expect(mockPaginaEventoRepository.create).toHaveBeenCalledWith(dto);
    });
  });

  describe('findAll', () => {
    it('deve retornar lista de páginas do tenant', async () => {
      mockPaginaEventoRepository.rawRepository.find.mockResolvedValue([mockPaginaEvento]);

      const result = await service.findAll();

      expect(result).toHaveLength(1);
      expect(mockPaginaEventoRepository.rawRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-uuid-1' }) }),
      );
    });

    it('deve retornar vazio quando tenant não resolvido', async () => {
      const moduleNoTenant = await Test.createTestingModule({
        providers: [
          PaginaEventoService,
          { provide: PaginaEventoRepository, useValue: mockPaginaEventoRepository },
          { provide: GcsStorageService, useValue: mockGcsStorageService },
          { provide: TenantContextService, useValue: { getTenantIdOrNull: jest.fn().mockReturnValue(null) } },
          { provide: REQUEST, useValue: { tenant: null, user: null } },
        ],
      }).compile();
      const s = await moduleNoTenant.resolve<PaginaEventoService>(PaginaEventoService);

      const result = await s.findAll();

      expect(result).toEqual([]);
    });
  });

  describe('findOne', () => {
    it('deve retornar página por ID com filtro de tenant', async () => {
      mockPaginaEventoRepository.rawRepository.findOne.mockResolvedValue(mockPaginaEvento);

      const result = await service.findOne(mockPaginaEvento.id);

      expect(result).toBeDefined();
      expect(mockPaginaEventoRepository.rawRepository.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ id: mockPaginaEvento.id, tenantId: 'tenant-uuid-1' }) }),
      );
    });

    it('deve lançar NotFoundException se não encontrada', async () => {
      mockPaginaEventoRepository.rawRepository.findOne.mockResolvedValue(null);

      await expect(service.findOne('id-invalido')).rejects.toThrow(NotFoundException);
    });
  });

  describe('findAtiva', () => {
    it('deve retornar a página ativa (usa BaseTenantRepository filtro automático)', async () => {
      mockPaginaEventoRepository.findOne.mockResolvedValue(mockPaginaEvento);

      const result = await service.findAtiva();

      expect(result).toBeDefined();
      expect(mockPaginaEventoRepository.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ ativa: true }) }),
      );
    });

    it('deve retornar null se nenhuma ativa', async () => {
      mockPaginaEventoRepository.findOne.mockResolvedValue(null);

      const result = await service.findAtiva();

      expect(result).toBeNull();
    });
  });

  // ============================================
  // TESTES H7: tenantId obrigatório em paginas_evento
  // ============================================
  describe('tenantId obrigatório (H7)', () => {
    it('create() chama paginaEventoRepository.create — tenant injetado pelo BaseTenantRepository', () => {
      const dto = { titulo: 'Landing H7', ativa: true };
      mockPaginaEventoRepository.create.mockReturnValue({ id: 'pg-h7', ...dto, tenantId: 'tenant-uuid-1' });
      mockPaginaEventoRepository.save.mockResolvedValue({ id: 'pg-h7', ...dto, tenantId: 'tenant-uuid-1' });

      service.create(dto);

      expect(mockPaginaEventoRepository.create).toHaveBeenCalledWith(dto);
    });

    it('findAll() filtra por tenantId do request — nunca retorna todos tenants', async () => {
      mockPaginaEventoRepository.rawRepository.find.mockResolvedValue([mockPaginaEvento]);

      await service.findAll();

      expect(mockPaginaEventoRepository.rawRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ tenantId: 'tenant-uuid-1' }),
        }),
      );
    });

    it('findOnePublic() usa rawRepository sem filtro de tenant — adequado para QR code (UUID global único)', async () => {
      mockPaginaEventoRepository.rawRepository.findOne.mockResolvedValue(mockPaginaEvento);

      const result = await service.findOnePublic(mockPaginaEvento.id);

      expect(result).toBeDefined();
      expect(mockPaginaEventoRepository.rawRepository.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ id: mockPaginaEvento.id }) }),
      );
    });
  });
});
