import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { CommercialLeadService } from '../commercial-lead.service';
import { CommercialLead, CommercialLeadStatus, LeadPlanInterest } from '../entities/commercial-lead.entity';

const mockRepo = () => ({
  create: jest.fn(),
  save: jest.fn(),
  findOne: jest.fn(),
  count: jest.fn(),
  update: jest.fn(),
  createQueryBuilder: jest.fn(),
  getManyAndCount: jest.fn(),
});

const validLeadData = () => ({
  responsibleName: 'João Silva',
  businessName: 'Bar do João',
  email: 'joao@bardojoao.com.br',
  phone: '11987654321',
  lgpdConsent: true,
});

describe('CommercialLeadService', () => {
  let service: CommercialLeadService;
  let repo: jest.Mocked<Repository<CommercialLead>>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CommercialLeadService,
        { provide: getRepositoryToken(CommercialLead), useFactory: mockRepo },
      ],
    }).compile();

    service = module.get(CommercialLeadService);
    repo = module.get(getRepositoryToken(CommercialLead));
  });

  // ─── create ─────────────────────────────────────────────────────────────────

  describe('create', () => {
    it('cria lead com dados válidos e LGPD aceito', async () => {
      const dto = validLeadData();
      const savedLead = { id: 'uuid-1', ...dto, status: CommercialLeadStatus.NEW };
      repo.create.mockReturnValue(savedLead as any);
      repo.save.mockResolvedValue(savedLead as any);

      const result = await service.create(dto);

      expect(repo.create).toHaveBeenCalled();
      expect(repo.save).toHaveBeenCalled();
      expect(result.status).toBe(CommercialLeadStatus.NEW);
    });

    it('rejeita quando lgpdConsent = false', async () => {
      await expect(
        service.create({ ...validLeadData(), lgpdConsent: false }),
      ).rejects.toThrow(BadRequestException);
    });

    it('normaliza e-mail para lowercase + trim', async () => {
      const dto = { ...validLeadData(), email: '  JOAO@BarDoJoao.COM  ' };
      repo.create.mockImplementation((data: any) => data);
      repo.save.mockImplementation((data: any) => Promise.resolve(data));

      await service.create(dto);

      const createdArg = repo.create.mock.calls[0][0] as any;
      expect(createdArg.email).toBe('joao@bardojoao.com');
    });

    it('normaliza telefone para apenas dígitos', async () => {
      const dto = { ...validLeadData(), phone: '(11) 98765-4321' };
      repo.create.mockImplementation((data: any) => data);
      repo.save.mockImplementation((data: any) => Promise.resolve(data));

      await service.create(dto);

      const createdArg = repo.create.mock.calls[0][0] as any;
      expect(createdArg.phone).toBe('11987654321');
    });

    it('normaliza documento para apenas dígitos', async () => {
      const dto = { ...validLeadData(), document: '529.982.247-25' };
      repo.create.mockImplementation((data: any) => data);
      repo.save.mockImplementation((data: any) => Promise.resolve(data));

      await service.create(dto);

      const createdArg = repo.create.mock.calls[0][0] as any;
      expect(createdArg.document).toBe('52998224725');
    });

    it('registra consentimento LGPD com data e versão', async () => {
      const dto = { ...validLeadData(), lgpdConsentVersion: '2.0' };
      repo.create.mockImplementation((data: any) => data);
      repo.save.mockImplementation((data: any) => Promise.resolve(data));

      await service.create(dto);

      const createdArg = repo.create.mock.calls[0][0] as any;
      expect(createdArg.lgpdConsent).toBe(true);
      expect(createdArg.lgpdConsentAt).toBeInstanceOf(Date);
      expect(createdArg.lgpdConsentVersion).toBe('2.0');
    });

    it('define versão padrão 1.0 quando não informada', async () => {
      repo.create.mockImplementation((data: any) => data);
      repo.save.mockImplementation((data: any) => Promise.resolve(data));

      await service.create(validLeadData());

      const createdArg = repo.create.mock.calls[0][0] as any;
      expect(createdArg.lgpdConsentVersion).toBe('1.0');
    });

    it('aceita planInterest opcional', async () => {
      const dto = { ...validLeadData(), planInterest: LeadPlanInterest.PRO };
      repo.create.mockImplementation((data: any) => data);
      repo.save.mockImplementation((data: any) => Promise.resolve(data));

      await service.create(dto);

      const createdArg = repo.create.mock.calls[0][0] as any;
      expect(createdArg.planInterest).toBe(LeadPlanInterest.PRO);
    });
  });

  // ─── createFromProvisioning ──────────────────────────────────────────────────

  describe('createFromProvisioning', () => {
    const params = () => ({
      tenantId: 'tenant-uuid-1',
      responsibleName: 'Maria Souza',
      businessName: 'Pub da Maria',
      email: 'maria@pubdamaria.com.br',
      phone: '21998887766',
      lgpdConsent: true,
    });

    it('cria lead com status trial_started vinculado ao tenant', async () => {
      repo.findOne.mockResolvedValue(null);
      repo.create.mockImplementation((data: any) => data);
      repo.save.mockImplementation((data: any) => Promise.resolve({ id: 'uuid-2', ...data }));

      const result = await service.createFromProvisioning(params());

      const createdArg = repo.create.mock.calls[0][0] as any;
      expect(createdArg.tenantId).toBe('tenant-uuid-1');
      expect(createdArg.status).toBe(CommercialLeadStatus.TRIAL_STARTED);
    });

    it('atualiza lead existente recente sem criar duplicata', async () => {
      const existingLead = {
        id: 'existing-uuid',
        email: 'maria@pubdamaria.com.br',
        status: CommercialLeadStatus.NEW,
        tenantId: null,
        convertedAt: null,
      };
      repo.findOne.mockResolvedValue(existingLead as any);
      repo.save.mockImplementation((data: any) => Promise.resolve(data));

      await service.createFromProvisioning(params());

      expect(repo.create).not.toHaveBeenCalled();
      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: 'tenant-uuid-1',
          status: CommercialLeadStatus.TRIAL_STARTED,
        }),
      );
    });
  });

  // ─── linkToTenant ───────────────────────────────────────────────────────────

  describe('linkToTenant', () => {
    it('atualiza tenantId e status do lead', async () => {
      repo.update.mockResolvedValue({ affected: 1 } as any);

      await service.linkToTenant('lead-uuid', 'tenant-uuid');

      expect(repo.update).toHaveBeenCalledWith('lead-uuid', {
        tenantId: 'tenant-uuid',
        status: CommercialLeadStatus.TRIAL_STARTED,
      });
    });
  });

  // ─── updateStatus ───────────────────────────────────────────────────────────

  describe('updateStatus', () => {
    const existingLead = {
      id: 'uuid-1',
      status: CommercialLeadStatus.NEW,
      notes: null,
      lostReason: null,
      lastContactAt: null,
      convertedAt: null,
    };

    it('atualiza status do lead', async () => {
      repo.findOne.mockResolvedValue(existingLead as any);
      repo.save.mockImplementation((data: any) => Promise.resolve(data));

      const result = await service.updateStatus('uuid-1', {
        status: CommercialLeadStatus.CONTACTED,
      });

      expect(result.status).toBe(CommercialLeadStatus.CONTACTED);
      expect(result.lastContactAt).toBeInstanceOf(Date);
    });

    it('atualiza nota do lead', async () => {
      repo.findOne.mockResolvedValue({ ...existingLead } as any);
      repo.save.mockImplementation((data: any) => Promise.resolve(data));

      const result = await service.updateStatus('uuid-1', { notes: 'Ligar amanhã' });
      expect(result.notes).toBe('Ligar amanhã');
    });

    it('define convertedAt ao marcar como converted', async () => {
      repo.findOne.mockResolvedValue({ ...existingLead, convertedAt: null } as any);
      repo.save.mockImplementation((data: any) => Promise.resolve(data));

      const result = await service.updateStatus('uuid-1', {
        status: CommercialLeadStatus.CONVERTED,
      });
      expect(result.convertedAt).toBeInstanceOf(Date);
    });

    it('lança NotFoundException se lead não existe', async () => {
      repo.findOne.mockResolvedValue(null);

      await expect(
        service.updateStatus('uuid-inexistente', { status: CommercialLeadStatus.LOST }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ─── maskLeadForList ─────────────────────────────────────────────────────────

  describe('maskLeadForList', () => {
    it('mascara telefone na listagem', () => {
      const lead = { phone: '11987654321', document: null } as CommercialLead;
      const masked = service.maskLeadForList(lead);
      expect(masked.phoneMasked).not.toContain('987654321');
    });

    it('mascara CPF na listagem', () => {
      const lead = { phone: '11987654321', document: '52998224725' } as CommercialLead;
      const masked = service.maskLeadForList(lead);
      expect(masked.documentMasked).not.toContain('98224725');
    });

    it('mascara CNPJ na listagem', () => {
      const lead = { phone: '11987654321', document: '11222333000181' } as CommercialLead;
      const masked = service.maskLeadForList(lead);
      expect(masked.documentMasked).not.toContain('222333000181');
    });

    it('não expõe phone nem document em texto completo', () => {
      const lead = { phone: '11987654321', document: '52998224725' } as CommercialLead;
      const masked = service.maskLeadForList(lead);
      const json = JSON.stringify(masked);
      expect(json).not.toContain('11987654321');
      expect(json).not.toContain('52998224725');
    });
  });

  // ─── findOne ─────────────────────────────────────────────────────────────────

  describe('findOne', () => {
    it('retorna lead existente', async () => {
      const lead = { id: 'uuid-1' } as CommercialLead;
      repo.findOne.mockResolvedValue(lead);

      const result = await service.findOne('uuid-1');
      expect(result.id).toBe('uuid-1');
    });

    it('lança NotFoundException se não encontrar', async () => {
      repo.findOne.mockResolvedValue(null);
      await expect(service.findOne('uuid-x')).rejects.toThrow(NotFoundException);
    });
  });
});
