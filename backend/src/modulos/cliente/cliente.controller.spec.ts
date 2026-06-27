import { Test, TestingModule } from '@nestjs/testing';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ClienteController } from './cliente.controller';
import { ClienteService } from './cliente.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { FeatureGuard } from '../../common/tenant/guards/feature.guard';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { Cargo } from '../funcionario/enums/cargo.enum';

describe('ClienteController', () => {
  let controller: ClienteController;

  const mockClienteService = {
    create: jest.fn(),
    createRapido: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
    findByCpf: jest.fn(),
    buscar: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ClienteController],
      providers: [
        { provide: ClienteService, useValue: mockClienteService },
      ],
    })
      .overrideGuard(JwtAuthGuard).useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard).useValue({ canActivate: () => true })
      .overrideGuard(FeatureGuard).useValue({ canActivate: () => true })
      .compile();

    controller = module.get<ClienteController>(ClienteController);
  });

  it('deve estar definido', () => {
    expect(controller).toBeDefined();
  });

  describe('GET /clientes/buscar', () => {
    const handler = ClienteController.prototype.buscar;

    it('permite GARCOM autenticado buscar clientes do tenant', () => {
      const roles = Reflect.getMetadata(ROLES_KEY, handler);

      expect(roles).toEqual(
        expect.arrayContaining([
          Cargo.ADMIN,
          Cargo.GERENTE,
          Cargo.CAIXA,
          Cargo.GARCOM,
        ]),
      );
    });

    it('executa JwtAuthGuard e RolesGuard antes do FeatureGuard', () => {
      const controllerGuards = Reflect.getMetadata(GUARDS_METADATA, ClienteController) || [];
      const routeGuards = Reflect.getMetadata(GUARDS_METADATA, handler) || [];

      expect(controllerGuards).not.toContain(FeatureGuard);
      expect(routeGuards).toEqual([JwtAuthGuard, RolesGuard, FeatureGuard]);
    });

    it('delega busca ao service sem tornar a rota pública', () => {
      mockClienteService.buscar.mockReturnValue([{ id: 'cliente-1' }]);

      const result = controller.buscar('heber');

      expect(mockClienteService.buscar).toHaveBeenCalledWith('heber');
      expect(result).toEqual([{ id: 'cliente-1' }]);
    });
  });
});
