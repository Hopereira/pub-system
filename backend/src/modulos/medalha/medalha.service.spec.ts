import { ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MedalhaService } from './medalha.service';
import { Medalha } from './entities/medalha.entity';
import { MedalhaGarcom } from './entities/medalha-garcom.entity';
import { ItemPedido } from '../pedido/entities/item-pedido.entity';
import { Funcionario } from '../funcionario/entities/funcionario.entity';
import { TipoMedalha } from './enums/tipo-medalha.enum';
import { PedidoStatus } from '../pedido/enums/pedido-status.enum';

describe('MedalhaService tenant transaction', () => {
  const tenantId = 'a1b2c3d4-e5f6-4789-8abc-123456789012';
  const garcomId = 'b1b2c3d4-e5f6-4789-8abc-123456789012';
  let runner: any;
  let repositories: Map<any, any>;
  let service: MedalhaService;

  beforeEach(() => {
    repositories = new Map();
    runner = {
      connect: jest.fn(),
      startTransaction: jest.fn(),
      query: jest.fn(),
      commitTransaction: jest.fn(),
      rollbackTransaction: jest.fn(),
      release: jest.fn(),
      isTransactionActive: true,
      manager: { getRepository: jest.fn((entity) => repositories.get(entity)) },
    };
    const dataSource = { createQueryRunner: jest.fn(() => runner) } as unknown as DataSource;
    service = new MedalhaService(dataSource);
  });

  it('falha fechado sem tenant antes de abrir conexão', async () => {
    await expect(service.verificarNovasMedalhas(garcomId, undefined as any)).rejects.toBeInstanceOf(ForbiddenException);
    expect(runner.connect).not.toHaveBeenCalled();
    await expect(service.getMedalhasGarcom(garcomId, undefined as any)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.getProgressoMedalhas(garcomId, undefined as any)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lista conquistas usando tenant local e filtros em award e catalog', async () => {
    repositories.set(Funcionario, { findOne: jest.fn().mockResolvedValue({ id: garcomId, tenantId }) });
    repositories.set(MedalhaGarcom, {
      find: jest.fn().mockResolvedValue([{ medalhaId: 'medalha-1', conquistadaEm: new Date(0), metadata: { periodo: 'dia' } }]),
    });
    repositories.set(Medalha, {
      find: jest.fn().mockResolvedValue([{ id: 'medalha-1', tipo: TipoMedalha.ROOKIE, nome: 'Rookie' }]),
    });

    const result = await service.getMedalhasGarcom(garcomId, tenantId);

    expect(runner.query).toHaveBeenCalledWith("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
    expect(repositories.get(MedalhaGarcom).find).toHaveBeenCalledWith({
      where: { tenantId, funcionarioId: garcomId }, order: { conquistadaEm: 'DESC' },
    });
    expect(repositories.get(Medalha).find).toHaveBeenCalledWith({
      where: expect.objectContaining({ tenantId, id: expect.anything() }),
    });
    expect(result).toEqual([expect.objectContaining({ id: 'medalha-1', metadata: { periodo: 'dia' } })]);
    expect(runner.commitTransaction).toHaveBeenCalled();
  });

  it('calcula progresso com leituras tenant-bound e rejeita funcionário de outro tenant', async () => {
    const funcionarioRepo = { findOne: jest.fn().mockResolvedValueOnce(null) };
    repositories.set(Funcionario, funcionarioRepo);
    await expect(service.getProgressoMedalhas(garcomId, tenantId)).rejects.toBeInstanceOf(ForbiddenException);
    expect(funcionarioRepo.findOne).toHaveBeenCalledWith({ where: { id: garcomId, tenantId } });
    expect(runner.rollbackTransaction).toHaveBeenCalled();
    expect(repositories.has(Medalha)).toBe(false);
  });

  it('inclui tenant nos filtros do catálogo, awards e entregas do progresso', async () => {
    repositories.set(Funcionario, { findOne: jest.fn().mockResolvedValue({ id: garcomId, tenantId }) });
    repositories.set(Medalha, { find: jest.fn().mockResolvedValue([
      { id: 'medalha-rookie', tipo: TipoMedalha.ROOKIE, requisitos: {}, ativo: true },
    ]) });
    repositories.set(MedalhaGarcom, { find: jest.fn().mockResolvedValue([]) });
    repositories.set(ItemPedido, { find: jest.fn().mockResolvedValue([{ entregueEm: new Date(), tempoReacaoMinutos: null }]) });

    const result = await service.getProgressoMedalhas(garcomId, tenantId);

    expect(repositories.get(Medalha).find).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId, ativo: true } }));
    expect(repositories.get(MedalhaGarcom).find).toHaveBeenCalledWith({ where: { tenantId, funcionarioId: garcomId } });
    expect(repositories.get(ItemPedido).find).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId, status: PedidoStatus.ENTREGUE, garcomEntregaId: garcomId },
    }));
    expect(result.totalMedalhas).toBe(1);
    expect(result.proximasConquistas[0].progresso).toBe(100);
    expect(runner.commitTransaction).toHaveBeenCalled();
  });

  it('usa contexto local e filtros tenant explícitos no fluxo de concessão', async () => {
    const funcionarioRepo = { findOne: jest.fn().mockResolvedValue({ id: garcomId }) };
    const itemRepo = { find: jest.fn().mockResolvedValue([{ entregueEm: new Date(), tempoReacaoMinutos: 1 }]) };
    const medalha = { id: 'medalha-1', tipo: TipoMedalha.ROOKIE, nome: 'Rookie', ativo: true, requisitos: {} };
    const medalhaRepo = { find: jest.fn().mockResolvedValue([medalha]) };
    const awardRepo = { find: jest.fn().mockResolvedValue([]), findOne: jest.fn().mockResolvedValue(null), save: jest.fn() };
    repositories.set(Funcionario, funcionarioRepo);
    repositories.set(ItemPedido, itemRepo);
    repositories.set(Medalha, medalhaRepo);
    repositories.set(MedalhaGarcom, awardRepo);

    const result = await service.verificarNovasMedalhas(garcomId, tenantId);

    expect(runner.query).toHaveBeenNthCalledWith(1, "SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
    expect(runner.query).toHaveBeenNthCalledWith(2, 'SELECT pg_advisory_xact_lock(hashtext($1))', [`medalhas_garcons:${tenantId}:${garcomId}`]);
    expect(funcionarioRepo.findOne).toHaveBeenCalledWith({ where: { id: garcomId, tenantId } });
    expect(itemRepo.find).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId, status: PedidoStatus.ENTREGUE, garcomEntregaId: garcomId } }));
    expect(medalhaRepo.find).toHaveBeenCalledWith({ where: { tenantId, ativo: true } });
    expect(awardRepo.find).toHaveBeenCalledWith({ where: { tenantId, funcionarioId: garcomId } });
    expect(awardRepo.save).toHaveBeenCalledWith(expect.objectContaining({ tenantId, funcionarioId: garcomId, medalhaId: medalha.id }));
    expect(result).toEqual([expect.objectContaining({ id: medalha.id })]);
    expect(runner.commitTransaction).toHaveBeenCalled();
    expect(runner.release).toHaveBeenCalled();
  });

  it('faz rollback quando o garçom não pertence ao tenant', async () => {
    repositories.set(Funcionario, { findOne: jest.fn().mockResolvedValue(null) });
    await expect(service.verificarNovasMedalhas(garcomId, tenantId)).rejects.toBeInstanceOf(ForbiddenException);
    expect(runner.rollbackTransaction).toHaveBeenCalled();
    expect(runner.commitTransaction).not.toHaveBeenCalled();
  });
});
