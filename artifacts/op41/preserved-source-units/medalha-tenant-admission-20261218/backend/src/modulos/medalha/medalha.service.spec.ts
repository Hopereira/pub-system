import { DataSource } from 'typeorm';
import { TenantRecoveryMaintenanceCoordinator } from '../tenant-recovery/tenant-recovery-maintenance-coordinator';
import { Funcionario } from '../funcionario/entities/funcionario.entity';
import { ItemPedido } from '../pedido/entities/item-pedido.entity';
import { Medalha } from './entities/medalha.entity';
import { MedalhaGarcom } from './entities/medalha-garcom.entity';
import { MedalhaService } from './medalha.service';
import { TipoMedalha } from './enums/tipo-medalha.enum';
import { NivelMedalha } from './enums/nivel-medalha.enum';

const TENANT = '62b05cf0-1d67-4bb9-9ea0-6f78c8f8fa21';
const GARCOM = '72b05cf0-1d67-4bb9-9ea0-6f78c8f8fa22';

describe('MedalhaService tenant RLS and write admission', () => {
  function buildService(overrides: { maintenance?: any; awards?: Medalha[]; items?: any[]; existing?: any[]; employees?: any[] } = {}) {
    const events: string[] = [];
    const saved: any[] = [];
    const medalha = {
      id: 'medalha-1',
      tipo: TipoMedalha.ROOKIE,
      nome: 'Primeira entrega',
      descricao: 'Entrega inicial',
      icone: 'star',
      nivel: NivelMedalha.BRONZE,
      requisitos: {},
      ativo: true,
    } as Medalha;
    const manager: any = {
      query: jest.fn(async (sql: string, args: unknown[]) => { events.push('guc'); return [{ set_config: args?.[0] }]; }),
      getRepository: jest.fn((entity: any) => ({
        find: jest.fn(async (options?: any) => {
          events.push(`find:${entity.name}`);
          if (entity === Medalha) return overrides.awards ?? [medalha];
          if (entity === MedalhaGarcom) return overrides.existing ?? [];
          if (entity === ItemPedido) return overrides.items ?? [{ entregueEm: new Date(), tempoReacaoMinutos: 1 }];
          if (entity === Funcionario) return overrides.employees ?? [];
          return [];
        }),
        save: jest.fn(async (value: any) => { events.push(`save:${entity.name}`); saved.push(value); return value; }),
      })),
    };
    const dataSource: any = {
      transaction: jest.fn(async (work: (manager: any) => Promise<any>) => {
        events.push('transaction');
        return work(manager);
      }),
    };
    const lease = { release: jest.fn(async () => { events.push('release'); }) };
    const maintenance = overrides.maintenance ?? {
      acquireWriteAdmission: jest.fn(async () => { events.push('admission'); return lease; }),
    };
    return { service: new MedalhaService(dataSource as DataSource, maintenance as TenantRecoveryMaintenanceCoordinator), dataSource, manager, maintenance, lease, events, saved };
  }

  it('sets tenant GUC on the same transaction manager used for award reads and writes', async () => {
    const { service, manager, events, saved } = buildService();
    const result = await service.verificarNovasMedalhas(TENANT, GARCOM);

    expect(events.indexOf('guc')).toBeLessThan(events.indexOf('find:ItemPedido'));
    expect(events.indexOf('guc')).toBeLessThan(events.indexOf('find:MedalhaGarcom'));
    expect(events.indexOf('guc')).toBeLessThan(events.indexOf('save:MedalhaGarcom'));
    expect(manager.query).toHaveBeenCalledWith("SELECT set_config('app.current_tenant_id', $1, true)", [TENANT]);
    expect(saved[0]).toMatchObject({ tenantId: TENANT, funcionarioId: GARCOM, medalhaId: 'medalha-1' });
    expect(result).toHaveLength(1);
  });

  it('sets tenant GUC inside the transaction before MedalhaGarcom reads', async () => {
    const { service, manager, events } = buildService({ awards: [], items: [], existing: [] });
    await service.getMedalhasGarcom(TENANT, GARCOM);

    expect(events[0]).toBe('transaction');
    expect(events[1]).toBe('guc');
    expect(events[2]).toBe('find:MedalhaGarcom');
    expect(manager.query).toHaveBeenCalledWith("SELECT set_config('app.current_tenant_id', $1, true)", [TENANT]);
  });

  it('acquires tenant admission before transaction and releases it after write', async () => {
    const { service, events, maintenance, lease } = buildService();
    await service.verificarNovasMedalhas(TENANT, GARCOM);

    expect(maintenance.acquireWriteAdmission).toHaveBeenCalledWith(TENANT);
    expect(events.indexOf('admission')).toBeLessThan(events.indexOf('transaction'));
    expect(events.indexOf('release')).toBeGreaterThan(events.indexOf('save:MedalhaGarcom'));
    expect(lease.release).toHaveBeenCalledTimes(1);
  });

  it('does not open a transaction or write when admission is denied', async () => {
    const { service, dataSource, maintenance, saved } = buildService({
      maintenance: { acquireWriteAdmission: jest.fn().mockRejectedValue(new Error('maintenance active')) },
    });

    await expect(service.verificarNovasMedalhas(TENANT, GARCOM)).rejects.toThrow('maintenance active');
    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(saved).toHaveLength(0);
  });

  it('processes the cron batch under one tenant-scoped manager and admission lease', async () => {
    const { service, manager, events, maintenance } = buildService({ employees: [{ id: GARCOM, nome: 'Garçom A' }] });
    const result = await service.verificarNovasMedalhasTenant(TENANT);

    expect(maintenance.acquireWriteAdmission).toHaveBeenCalledWith(TENANT);
    expect(manager.query).toHaveBeenCalledWith("SELECT set_config('app.current_tenant_id', $1, true)", [TENANT]);
    expect(manager.getRepository).toHaveBeenCalledWith(Funcionario);
    expect(events.filter((event) => event === 'transaction')).toHaveLength(1);
    expect(result).toMatchObject([{ garcomId: GARCOM, nome: 'Garçom A' }]);
  });
});
