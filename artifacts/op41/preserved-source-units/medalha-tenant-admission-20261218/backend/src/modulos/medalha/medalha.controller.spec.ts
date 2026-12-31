import { ForbiddenException } from '@nestjs/common';
import { MedalhaController } from './medalha.controller';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { REQUIRE_FEATURE_KEY } from '../../common/tenant/guards/feature.guard';
import { Feature } from '../../common/tenant/services/plan-features.service';

describe('MedalhaController', () => {
  const medalhaService = {
    getMedalhasGarcom: jest.fn(),
    getProgressoMedalhas: jest.fn(),
    verificarNovasMedalhas: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('preserva Feature.MEDALHAS no controller', () => {
    expect(Reflect.getMetadata(REQUIRE_FEATURE_KEY, MedalhaController)).toEqual([
      Feature.MEDALHAS,
    ]);
  });

  it('GET /medalhas/garcom/:id exige ADMIN, GERENTE e GARCOM', () => {
    const roles = Reflect.getMetadata(ROLES_KEY, MedalhaController.prototype.getMedalhasGarcom);
    expect(roles).toEqual(expect.arrayContaining([Cargo.ADMIN, Cargo.GERENTE, Cargo.GARCOM]));
  });

  it('recusa acesso sem tenant e contexto divergente', async () => {
    const controller = new MedalhaController(medalhaService as any);
    await expect(controller.getMedalhasGarcom('garcom-1', { user: { id: 'admin-1', cargo: Cargo.ADMIN } }))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.getMedalhasGarcom('garcom-1', {
      tenant: { id: 'tenant-a' }, user: { id: 'admin-1', cargo: Cargo.ADMIN, tenantId: 'tenant-b' },
    })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('ADMIN e GERENTE podem consultar medalhas de qualquer garçom; GARCOM só as próprias', async () => {
    const controller = new MedalhaController(medalhaService as any);
    medalhaService.getMedalhasGarcom.mockResolvedValue([]);

    await controller.getMedalhasGarcom('garcom-123', {
      tenant: { id: 'tenant-1' }, user: { id: 'admin-1', cargo: Cargo.ADMIN, tenantId: 'tenant-1' },
    });
    expect(medalhaService.getMedalhasGarcom).toHaveBeenCalledWith('tenant-1', 'garcom-123');

    await controller.getMedalhasGarcom('garcom-456', {
      tenant: { id: 'tenant-1' }, user: { id: 'gerente-1', cargo: Cargo.GERENTE, tenantId: 'tenant-1' },
    });
    expect(medalhaService.getMedalhasGarcom).toHaveBeenLastCalledWith('tenant-1', 'garcom-456');

    await expect(
      controller.getMedalhasGarcom('garcom-999', {
        user: { id: 'garcom-123', cargo: Cargo.GARCOM },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await expect(
      controller.getMedalhasGarcom('garcom-999', {
        user: { id: 'garcom-123', role: Cargo.GARCOM },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('GARCOM só pode consultar o próprio progresso e a própria verificação', async () => {
    const controller = new MedalhaController(medalhaService as any);
    medalhaService.getProgressoMedalhas.mockResolvedValue({
      medalhasConquistadas: 0,
      totalMedalhas: 0,
      proximasConquistas: [],
    });
    medalhaService.verificarNovasMedalhas.mockResolvedValue([]);

    await controller.getProgressoMedalhas('garcom-123', {
      tenant: { id: 'tenant-1' }, user: { id: 'garcom-123', cargo: Cargo.GARCOM, tenantId: 'tenant-1' },
    });
    expect(medalhaService.getProgressoMedalhas).toHaveBeenCalledWith('tenant-1', 'garcom-123');

    await controller.verificarNovasMedalhas('garcom-123', {
      tenant: { id: 'tenant-1' }, user: { id: 'garcom-123', cargo: Cargo.GARCOM, tenantId: 'tenant-1' },
    });
    expect(medalhaService.verificarNovasMedalhas).toHaveBeenCalledWith('tenant-1', 'garcom-123');

    await expect(
      controller.getProgressoMedalhas('garcom-456', {
        user: { id: 'garcom-123', cargo: Cargo.GARCOM },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await expect(
      controller.verificarNovasMedalhas('garcom-456', {
        user: { id: 'garcom-123', cargo: Cargo.GARCOM },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
