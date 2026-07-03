import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PedidoController } from './pedido.controller';
import { PedidoService } from './pedido.service';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { EmployeeSessionGuard } from '../../auth/guards/employee-session.guard';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { RetirarItemDto } from './dto/retirar-item.dto';
import { MarcarEntregueDto } from './dto/marcar-entregue.dto';

const mockPedidoService = {
  create: jest.fn().mockResolvedValue({ id: 'ped-1' }),
  createFromCliente: jest.fn().mockResolvedValue({ id: 'ped-1' }),
  createPedidoGarcom: jest.fn().mockResolvedValue({ id: 'ped-1' }),
  findAll: jest.fn().mockResolvedValue([]),
  findOne: jest.fn().mockResolvedValue({ id: 'ped-1' }),
  findProntos: jest.fn().mockResolvedValue([]),
  update: jest.fn().mockResolvedValue({ id: 'ped-1' }),
  remove: jest.fn().mockResolvedValue(undefined),
  updateItemStatus: jest.fn().mockResolvedValue({ id: 'item-1' }),
  retirarItem: jest.fn().mockResolvedValue({ id: 'item-1' }),
  deixarNoAmbiente: jest.fn().mockResolvedValue({ id: 'item-1' }),
  marcarComoEntregue: jest.fn().mockResolvedValue({ id: 'item-1' }),
};

const buildModule = async () =>
  Test.createTestingModule({
    controllers: [PedidoController],
    providers: [
      { provide: PedidoService, useValue: mockPedidoService },
      RolesGuard,
      Reflector,
    ],
  })
    .overrideGuard(JwtAuthGuard).useValue({ canActivate: () => true })
    .overrideGuard(EmployeeSessionGuard).useValue({ canActivate: () => true })
    .compile();

const makeContext = (cargo: Cargo, handler: (...args: unknown[]) => unknown) => ({
  getHandler: () => handler,
  getClass: () => PedidoController,
  switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u1', cargo } }) }),
  getType: () => 'http',
  getArgs: () => [],
  getArgByIndex: () => undefined,
  switchToRpc: () => ({}),
  switchToWs: () => ({}),
});

const mockCurrentUser = { id: 'u1', cargo: 'GARCOM' };

describe('PedidoController', () => {
  let controller: PedidoController;
  let rolesGuard: RolesGuard;
  let reflector: Reflector;

  beforeEach(async () => {
    const module = await buildModule();
    controller = module.get<PedidoController>(PedidoController);
    rolesGuard = module.get<RolesGuard>(RolesGuard);
    reflector = module.get<Reflector>(Reflector);
    jest.clearAllMocks();
  });

  it('deve estar definido', () => {
    expect(controller).toBeDefined();
  });

  // ─── POST /pedidos — create ─────────────────────────────────────────────────
  describe('POST /pedidos — @Roles(ADMIN,GERENTE,GARCOM)', () => {
    const handler = PedidoController.prototype.create;

    it('deve incluir ADMIN, GERENTE e GARCOM nas roles de create', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.ADMIN);
      expect(roles).toContain(Cargo.GERENTE);
      expect(roles).toContain(Cargo.GARCOM);
    });

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(true);
    });

    it('GARCOM → canActivate true (garçom pode criar pedido)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(true);
    });

    it('CAIXA → canActivate false (caixa não cria pedido)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(false);
    });

    it('COZINHEIRO → canActivate false (cozinheiro não cria pedido)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(false);
    });

    it('BARTENDER → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.BARTENDER, handler) as any)).toBe(false);
    });

    it('create → delega para pedidoService.create', async () => {
      await controller.create({ comandaId: 'cmd-1', itens: [] } as any);
      expect(mockPedidoService.create).toHaveBeenCalledTimes(1);
    });
  });

  // ─── POST /pedidos/garcom — createPedidoGarcom ──────────────────────────────
  describe('POST /pedidos/garcom — @Roles(ADMIN,GERENTE,GARCOM)', () => {
    const handler = PedidoController.prototype.createPedidoGarcom;

    it('deve incluir ADMIN, GERENTE e GARCOM nas roles de createPedidoGarcom', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.ADMIN);
      expect(roles).toContain(Cargo.GERENTE);
      expect(roles).toContain(Cargo.GARCOM);
    });

    it('GARCOM → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(true);
    });

    it('CAIXA → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(false);
    });

    it('COZINHEIRO → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(false);
    });

    it('createPedidoGarcom → delega para pedidoService.createPedidoGarcom com executorId do JWT', async () => {
      await controller.createPedidoGarcom({ mesaId: 'm-1', itens: [] } as any, mockCurrentUser as any);
      expect(mockPedidoService.createPedidoGarcom).toHaveBeenCalledWith(
        { mesaId: 'm-1', itens: [] },
        mockCurrentUser.id,
      );
    });
  });

  // ─── GET /pedidos — findAll ─────────────────────────────────────────────────
  describe('GET /pedidos — @Roles(todos)', () => {
    const handler = PedidoController.prototype.findAll;

    it('deve incluir todos os cargos operacionais nas roles de findAll', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.ADMIN);
      expect(roles).toContain(Cargo.GERENTE);
      expect(roles).toContain(Cargo.GARCOM);
      expect(roles).toContain(Cargo.CAIXA);
      expect(roles).toContain(Cargo.COZINHEIRO);
      expect(roles).toContain(Cargo.COZINHA);
      expect(roles).toContain(Cargo.BARTENDER);
    });

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(true);
    });

    it('COZINHEIRO → canActivate true (cozinha precisa ver pedidos)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(true);
    });

    it('BARTENDER → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.BARTENDER, handler) as any)).toBe(true);
    });

    it('CAIXA → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(true);
    });

    it('findAll → delega para pedidoService.findAll', async () => {
      await controller.findAll();
      expect(mockPedidoService.findAll).toHaveBeenCalledTimes(1);
    });
  });

  // ─── GET /pedidos/prontos ───────────────────────────────────────────────────
  describe('GET /pedidos/prontos — @Roles(ADMIN,GERENTE,GARCOM,COZINHA,COZINHEIRO,BARTENDER)', () => {
    const handler = PedidoController.prototype.getPedidosProntos;

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(true);
    });

    it('GARCOM → canActivate true (garçom pega pedidos prontos)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(true);
    });

    it('COZINHEIRO → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(true);
    });

    it('CAIXA → canActivate false (caixa não acessa prontos)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(false);
    });

    it('getPedidosProntos → delega para pedidoService.findProntos', async () => {
      await controller.getPedidosProntos();
      expect(mockPedidoService.findProntos).toHaveBeenCalledTimes(1);
    });
  });

  // ─── GET /pedidos/:id ──────────────────────────────────────────────────────
  describe('GET /pedidos/:id — @Roles(ADMIN,GERENTE,...)', () => {
    const handler = PedidoController.prototype.findOne;

    it('ADMIN → canActivate true para detalhes do pedido', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate true para detalhes do pedido', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(true);
    });

    it('findOne → delega para pedidoService.findOne', async () => {
      await controller.findOne('ped-1');
      expect(mockPedidoService.findOne).toHaveBeenCalledWith('ped-1');
    });
  });

  // ─── PATCH /pedidos/item/:id/status — updateItemStatus ─────────────────────
  describe('PATCH /pedidos/item/:id/status — @Roles(ADMIN,GERENTE,COZINHEIRO,COZINHA,BARTENDER,GARCOM)', () => {
    const handler = PedidoController.prototype.updateItemStatus;

    it('deve incluir COZINHEIRO nas roles de updateItemStatus', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.COZINHEIRO);
      expect(roles).toContain(Cargo.COZINHA);
      expect(roles).toContain(Cargo.BARTENDER);
    });

    it('COZINHEIRO → canActivate true (cozinha atualiza status do item)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(true);
    });

    it('BARTENDER → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.BARTENDER, handler) as any)).toBe(true);
    });

    it('GARCOM → canActivate true (garçom também pode atualizar status)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(true);
    });

    it('CAIXA → canActivate false (caixa não muda status de item)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(false);
    });

    it('updateItemStatus → delega para pedidoService.updateItemStatus', async () => {
      await controller.updateItemStatus('item-1', { status: 'PRONTO' } as any);
      expect(mockPedidoService.updateItemStatus).toHaveBeenCalledWith('item-1', { status: 'PRONTO' });
    });
  });

  // ─── PATCH /pedidos/item/:id/retirar ───────────────────────────────────────
  describe('PATCH /pedidos/item/:id/retirar — @Roles(ADMIN,GARCOM)', () => {
    const handler = PedidoController.prototype.retirarItem;
    const validationPipe = new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
      disableErrorMessages: true,
    });

    const validateRetirarItemBody = (value: unknown) =>
      validationPipe.transform(value, {
        type: 'body',
        metatype: RetirarItemDto,
        data: '',
      });

    it('deve ter apenas ADMIN e GARCOM nas roles de retirar item', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toContain(Cargo.ADMIN);
      expect(roles).toContain(Cargo.GARCOM);
    });

    it('GARCOM → canActivate true (garçom retira item do ambiente)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(true);
    });

    it('COZINHEIRO → canActivate false (cozinheiro não retira item)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(false);
    });

    it('CAIXA → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(false);
    });

    it('GERENTE → canActivate false (gerente não retira item)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(false);
    });

    it('retirarItem → delega para pedidoService.retirarItem com executorId do JWT', async () => {
      await controller.retirarItem('item-1', {} as any, mockCurrentUser as any);
      expect(mockPedidoService.retirarItem).toHaveBeenCalledWith('item-1', mockCurrentUser.id, {});
    });

    it('ValidationPipe aceita body vazio {} e permite chegar ao controller/service', async () => {
      const dto = await validateRetirarItemBody({});

      await controller.retirarItem('item-1', dto as RetirarItemDto, mockCurrentUser as any);

      expect(dto).toBeInstanceOf(RetirarItemDto);
      expect(mockPedidoService.retirarItem).toHaveBeenCalledWith(
        'item-1',
        mockCurrentUser.id,
        dto,
      );
    });

    it('ValidationPipe aceita observacao string e permite chegar ao controller/service', async () => {
      const dto = await validateRetirarItemBody({ observacao: 'ok' });

      await controller.retirarItem('item-1', dto as RetirarItemDto, mockCurrentUser as any);

      expect(dto).toMatchObject({ observacao: 'ok' });
      expect(mockPedidoService.retirarItem).toHaveBeenCalledWith(
        'item-1',
        mockCurrentUser.id,
        dto,
      );
    });

    it('ValidationPipe rejeita observacao não string antes do service', async () => {
      await expect(validateRetirarItemBody({ observacao: 123 })).rejects.toThrow(
        BadRequestException,
      );

      expect(mockPedidoService.retirarItem).not.toHaveBeenCalled();
    });

    it('ValidationPipe rejeita campoInvalido antes do service', async () => {
      await expect(validateRetirarItemBody({ campoInvalido: 'x' })).rejects.toThrow(
        BadRequestException,
      );

      expect(mockPedidoService.retirarItem).not.toHaveBeenCalled();
    });
  });

  // ─── PATCH /pedidos/item/:id/deixar-no-ambiente ────────────────────────────
  describe('PATCH /pedidos/item/:id/deixar-no-ambiente — @Roles(ADMIN,GARCOM)', () => {
    const handler = PedidoController.prototype.deixarNoAmbiente;

    it('GARCOM → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(true);
    });

    it('COZINHEIRO → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(false);
    });

    it('GERENTE → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(false);
    });

    it('deixarNoAmbiente → delega para pedidoService.deixarNoAmbiente com executorId do JWT', async () => {
      await controller.deixarNoAmbiente('item-1', { motivo: 'Teste' } as any, mockCurrentUser as any);
      expect(mockPedidoService.deixarNoAmbiente).toHaveBeenCalledWith('item-1', mockCurrentUser.id, { motivo: 'Teste' });
    });
  });

  // ─── PATCH /pedidos/item/:id/marcar-entregue ────────────────────────────────
  describe('PATCH /pedidos/item/:id/marcar-entregue — @Roles(ADMIN,GARCOM)', () => {
    const handler = PedidoController.prototype.marcarComoEntregue;
    const validationPipe = new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
      disableErrorMessages: true,
    });

    const validateMarcarEntregueBody = (value: unknown) =>
      validationPipe.transform(value, {
        type: 'body',
        metatype: MarcarEntregueDto,
        data: '',
      });

    it('GARCOM → canActivate true (garçom marca item como entregue)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(true);
    });

    it('COZINHEIRO → canActivate false (cozinheiro não entrega item)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(false);
    });

    it('CAIXA → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(false);
    });

    it('marcarComoEntregue → delega para pedidoService.marcarComoEntregue com executorId do JWT', async () => {
      await controller.marcarComoEntregue('item-1', {} as any, mockCurrentUser as any);
      expect(mockPedidoService.marcarComoEntregue).toHaveBeenCalledWith('item-1', mockCurrentUser.id, {});
    });

    it('ValidationPipe aceita body vazio {} e permite chegar ao controller/service', async () => {
      const dto = await validateMarcarEntregueBody({});

      await controller.marcarComoEntregue('item-1', dto as MarcarEntregueDto, mockCurrentUser as any);

      expect(dto).toBeInstanceOf(MarcarEntregueDto);
      expect(mockPedidoService.marcarComoEntregue).toHaveBeenCalledWith(
        'item-1',
        mockCurrentUser.id,
        dto,
      );
    });

    it('ValidationPipe aceita observacao string e permite chegar ao controller/service', async () => {
      const dto = await validateMarcarEntregueBody({ observacao: 'ok' });

      await controller.marcarComoEntregue('item-1', dto as MarcarEntregueDto, mockCurrentUser as any);

      expect(dto).toMatchObject({ observacao: 'ok' });
      expect(mockPedidoService.marcarComoEntregue).toHaveBeenCalledWith(
        'item-1',
        mockCurrentUser.id,
        dto,
      );
    });

    it('ValidationPipe rejeita observacao não string antes do service', async () => {
      await expect(validateMarcarEntregueBody({ observacao: 123 })).rejects.toThrow(
        BadRequestException,
      );

      expect(mockPedidoService.marcarComoEntregue).not.toHaveBeenCalled();
    });

    it('ValidationPipe rejeita campoInvalido antes do service', async () => {
      await expect(validateMarcarEntregueBody({ campoInvalido: 'x' })).rejects.toThrow(
        BadRequestException,
      );

      expect(mockPedidoService.marcarComoEntregue).not.toHaveBeenCalled();
    });
  });

  // ─── PATCH /pedidos/:id — update ────────────────────────────────────────────
  describe('PATCH /pedidos/:id — @Roles(ADMIN,GERENTE,GARCOM,COZINHEIRO,COZINHA,BARTENDER)', () => {
    const handler = PedidoController.prototype.update;

    it('COZINHEIRO → canActivate true (pode atualizar pedido)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(true);
    });

    it('CAIXA → canActivate false (caixa não atualiza pedido)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.CAIXA, handler) as any)).toBe(false);
    });

    it('update → delega para pedidoService.update', async () => {
      await controller.update('ped-1', {} as any);
      expect(mockPedidoService.update).toHaveBeenCalledWith('ped-1', {});
    });
  });

  // ─── DELETE /pedidos/:id — remove ───────────────────────────────────────────
  describe('DELETE /pedidos/:id — @Roles(ADMIN)', () => {
    const handler = PedidoController.prototype.remove;

    it('deve ter apenas ADMIN nas roles de remove', () => {
      const roles = reflector.get<Cargo[]>(ROLES_KEY, handler);
      expect(roles).toEqual([Cargo.ADMIN]);
    });

    it('ADMIN → canActivate true', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.ADMIN, handler) as any)).toBe(true);
    });

    it('GERENTE → canActivate false (gerente não deleta pedido)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GERENTE, handler) as any)).toBe(false);
    });

    it('GARCOM → canActivate false (garçom não deleta pedido)', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.GARCOM, handler) as any)).toBe(false);
    });

    it('COZINHEIRO → canActivate false', () => {
      expect(rolesGuard.canActivate(makeContext(Cargo.COZINHEIRO, handler) as any)).toBe(false);
    });

    it('remove → delega para pedidoService.remove', async () => {
      await controller.remove('ped-1');
      expect(mockPedidoService.remove).toHaveBeenCalledWith('ped-1');
    });
  });
});
