import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { FeatureGuard } from '../src/common/tenant/guards/feature.guard';
import { assertSafeTestDatabase } from './helpers/assert-safe-test-database';

const TEST_PASSWORD = 'AnalyticsGarcomE2E!004';
const fixtureSuffix = randomUUID().replace(/-/g, '').slice(0, 16);
const tenantASlug = `analytics-garcom-e2e-a-${fixtureSuffix}`;
const tenantBSlug = `analytics-garcom-e2e-b-${fixtureSuffix}`;

type Tokens = Record<'admin' | 'gerente' | 'garcomA1' | 'garcomA2' | 'garcomB1', string>;
type Ids = Record<'tenantA' | 'tenantB' | 'garcomA1' | 'garcomA2' | 'garcomB1', string>;

describe('GET /analytics/garcons/:id/estatisticas (PostgreSQL + HTTP)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let ids: Ids;
  let tokens: Tokens;

  beforeAll(async () => {
    assertConfiguredTestDatabase();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    await assertDataSourceIdentity();
    await cleanup();
    ids = await seedFixtures();
    tokens = {
      admin: await login('admin-a@analytics-e2e.test', ids.tenantA),
      gerente: await login('gerente-a@analytics-e2e.test', ids.tenantA),
      garcomA1: await login('garcom-a1@analytics-e2e.test', ids.tenantA),
      garcomA2: await login('garcom-a2@analytics-e2e.test', ids.tenantA),
      garcomB1: await login('garcom-b1@analytics-e2e.test', ids.tenantB),
    };
  }, 60000);

  afterAll(async () => {
    try {
      FeatureGuard.invalidateCache();
      if (dataSource) {
        await cleanup();
      }
    } finally {
      await app?.close();
    }
  }, 30000);

  it('rejects an unauthenticated request', async () => {
    await request(app.getHttpServer())
      .get(`/analytics/garcons/${ids.garcomA1}/estatisticas?periodo=hoje`)
      .expect(401);
  });

  it('returns independently calculated daily metrics to the waiter himself', async () => {
    const response = await stats(tokens.garcomA1, ids.tenantA, ids.garcomA1, 'hoje');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      periodo: 'hoje',
      totalEntregas: 2,
      tempoMedioReacaoMinutos: 2,
      tempoMedioEntregaFinalMinutos: 15,
      percentualSLA: 50,
      entregasRapidas: 1,
      pontos: 25,
      breakdownPontuacao: {
        entregasValidas: 2,
        pontosEntregas: 20,
        entregasDentroSLA: 1,
        pontosSLA: 5,
        total: 25,
      },
    });
    expect(response.body.evolucaoDiaria).toHaveLength(7);
    expect(response.body.evolucaoDiaria.reduce((sum: number, day: any) => sum + day.totalEntregas, 0)).toBe(2);
  });

  it('forbids a waiter from querying another waiter in the same tenant', async () => {
    await stats(tokens.garcomA1, ids.tenantA, ids.garcomA2, 'hoje').expect(403);
  });

  it.each(['admin', 'gerente'] as const)('%s can query a waiter in the same tenant', async (role) => {
    const response = await stats(tokens[role], ids.tenantA, ids.garcomA1, 'hoje');
    expect(response.status).toBe(200);
    expect(response.body.totalEntregas).toBe(2);
  });

  it('does not aggregate tenant B deliveries when tenant A requests tenant B waiter ID', async () => {
    const response = await stats(tokens.admin, ids.tenantA, ids.garcomB1, 'mes');

    expect(response.status).toBe(200);
    expect(response.body.totalEntregas).toBe(0);
    expect(response.body.pontos).toBe(0);
    expect(await dataSource.query(
      'SELECT count(*)::int AS count FROM itens_pedido WHERE tenant_id = $1 AND garcom_entrega_id = $2',
      [ids.tenantB, ids.garcomB1],
    )).toEqual([{ count: 1 }]);
  });

  it('returns neutral statistics for an unknown waiter ID without revealing its existence', async () => {
    const response = await stats(
      tokens.admin,
      ids.tenantA,
      '00000000-0000-4000-8000-000000000004',
      'hoje',
    );

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      periodo: 'hoje',
      totalEntregas: 0,
      tempoMedioReacaoMinutos: 0,
      tempoMedioEntregaFinalMinutos: 0,
      percentualSLA: 0,
      entregasRapidas: 0,
      pontos: 0,
      breakdownPontuacao: {
        entregasValidas: 0,
        total: 0,
      },
    });
    expect(response.body.evolucaoDiaria).toHaveLength(7);
    expect(response.body.evolucaoDiaria.every((dia: any) => dia.totalEntregas === 0)).toBe(true);
  });

  it('enforces Feature.ANALYTICS in the backend', async () => {
    await dataSource.query("UPDATE tenants SET plano = 'FREE' WHERE id = $1", [ids.tenantA]);
    FeatureGuard.invalidateCache(ids.tenantA);

    await stats(tokens.admin, ids.tenantA, ids.garcomA1, 'hoje').expect(403);

    await dataSource.query("UPDATE tenants SET plano = 'PRO' WHERE id = $1", [ids.tenantA]);
    FeatureGuard.invalidateCache(ids.tenantA);
  });

  it.each([
    ['semana', { total: 3, reaction: 2, delivery: 20, sla: 33, fast: 1, points: 35, evolutionTotal: 3 }],
    ['mes', { total: 4, reaction: 1.5, delivery: 25, sla: 50, fast: 2, points: 50, evolutionTotal: 3 }],
  ] as const)('calculates the current %s window and its seven-day evolution', async (periodo, expected) => {
    const response = await stats(tokens.admin, ids.tenantA, ids.garcomA1, periodo);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      periodo,
      totalEntregas: expected.total,
      tempoMedioReacaoMinutos: expected.reaction,
      tempoMedioEntregaFinalMinutos: expected.delivery,
      percentualSLA: expected.sla,
      entregasRapidas: expected.fast,
      pontos: expected.points,
    });
    expect(response.body.evolucaoDiaria).toHaveLength(7);
    expect(response.body.evolucaoDiaria.reduce((sum: number, day: any) => sum + day.totalEntregas, 0)).toBe(expected.evolutionTotal);
  });

  function stats(token: string, tenantId: string, garcomId: string, periodo: 'hoje' | 'semana' | 'mes') {
    return request(app.getHttpServer())
      .get(`/analytics/garcons/${garcomId}/estatisticas?periodo=${periodo}`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-tenant-id', tenantId);
  }

  async function login(email: string, tenantId: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-tenant-id', tenantId)
      .send({ email, senha: TEST_PASSWORD });
    expect(response.status).toBe(201);
    expect(response.body.access_token).toEqual(expect.any(String));
    return response.body.access_token;
  }

  async function seedFixtures(): Promise<Ids> {
    const [{ id: tenantA }] = await dataSource.query(
      "INSERT INTO tenants (nome, slug, plano, status) VALUES ('Analytics E2E A', $1, 'PRO', 'ATIVO') RETURNING id",
      [tenantASlug],
    );
    const [{ id: tenantB }] = await dataSource.query(
      "INSERT INTO tenants (nome, slug, plano, status) VALUES ('Analytics E2E B', $1, 'PRO', 'ATIVO') RETURNING id",
      [tenantBSlug],
    );
    const [garcomA1, garcomA2, garcomB1] = await Promise.all([
      createUser('garcom-a1@analytics-e2e.test', 'GARCOM', tenantA),
      createUser('garcom-a2@analytics-e2e.test', 'GARCOM', tenantA),
      createUser('garcom-b1@analytics-e2e.test', 'GARCOM', tenantB),
    ]);
    await Promise.all([
      createUser('admin-a@analytics-e2e.test', 'ADMIN', tenantA),
      createUser('gerente-a@analytics-e2e.test', 'GERENTE', tenantA),
    ]);

    const [pedidoA, produtoA] = await createOrderData(tenantA, 401);
    const [pedidoB, produtoB] = await createOrderData(tenantB, 402);
    const now = new Date();
    const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

    // Valid metrics: today (2), seven-day window (+1), thirty-day window (+1).
    await insertItem(tenantA, pedidoA, produtoA, garcomA1, garcomA1, 'ENTREGUE', now, 1, 10);
    await insertItem(tenantA, pedidoA, produtoA, garcomA1, garcomA1, 'ENTREGUE', now, 3, 20);
    await insertItem(tenantA, pedidoA, produtoA, garcomA1, garcomA1, 'ENTREGUE', daysAgo(6), 2, 30);
    await insertItem(tenantA, pedidoA, produtoA, garcomA1, garcomA1, 'ENTREGUE', daysAgo(29), 0, 40);

    // Exclusions: cancelled, another waiter, customer pickup, left in environment, and out of range.
    await insertItem(tenantA, pedidoA, produtoA, garcomA1, garcomA1, 'CANCELADO', now, 0, 1);
    await insertItem(tenantA, pedidoA, produtoA, garcomA2, garcomA2, 'ENTREGUE', now, 0, 1);
    await insertItem(tenantA, pedidoA, produtoA, garcomA1, garcomA2, 'ENTREGUE', now, 0, 1);
    await insertItem(tenantA, pedidoA, produtoA, garcomA1, garcomA1, 'ENTREGUE', now, 0, 1, now);
    await insertItem(tenantA, pedidoA, produtoA, garcomA1, garcomA1, 'ENTREGUE', daysAgo(31), 0, 1);
    await insertItem(tenantB, pedidoB, produtoB, garcomB1, garcomB1, 'ENTREGUE', now, 0, 1);

    return { tenantA, tenantB, garcomA1, garcomA2, garcomB1 };
  }

  async function createUser(email: string, cargo: string, tenantId: string): Promise<string> {
    const senha = await bcrypt.hash(TEST_PASSWORD, 10);
    const [{ id }] = await dataSource.query(
      "INSERT INTO funcionarios (nome, email, senha, cargo, status, tenant_id) VALUES ($1, $2, $3, $4, 'ATIVO', $5) RETURNING id",
      [email, email, senha, cargo, tenantId],
    );
    return id;
  }

  async function createOrderData(tenantId: string, mesaNumero: number): Promise<[string, string]> {
    const [{ id: ambienteId }] = await dataSource.query(
      "INSERT INTO ambientes (nome, tenant_id) VALUES ($1, $2) RETURNING id",
      [`Ambiente ${mesaNumero}`, tenantId],
    );
    const [{ id: mesaId }] = await dataSource.query(
      "INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES ($1, 'LIVRE', $2, $3) RETURNING id",
      [mesaNumero, tenantId, ambienteId],
    );
    const [{ id: produtoId }] = await dataSource.query(
      'INSERT INTO produtos (nome, preco, categoria, ativo, tenant_id, "ambienteId") VALUES ($1, 10, $2, true, $3, $4) RETURNING id',
      [`Produto ${mesaNumero}`, 'Teste', tenantId, ambienteId],
    );
    const [{ id: comandaId }] = await dataSource.query(
      'INSERT INTO comandas (status, tenant_id, "mesaId") VALUES ($1, $2, $3) RETURNING id',
      ['ABERTA', tenantId, mesaId],
    );
    const [{ id: pedidoId }] = await dataSource.query(
      'INSERT INTO pedidos (status, total, tenant_id, "comandaId") VALUES ($1, 0, $2, $3) RETURNING id',
      ['ENTREGUE', tenantId, comandaId],
    );
    return [pedidoId, produtoId];
  }

  async function insertItem(
    tenantId: string,
    pedidoId: string,
    produtoId: string,
    garcomEntregaId: string,
    retiradoPorGarcomId: string,
    status: 'ENTREGUE' | 'CANCELADO',
    entregueEm: Date,
    reacao: number,
    entregaFinal: number,
    deixadoNoAmbienteEm: Date | null = null,
  ): Promise<void> {
    await dataSource.query(
      'INSERT INTO itens_pedido (tenant_id, "pedidoId", "produtoId", quantidade, "precoUnitario", status, garcom_entrega_id, retirado_por_garcom_id, "entregueEm", tempo_reacao_minutos, tempo_entrega_final_minutos, deixado_no_ambiente_em) VALUES ($1, $2, $3, 1, 10, $4, $5, $6, $7, $8, $9, $10)',
      [tenantId, pedidoId, produtoId, status, garcomEntregaId, retiradoPorGarcomId, entregueEm, reacao, entregaFinal, deixadoNoAmbienteEm],
    );
  }

  async function cleanup(): Promise<void> {
    await assertDataSourceIdentity();
    await dataSource?.query('DELETE FROM tenants WHERE slug IN ($1, $2)', [tenantASlug, tenantBSlug]);
  }

  function assertConfiguredTestDatabase(): void {
    assertSafeTestDatabase({
      nodeEnv: process.env.NODE_ENV,
      host: process.env.DB_HOST,
      database: process.env.DB_DATABASE,
      databaseUrl: process.env.DATABASE_URL,
    });
  }

  async function assertDataSourceIdentity(): Promise<void> {
    assertConfiguredTestDatabase();

    if (dataSource.options.type !== 'postgres') {
      throw new Error('Analytics Garcom E2E requires a PostgreSQL DataSource.');
    }

    const configuredHost = dataSource.options.host;
    const configuredDatabase = dataSource.options.database;
    if (configuredHost !== process.env.DB_HOST || configuredDatabase !== process.env.DB_DATABASE) {
      throw new Error('TypeORM DataSource does not match the approved test database configuration.');
    }

    const [{ database }] = await dataSource.query<{ database: string }[]>('SELECT current_database() AS database;');
    if (database !== configuredDatabase) {
      throw new Error('TypeORM is connected to an unexpected database.');
    }

    assertSafeTestDatabase({
      nodeEnv: process.env.NODE_ENV,
      host: configuredHost,
      database,
      databaseUrl: process.env.DATABASE_URL,
    });
  }
});
