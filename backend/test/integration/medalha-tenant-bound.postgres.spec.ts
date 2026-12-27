import 'reflect-metadata';
import * as path from 'path';
import { DataSource, QueryRunner } from 'typeorm';
import { randomUUID } from 'crypto';
import { MedalhaService } from '../../src/modulos/medalha/medalha.service';
import { Medalha } from '../../src/modulos/medalha/entities/medalha.entity';
import { MedalhaGarcom } from '../../src/modulos/medalha/entities/medalha-garcom.entity';
import { Funcionario } from '../../src/modulos/funcionario/entities/funcionario.entity';
import { Cargo } from '../../src/modulos/funcionario/enums/cargo.enum';
import { FuncionarioStatus } from '../../src/modulos/funcionario/enums/funcionario-status.enum';
import { TipoMedalha } from '../../src/modulos/medalha/enums/tipo-medalha.enum';
import { NivelMedalha } from '../../src/modulos/medalha/enums/nivel-medalha.enum';
import { Tenant } from '../../src/common/tenant/entities/tenant.entity';
import { assertSafeTestDatabase } from '../helpers/assert-safe-test-database';

type ContextObservation = { pid: string; tenant_id: string | null };

function createDataSource(maxConnections: number): DataSource {
  assertSafeTestDatabase({
    nodeEnv: process.env.NODE_ENV,
    host: process.env.DB_HOST,
    database: process.env.DB_DATABASE,
    databaseUrl: process.env.DATABASE_URL,
  });
  return new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST,
    port: Number.parseInt(process.env.DB_PORT ?? '5432', 10),
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    ssl: false,
    synchronize: false,
    logging: false,
    entities: [path.join(__dirname, '../../src/**/*.entity.{ts,js}')],
    extra: { max: maxConnections },
  });
}

describe('MedalhaService PostgreSQL tenant boundary', () => {
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const runId = randomUUID().replace(/-/g, '');
  let dataSource: DataSource;
  let concurrentDataSource: DataSource;
  let service: MedalhaService;
  let employeeA: Funcionario;
  let employeeB: Funcionario;
  let medalA: Medalha;
  let medalB: Medalha;
  const serviceQueryContexts: ContextObservation[] = [];

  beforeAll(async () => {
    dataSource = createDataSource(1);
    concurrentDataSource = createDataSource(2);
    await Promise.all([dataSource.initialize(), concurrentDataSource.initialize()]);
    service = new MedalhaService(dataSource);

    const tenantRepository = dataSource.getRepository(Tenant);
    await tenantRepository.save([
      tenantRepository.create({ id: tenantA, nome: 'OP41 synthetic tenant A', slug: `op41-a-${runId}` }),
      tenantRepository.create({ id: tenantB, nome: 'OP41 synthetic tenant B', slug: `op41-b-${runId}` }),
    ]);

    const employeeRepository = dataSource.getRepository(Funcionario);
    employeeA = await employeeRepository.save(employeeRepository.create({
      id: randomUUID(), tenantId: tenantA, nome: 'Synthetic A', email: `op41-a-${runId}@example.invalid`,
      senha: 'synthetic-only', cargo: Cargo.GARCOM, status: FuncionarioStatus.ATIVO,
    }));
    employeeB = await employeeRepository.save(employeeRepository.create({
      id: randomUUID(), tenantId: tenantB, nome: 'Synthetic B', email: `op41-b-${runId}@example.invalid`,
      senha: 'synthetic-only', cargo: Cargo.GARCOM, status: FuncionarioStatus.ATIVO,
    }));

    const medalRepository = dataSource.getRepository(Medalha);
    medalA = await medalRepository.save(medalRepository.create({
      tenantId: tenantA, tipo: TipoMedalha.ROOKIE, nome: 'Synthetic A', descricao: 'A', icone: 'a',
      nivel: NivelMedalha.BRONZE, requisitos: {}, ativo: true,
    }));
    medalB = await medalRepository.save(medalRepository.create({
      tenantId: tenantB, tipo: TipoMedalha.ROOKIE, nome: 'Synthetic B', descricao: 'B', icone: 'b',
      nivel: NivelMedalha.BRONZE, requisitos: {}, ativo: true,
    }));

    const awardRepository = dataSource.getRepository(MedalhaGarcom);
    await awardRepository.save([
      awardRepository.create({ tenantId: tenantA, funcionarioId: employeeA.id, medalhaId: medalA.id, metadata: { observacao: `${runId}:tenant-a-expected` } }),
      // This foreign award points at A's medal: only the award tenant predicate can exclude it.
      awardRepository.create({ tenantId: tenantB, funcionarioId: employeeA.id, medalhaId: medalA.id, metadata: { observacao: `${runId}:tenant-b-award` } }),
      // This tenant-A award points at B's catalog row: only the medal tenant predicate can exclude it.
      awardRepository.create({ tenantId: tenantA, funcionarioId: employeeA.id, medalhaId: medalB.id, metadata: { observacao: `${runId}:tenant-b-medal` } }),
    ]);

    const createRunner = dataSource.createQueryRunner.bind(dataSource);
    dataSource.createQueryRunner = ((mode?: any) => {
      const runner = createRunner(mode);
      const query = runner.query.bind(runner);
      runner.query = async (sql: any, parameters?: any[], useStructuredResult?: boolean) => {
        const result = await query(sql, parameters, useStructuredResult);
        if (runner.isTransactionActive && /^\s*SELECT\b/i.test(String(sql)) && !/set_config/i.test(String(sql))) {
          const [state] = await query(
            "SELECT pg_backend_pid()::text AS pid, current_setting('app.current_tenant_id', true) AS tenant_id",
          );
          serviceQueryContexts.push(state as ContextObservation);
        }
        return result;
      };
      return runner;
    }) as typeof dataSource.createQueryRunner;
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      if (employeeA && medalA) {
        await dataSource.getRepository(MedalhaGarcom).delete({ tenantId: tenantA, funcionarioId: employeeA.id });
      }
      if (employeeA && medalB) {
        await dataSource.getRepository(MedalhaGarcom).delete({ tenantId: tenantB, funcionarioId: employeeA.id });
      }
      if (medalA) await dataSource.getRepository(Medalha).delete({ id: medalA.id });
      if (medalB) await dataSource.getRepository(Medalha).delete({ id: medalB.id });
      if (employeeA) await dataSource.getRepository(Funcionario).delete({ id: employeeA.id });
      if (employeeB) await dataSource.getRepository(Funcionario).delete({ id: employeeB.id });
      await dataSource.getRepository(Tenant).delete([tenantA, tenantB]);
    }
    await Promise.all([
      dataSource?.isInitialized ? dataSource.destroy() : Promise.resolve(),
      concurrentDataSource?.isInitialized ? concurrentDataSource.destroy() : Promise.resolve(),
    ]);
  });

  it('rejects absent, empty, malformed, and cross-tenant caller contexts', async () => {
    await expect(service.getMedalhasGarcom(employeeA.id, undefined as any)).rejects.toThrow('Tenant válido obrigatório');
    await expect(service.getMedalhasGarcom(employeeA.id, '')).rejects.toThrow('Tenant válido obrigatório');
    await expect(service.getMedalhasGarcom(employeeA.id, 'invalid-tenant')).rejects.toThrow('Tenant válido obrigatório');
    await expect(service.getMedalhasGarcom(employeeB.id, tenantA)).rejects.toThrow('não pertence ao tenant');
    await expect(service.verificarNovasMedalhas(employeeA.id, undefined as any)).rejects.toThrow('Tenant válido obrigatório');
    await expect(service.verificarNovasMedalhas(employeeA.id, '')).rejects.toThrow('Tenant válido obrigatório');
    await expect(service.verificarNovasMedalhas(employeeB.id, tenantA)).rejects.toThrow('não pertence ao tenant');
  });

  it('keeps medal award evaluation on the authorized tenant transaction for A and B', async () => {
    const startA = serviceQueryContexts.length;
    await expect(service.verificarNovasMedalhas(employeeA.id, tenantA)).resolves.toEqual([]);
    const contextsA = serviceQueryContexts.slice(startA);
    expect(contextsA.length).toBeGreaterThan(0);
    expect(contextsA.every(({ tenant_id }) => tenant_id === tenantA)).toBe(true);
    expect(new Set(contextsA.map(({ pid }) => pid)).size).toBe(1);

    const startB = serviceQueryContexts.length;
    await expect(service.verificarNovasMedalhas(employeeB.id, tenantB)).resolves.toEqual([]);
    const contextsB = serviceQueryContexts.slice(startB);
    expect(contextsB.length).toBeGreaterThan(0);
    expect(contextsB.every(({ tenant_id }) => tenant_id === tenantB)).toBe(true);
    expect(new Set(contextsB.map(({ pid }) => pid)).size).toBe(1);
  });

  it('keeps medalha read queries on one transaction connection and excludes cross-tenant awards', async () => {
    const start = serviceQueryContexts.length;
    const result = await service.getMedalhasGarcom(employeeA.id, tenantA);

    expect(result.map(({ id, metadata }) => ({ id, metadata }))).toEqual([
      { id: medalA.id, metadata: { observacao: `${runId}:tenant-a-expected` } },
    ]);
    const contexts = serviceQueryContexts.slice(start);
    expect(contexts.length).toBeGreaterThanOrEqual(3);
    const pids = new Set(contexts.map(({ pid }) => pid));
    expect(pids.size).toBe(1);
    expect(contexts.every(({ tenant_id }) => tenant_id === tenantA)).toBe(true);

    // max=1 forces the next borrower to reuse the same physical connection.
    const [afterCommit] = await dataSource.query(
      "SELECT pg_backend_pid()::text AS pid, current_setting('app.current_tenant_id', true) AS tenant_id",
    ) as ContextObservation[];
    expect(afterCommit.pid).toBe(contexts[0].pid);
    expect([null, '']).toContain(afterCommit.tenant_id);
  });

  it('isolates transaction-local tenant context across concurrent PostgreSQL connections', async () => {
    const runnerA: QueryRunner = concurrentDataSource.createQueryRunner();
    const runnerB: QueryRunner = concurrentDataSource.createQueryRunner();
    await Promise.all([runnerA.connect(), runnerB.connect()]);
    try {
      await Promise.all([runnerA.startTransaction(), runnerB.startTransaction()]);
      await Promise.all([
        runnerA.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]),
        runnerB.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantB]),
      ]);
      const [[stateA], [stateB]] = await Promise.all([
        runnerA.query("SELECT pg_backend_pid()::text AS pid, current_setting('app.current_tenant_id', true) AS tenant_id"),
        runnerB.query("SELECT pg_backend_pid()::text AS pid, current_setting('app.current_tenant_id', true) AS tenant_id"),
      ]);
      expect(stateA.tenant_id).toBe(tenantA);
      expect(stateB.tenant_id).toBe(tenantB);
      expect(stateA.pid).not.toBe(stateB.pid);
    } finally {
      await Promise.all([runnerA.rollbackTransaction(), runnerB.rollbackTransaction()]);
      await Promise.all([runnerA.release(), runnerB.release()]);
    }
  });
});

