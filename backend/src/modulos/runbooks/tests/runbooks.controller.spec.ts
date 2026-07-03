import { Test, TestingModule } from '@nestjs/testing';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { RunbooksController } from '../runbooks.controller';
import { RunbooksService } from '../runbooks.service';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { SuperAdminGuard } from '../../../common/guards/super-admin.guard';

const mockRunbook = {
  slug: 'p0-global-api-down',
  title: 'API Global Indisponível',
  severity: 'P0',
  category: 'BACKEND',
  symptoms: [],
  firstChecks: [],
  recommendedActions: [],
  escalation: [],
};

describe('RunbooksController', () => {
  let controller: RunbooksController;
  let service: RunbooksService;

  const superAdmin = { cargo: 'SUPER_ADMIN' };
  const nonSuperAdmin = { cargo: 'ADMIN' };

  it('mantém defesa dupla com JwtAuthGuard e SuperAdminGuard no controller', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, RunbooksController) ?? [];
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(SuperAdminGuard);
  });

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [RunbooksController],
      providers: [
        {
          provide: RunbooksService,
          useValue: {
            findAll: jest.fn().mockReturnValue([mockRunbook]),
            findBySlug: jest.fn().mockImplementation((slug: string) =>
              slug === 'p0-global-api-down' ? mockRunbook : undefined,
            ),
            recommend: jest.fn().mockReturnValue(mockRunbook),
          },
        },
      ],
    }).compile();

    controller = module.get<RunbooksController>(RunbooksController);
    service = module.get<RunbooksService>(RunbooksService);
  });

  describe('findAll', () => {
    it('retorna lista para SUPER_ADMIN', () => {
      const result = controller.findAll(superAdmin);
      expect(result).toHaveLength(1);
      expect(result[0].slug).toBe('p0-global-api-down');
    });

    it('403 para não SUPER_ADMIN', () => {
      expect(() => controller.findAll(nonSuperAdmin)).toThrow(ForbiddenException);
    });
  });

  describe('findBySlug', () => {
    it('retorna runbook existente', () => {
      const result = controller.findBySlug(superAdmin, 'p0-global-api-down');
      expect(result.slug).toBe('p0-global-api-down');
    });

    it('404 para slug inexistente', () => {
      expect(() => controller.findBySlug(superAdmin, 'inexistente')).toThrow(NotFoundException);
    });

    it('403 para não SUPER_ADMIN', () => {
      expect(() => controller.findBySlug(nonSuperAdmin, 'p0-global-api-down')).toThrow(ForbiddenException);
    });
  });

  describe('recommend', () => {
    it('retorna runbook recomendado', () => {
      const result = controller.recommend(superAdmin, 'deploy_failed', 'api', 'high');
      expect(result.runbook?.slug).toBe('p0-global-api-down');
    });

    it('retorna { runbook: null } quando não encontrado', () => {
      jest.spyOn(service, 'recommend').mockReturnValue(undefined);
      const result = controller.recommend(superAdmin, 'xyz', 'xyz');
      expect(result.runbook).toBeNull();
    });

    it('403 para não SUPER_ADMIN', () => {
      expect(() => controller.recommend(nonSuperAdmin)).toThrow(ForbiddenException);
    });
  });
});
