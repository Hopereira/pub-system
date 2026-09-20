import { Test, TestingModule } from '@nestjs/testing';
import { ClienteService } from './cliente.service';
import { ClienteRepository } from './cliente.repository';
import { Cliente } from './entities/cliente.entity';
import { ConflictException, NotFoundException } from '@nestjs/common';

describe('ClienteService', () => {
  let service: ClienteService;
  let clienteRepository: any;

  const mockRawRepository = {
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(),
  };

  const mockClienteRepository = {
    create: jest.fn(),
    createPublic: jest.fn(),
    save: jest.fn(),
    savePublic: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    preload: jest.fn(),
    remove: jest.fn(),
    createQueryBuilder: jest.fn(),
    findByCpf: jest.fn(),
    findByCpfPublic: jest.fn(),
    findByTelefone: jest.fn(),
    getCurrentTenantId: jest.fn().mockReturnValue('tenant-uuid'),
    rawRepository: mockRawRepository,
  };

  // Mock data
  const mockCliente: Partial<Cliente> = {
    id: 'cliente-uuid-1',
    nome: 'Maria Silva',
    cpf: '12345678901',
    email: 'maria@email.com',
    celular: '11999999999',
    tenantId: 'tenant-a',
    ambienteId: 'ambiente-a',
    pontoEntregaId: 'ponto-a',
  };

  const mockCliente2: Partial<Cliente> = {
    id: 'cliente-uuid-2',
    nome: 'João Santos',
    cpf: '98765432100',
    email: 'joao@email.com',
    celular: '11888888888',
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ClienteService,
        {
          provide: ClienteRepository,
          useValue: mockClienteRepository,
        },
      ],
    }).compile();

    service = module.get<ClienteService>(ClienteService);
    clienteRepository = module.get(ClienteRepository);
  });

  afterEach(() => {
    jest.clearAllMocks();
    mockRawRepository.findOne.mockReset();
    mockClienteRepository.createQueryBuilder.mockReset();
  });

  it('deve estar definido', () => {
    expect(service).toBeDefined();
  });

  // ============================================
  // TESTES: create()
  // ============================================
  describe('create', () => {
    const createDto = {
      nome: 'Novo Cliente',
      cpf: '11122233344',
      email: 'novo@email.com',
      celular: '11777777777',
    };

    it('deve criar cliente com sucesso', async () => {
      mockClienteRepository.findByCpfPublic.mockResolvedValue(null);
      mockClienteRepository.createPublic.mockReturnValue(createDto);
      mockClienteRepository.savePublic.mockResolvedValue({
        id: 'new-cliente-uuid',
        ...createDto,
      });

      const result = await service.create(createDto);

      expect(result).toEqual({
        id: 'new-cliente-uuid',
        nome: createDto.nome,
        cpf: createDto.cpf,
      });
    });

    it('deve lançar ConflictException se CPF já existir', async () => {
      mockClienteRepository.findByCpfPublic.mockResolvedValue(mockCliente);

      await expect(service.create(createDto)).rejects.toThrow(
        ConflictException,
      );
      mockClienteRepository.findByCpfPublic.mockResolvedValue(mockCliente);
      await expect(service.create(createDto)).rejects.toThrow(
        'Um cliente com este CPF já está cadastrado.',
      );
    });
  });

  // ============================================
  // TESTES: createRapido()
  // ============================================
  describe('createRapido', () => {
    it('deve criar cliente rápido com CPF', async () => {
      const dto = { nome: 'Cliente Rápido', cpf: '55566677788' };
      mockClienteRepository.findByCpfPublic.mockResolvedValue(null);
      mockClienteRepository.createPublic.mockReturnValue(dto);
      mockClienteRepository.savePublic.mockResolvedValue({
        id: 'new-cliente-uuid',
        ...dto,
      });

      const result = await service.createRapido(dto);

      expect(result).toEqual({
        id: 'new-cliente-uuid',
        nome: dto.nome,
        cpf: dto.cpf,
      });
    });

    it('deve retornar cliente existente se CPF já existir', async () => {
      const dto = { nome: 'Cliente Rápido', cpf: mockCliente.cpf };
      mockClienteRepository.findByCpfPublic.mockResolvedValue(mockCliente);

      const result = await service.createRapido(dto);

      expect(result).toEqual({
        id: mockCliente.id,
        nome: mockCliente.nome,
        cpf: mockCliente.cpf,
      });
      expect(result).not.toBe(mockCliente);
      expect(mockClienteRepository.savePublic).not.toHaveBeenCalled();
    });

    it('deve criar cliente com CPF temporário se não fornecido', async () => {
      const dto = { nome: 'Cliente Sem CPF' };
      mockClienteRepository.createPublic.mockReturnValue({
        ...dto,
        cpf: '99912345678',
      });
      mockClienteRepository.savePublic.mockResolvedValue({
        id: 'new-cliente-uuid',
        ...dto,
        cpf: '99912345678',
      });

      const result = await service.createRapido(dto);

      expect(result).toEqual({
        id: 'new-cliente-uuid',
        nome: dto.nome,
        cpf: expect.stringMatching(/^999/),
      });
    });

    it('deve criar cliente com telefone sem campos operacionais', async () => {
      const dto = {
        nome: 'Cliente Completo',
        cpf: '44455566677',
        telefone: '11666666666',
      };
      mockClienteRepository.findByCpfPublic.mockResolvedValue(null);
      mockClienteRepository.createPublic.mockReturnValue(dto);
      mockClienteRepository.savePublic.mockResolvedValue({
        id: 'new-cliente-uuid',
        ...dto,
      });

      const result = await service.createRapido(dto);

      expect(result).toEqual({
        id: 'new-cliente-uuid',
        nome: dto.nome,
        cpf: dto.cpf,
      });
      expect(mockClienteRepository.createPublic).toHaveBeenCalledWith({
        nome: dto.nome,
        cpf: dto.cpf,
        celular: dto.telefone,
        email: null,
      });
      expect(mockClienteRepository.createPublic.mock.calls[0][0]).not.toHaveProperty(
        'ambienteId',
      );
      expect(mockClienteRepository.createPublic.mock.calls[0][0]).not.toHaveProperty(
        'pontoEntregaId',
      );
    });
  });

  // ============================================
  // TESTES: findAll()
  // ============================================
  describe('findAll', () => {
    it('deve retornar lista de clientes', async () => {
      mockClienteRepository.find.mockResolvedValue([mockCliente, mockCliente2]);

      const result = await service.findAll();

      expect(result).toHaveLength(2);
      expect(mockClienteRepository.find).toHaveBeenCalled();
    });

    it('deve retornar lista vazia', async () => {
      mockClienteRepository.find.mockResolvedValue([]);

      const result = await service.findAll();

      expect(result).toHaveLength(0);
    });
  });

  // ============================================
  // TESTES: findByCpf()
  // ============================================
  describe('findByCpf', () => {
    it('deve retornar cliente por CPF', async () => {
      mockClienteRepository.findByCpfPublic.mockResolvedValue(mockCliente);

      const result = await service.findByCpf(mockCliente.cpf);

      expect(result).toEqual({
        id: mockCliente.id,
        nome: mockCliente.nome,
        cpf: mockCliente.cpf,
      });
      expect(result).not.toHaveProperty('email');
      expect(result).not.toHaveProperty('celular');
      expect(result).not.toHaveProperty('tenantId');
      expect(result).not.toHaveProperty('ambienteId');
      expect(result).not.toHaveProperty('pontoEntregaId');
    });

    it('deve lançar NotFoundException se CPF não existir', async () => {
      mockClienteRepository.findByCpfPublic.mockResolvedValue(null);

      await expect(service.findByCpf('00000000000')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ============================================
  // TESTES: buscar()
  // ============================================
  describe('buscar', () => {
    const createBuscarQueryBuilder = (result: any[] = [mockCliente]) => ({
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue(result),
    });

    it('deve buscar por nome dentro do tenant', async () => {
      const mockQueryBuilder = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([mockCliente, mockCliente2]),
      };
      mockClienteRepository.createQueryBuilder.mockReturnValue(
        mockQueryBuilder as any,
      );

      const result = await service.buscar('Maria');

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({ id: mockCliente.id, nome: mockCliente.nome, cpf: mockCliente.cpf, comandas: [] });
      expect(result[0]).not.toHaveProperty('tenantId');
      expect(result[0]).not.toHaveProperty('ambienteId');
      expect(result[0]).not.toHaveProperty('pontoEntregaId');
      expect(result[0]).not.toHaveProperty('ambiente');
      expect(result[0]).not.toHaveProperty('pontoEntrega');
      expect(result[0]).not.toHaveProperty('email');
      expect(result[0]).not.toHaveProperty('celular');
      expect(mockQueryBuilder.select).toHaveBeenCalledWith(expect.arrayContaining(['cliente.id', 'cliente.nome', 'cliente.cpf']));
      expect(mockQueryBuilder.select.mock.calls[0][0]).not.toEqual(expect.arrayContaining(['cliente.tenantId', 'cliente.ambienteId', 'cliente.pontoEntregaId', 'cliente.email', 'cliente.celular']));
      expect(mockQueryBuilder.leftJoinAndSelect).not.toHaveBeenCalledWith('cliente.ambiente', expect.anything());
      expect(mockQueryBuilder.leftJoinAndSelect).not.toHaveBeenCalledWith('cliente.pontoEntrega', expect.anything());
      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        '(cliente.tenantId = :tenantId OR comanda.id IS NOT NULL)',
        { tenantId: 'tenant-uuid' },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        expect.any(Object),
      );
    });

    it('deve limitar resultados a 10', async () => {
      const mockQueryBuilder = createBuscarQueryBuilder([]);
      mockClienteRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder as any);

      await service.buscar('teste');

      expect(mockQueryBuilder.limit).toHaveBeenCalledWith(10);
    });

    it('deve buscar por CPF com máscara usando termo numérico normalizado', async () => {
      const mockQueryBuilder = createBuscarQueryBuilder([mockCliente]);
      mockClienteRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder as any);

      const result = await service.buscar('123.456.789-01');

      expect(result).toHaveLength(1);
      expect(mockQueryBuilder.getMany).toHaveBeenCalled();
    });

    it('deve buscar por CPF sem máscara usando a mesma query tenant-safe', async () => {
      const mockQueryBuilder = createBuscarQueryBuilder([mockCliente]);
      mockClienteRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder as any);

      const result = await service.buscar('12345678901');

      expect(result).toEqual([{ id: mockCliente.id, nome: mockCliente.nome, cpf: mockCliente.cpf, comandas: [] }]);
      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        '(cliente.tenantId = :tenantId OR comanda.id IS NOT NULL)',
        { tenantId: 'tenant-uuid' },
      );
    });

    it('deve buscar por telefone com máscara', async () => {
      const mockQueryBuilder = createBuscarQueryBuilder([mockCliente]);
      mockClienteRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder as any);

      const result = await service.buscar('(11) 99999-9999');

      expect(result).toEqual([{ id: mockCliente.id, nome: mockCliente.nome, cpf: mockCliente.cpf, comandas: [] }]);
    });

    it('deve buscar por telefone sem máscara', async () => {
      const mockQueryBuilder = createBuscarQueryBuilder([mockCliente]);
      mockClienteRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder as any);

      const result = await service.buscar('11999999999');

      expect(result).toEqual([{ id: mockCliente.id, nome: mockCliente.nome, cpf: mockCliente.cpf, comandas: [] }]);
    });

    it('deve permitir busca por id de comanda aberta sem remover tenant', async () => {
      const mockQueryBuilder = createBuscarQueryBuilder([mockCliente]);
      mockClienteRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder as any);

      const result = await service.buscar('abc123-comanda');

      expect(result).toEqual([{ id: mockCliente.id, nome: mockCliente.nome, cpf: mockCliente.cpf, comandas: [] }]);
      expect(mockQueryBuilder.leftJoinAndSelect).toHaveBeenCalledWith(
        'cliente.comandas',
        'comanda',
        'comanda.tenantId = :tenantId AND comanda.status = :statusAberta',
        { tenantId: 'tenant-uuid', statusAberta: 'ABERTA' },
      );
    });

    it('deve retornar lista vazia sem erro quando não houver resultado', async () => {
      const mockQueryBuilder = createBuscarQueryBuilder([]);
      mockClienteRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder as any);

      const result = await service.buscar('sem resultado');

      expect(result).toEqual([]);
    });

    it('deve retornar lista vazia para termo vazio', async () => {
      const result = await service.buscar('   ');

      expect(result).toEqual([]);
      expect(mockClienteRepository.createQueryBuilder).not.toHaveBeenCalled();
    });
  });

  // ============================================
  // TESTES: findOne()
  // ============================================
  describe('findOne', () => {
    it('deve retornar cliente por ID', async () => {
      mockClienteRepository.findOne.mockResolvedValue(mockCliente);

      const result = await service.findOne(mockCliente.id);

      expect(result).toBeDefined();
      expect(result.id).toBe(mockCliente.id);
    });

    it('deve lançar NotFoundException se cliente não existir', async () => {
      mockClienteRepository.findOne.mockResolvedValue(null);

      await expect(service.findOne('id-invalido')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ============================================
  // TESTES: update()
  // ============================================
  describe('update', () => {
    const updateDto = { nome: 'Nome Atualizado' };

    it('deve atualizar cliente', async () => {
      mockClienteRepository.preload.mockResolvedValue({
        ...mockCliente,
        ...updateDto,
      });
      mockClienteRepository.save.mockResolvedValue({
        ...mockCliente,
        ...updateDto,
      });

      const result = await service.update(mockCliente.id, updateDto);

      expect(result.nome).toBe(updateDto.nome);
    });

    it('deve lançar NotFoundException se cliente não existir', async () => {
      mockClienteRepository.preload.mockResolvedValue(null);

      await expect(service.update('id-invalido', updateDto)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ============================================
  // TESTES: remove()
  // ============================================
  describe('remove', () => {
    it('deve remover cliente', async () => {
      mockClienteRepository.findOne.mockResolvedValue(mockCliente);
      mockClienteRepository.remove.mockResolvedValue(mockCliente);

      await service.remove(mockCliente.id);

      expect(mockClienteRepository.remove).toHaveBeenCalledWith(mockCliente);
    });

    it('deve lançar NotFoundException se cliente não existir', async () => {
      mockClienteRepository.findOne.mockResolvedValue(null);

      await expect(service.remove('id-invalido')).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
