import { BadRequestException, ForbiddenException, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { TenantSettingsController } from './tenant-settings.controller';
import { TenantSettingsService } from './tenant-settings.service';
import {
  ExportTenantQueryDto,
  TenantExportType,
} from './dto/export-tenant-query.dto';
import { FeatureGuard } from '../../common/tenant';

const mockTenantSettingsService = {
  exportTenantData: jest.fn().mockResolvedValue({ ok: true }),
};

describe('TenantSettingsController', () => {
  let controller: TenantSettingsController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [TenantSettingsController],
      providers: [
        { provide: TenantSettingsService, useValue: mockTenantSettingsService },
      ],
    })
      .overrideGuard(FeatureGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<TenantSettingsController>(TenantSettingsController);
    jest.clearAllMocks();
  });

  const req = { user: { tenantId: 'tenant-1' } };

  describe('GET /tenant/me/export', () => {
    it('usa all quando type nao e informado', async () => {
      await controller.export(req, {});

      expect(mockTenantSettingsService.exportTenantData).toHaveBeenCalledWith(
        TenantExportType.ALL,
        'tenant-1',
      );
    });

    it.each([
      TenantExportType.ALL,
      TenantExportType.EMPRESA,
      TenantExportType.CARDAPIO,
      TenantExportType.OPERACIONAL,
    ])('repassa type valido %s sem alterar o payload', async type => {
      await controller.export(req, { type });

      expect(mockTenantSettingsService.exportTenantData).toHaveBeenCalledWith(
        type,
        'tenant-1',
      );
    });

    it('rejeita requisicao sem tenantId antes de chamar o service', async () => {
      await expect(controller.export({ user: {} }, {})).rejects.toThrow(
        ForbiddenException,
      );

      expect(mockTenantSettingsService.exportTenantData).not.toHaveBeenCalled();
    });
  });
});

describe('ExportTenantQueryDto', () => {
  const validationPipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
    disableErrorMessages: true,
  });

  const validateQuery = (value: unknown) =>
    validationPipe.transform(value, {
      type: 'query',
      metatype: ExportTenantQueryDto,
      data: '',
    });

  it('permite query sem type', async () => {
    await expect(validateQuery({})).resolves.toBeInstanceOf(ExportTenantQueryDto);
  });

  it.each([
    TenantExportType.ALL,
    TenantExportType.EMPRESA,
    TenantExportType.CARDAPIO,
    TenantExportType.OPERACIONAL,
  ])('aceita type valido %s', async type => {
    await expect(validateQuery({ type })).resolves.toMatchObject({ type });
  });

  it.each(['invalid', 'backup', 'complete', 'ALL', 'empresa ', '', ['all', 'empresa']])(
    'rejeita type invalido %#',
    async type => {
      await expect(validateQuery({ type })).rejects.toThrow(BadRequestException);
    },
  );
});
