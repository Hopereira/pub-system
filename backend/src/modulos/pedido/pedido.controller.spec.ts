import { Test, TestingModule } from '@nestjs/testing';
import { PedidoController } from './pedido.controller';
import { PedidoService } from './pedido.service';
import { EmployeeSessionGuard } from '../../auth/guards/employee-session.guard';

describe('PedidoController', () => {
  let controller: PedidoController;

  const mockPedidoService = {
    create: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    atualizarStatus: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PedidoController],
      providers: [{ provide: PedidoService, useValue: mockPedidoService }],
    })
      .overrideGuard(EmployeeSessionGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<PedidoController>(PedidoController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
