import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';

process.env.JWT_SECRET =
  process.env.JWT_SECRET ||
  'substitua-por-um-segredo-forte-e-aleatorio-em-producao';
process.env.DB_HOST = process.env.DB_HOST || 'localhost';
process.env.DB_PORT = process.env.DB_PORT || '5432';
process.env.DB_USER = process.env.DB_USER || 'postgres';
process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'admin';
process.env.DB_DATABASE = process.env.DB_DATABASE || 'pub_system_db';
process.env.FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3001';

function generateTestCpf(): string {
  const entropy = `${Date.now()}${Math.random()}`.replace(/\D/g, '');
  const digits = entropy
    .padStart(9, '0')
    .slice(-9)
    .split('')
    .map(Number);

  if (digits.every((digit) => digit === digits[0])) {
    digits[0] = (digits[0] + 1) % 10;
  }

  for (let length = 9; length <= 10; length += 1) {
    const sum = digits
      .slice(0, length)
      .reduce(
        (total, digit, index) => total + digit * (length + 1 - index),
        0,
      );
    const remainder = sum % 11;
    digits.push(remainder < 2 ? 0 : 11 - remainder);
  }

  return digits.join('');
}

describe('Cliente público por CPF — boundary de projeção (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let tenantAId: string;
  let tenantBId: string;
  let ambienteAId: string;
  let pontoEntregaAId: string;
  let clienteGlobalId: string;
  const rejectedQuickClientIds: string[] = [];
  const cpf = generateTestCpf();
  const slugSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tenantASlug = `cliente-public-a-${slugSuffix}`;
  const tenantBSlug = `cliente-public-b-${slugSuffix}`;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    const tenantA = await dataSource.query(
      `INSERT INTO tenants (nome, slug, plano, status) VALUES ('Cliente Public A', $1, 'PRO', 'ATIVO') RETURNING id`,
      [tenantASlug],
    );
    tenantAId = tenantA[0].id;

    const tenantB = await dataSource.query(
      `INSERT INTO tenants (nome, slug, plano, status) VALUES ('Cliente Public B', $1, 'PRO', 'ATIVO') RETURNING id`,
      [tenantBSlug],
    );
    tenantBId = tenantB[0].id;

    const ambiente = await dataSource.query(
      `INSERT INTO ambientes (nome, tenant_id) VALUES ('Ambiente Cliente Public A', $1) RETURNING id`,
      [tenantAId],
    );
    ambienteAId = ambiente[0].id;

    const pontoEntrega = await dataSource.query(
      `INSERT INTO pontos_entrega (nome, descricao, ativo, tenant_id, ambiente_preparo_id) VALUES ('Ponto Cliente Public A', 'Estado operacional A', true, $1, $2) RETURNING id`,
      [tenantAId, ambienteAId],
    );
    pontoEntregaAId = pontoEntrega[0].id;

    const clienteResponse = await request(app.getHttpServer())
      .post('/clientes')
      .send({
        nome: 'Cliente Global Boundary',
        cpf,
        email: 'privado@example.test',
        celular: '11999999999',
      });
    expect(clienteResponse.status).toBe(201);
    clienteGlobalId = clienteResponse.body.id;

    await dataSource.query(
      `UPDATE clientes SET tenant_id = NULL, ambiente_id = $2, ponto_entrega_id = $3 WHERE id = $1`,
      [clienteGlobalId, ambienteAId, pontoEntregaAId],
    );
  }, 60000);

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      if (clienteGlobalId) {
        await dataSource
          .query('DELETE FROM clientes WHERE id = $1', [clienteGlobalId])
          .catch(() => {});
      }
      for (const clienteId of rejectedQuickClientIds) {
        await dataSource
          .query('DELETE FROM clientes WHERE id = $1', [clienteId])
          .catch(() => {});
      }
      if (pontoEntregaAId) {
        await dataSource
          .query('DELETE FROM pontos_entrega WHERE id = $1', [pontoEntregaAId])
          .catch(() => {});
      }
      if (ambienteAId) {
        await dataSource
          .query('DELETE FROM ambientes WHERE id = $1', [ambienteAId])
          .catch(() => {});
      }
      if (tenantAId) {
        await dataSource
          .query('DELETE FROM tenants WHERE id = $1', [tenantAId])
          .catch(() => {});
      }
      if (tenantBId) {
        await dataSource
          .query('DELETE FROM tenants WHERE id = $1', [tenantBId])
          .catch(() => {});
      }
    }
    if (app) await app.close();
  }, 30000);

  function expectPublicIdentity(
    body: Record<string, unknown>,
    expected: { id: string; nome: string; cpf: string },
  ) {
    expect(Object.keys(body).sort()).toEqual(['cpf', 'id', 'nome']);
    expect(body).toEqual(expected);
    expect(body).not.toHaveProperty('email');
    expect(body).not.toHaveProperty('celular');
    expect(body).not.toHaveProperty('tenantId');
    expect(body).not.toHaveProperty('ambienteId');
    expect(body).not.toHaveProperty('pontoEntregaId');
    expect(body).not.toHaveProperty('tenant');
    expect(body).not.toHaveProperty('ambiente');
    expect(body).not.toHaveProperty('pontoEntrega');
    expect(body).not.toHaveProperty('comandas');
  }

  async function expectQuickClientOperationalFieldsRejected(
    payload: Record<string, unknown>,
    headers?: Record<string, string>,
  ) {
    const cpf = payload.cpf as string;
    let response = request(app.getHttpServer())
      .post('/clientes/rapido')
      .send(payload);
    for (const [name, value] of Object.entries(headers || {})) {
      response = response.set(name, value);
    }

    const result = await response;
    if (result.status === 201 && result.body?.id) {
      rejectedQuickClientIds.push(result.body.id);
    }

    expect(result.status).toBe(400);
    expect(result.body).toEqual(
      expect.objectContaining({ statusCode: 400 }),
    );

    const persisted = await dataSource.query(
      'SELECT id FROM clientes WHERE cpf = $1',
      [cpf],
    );
    expect(persisted).toHaveLength(0);
  }

  it('GET por CPF mantém identidade global, mas não expõe estado operacional', async () => {
    const response = await request(app.getHttpServer())
      .get(`/clientes/by-cpf?cpf=${cpf}`)
      .send();

    expect(response.status).toBe(200);
    expectPublicIdentity(response.body, {
      id: clienteGlobalId,
      nome: 'Cliente Global Boundary',
      cpf,
    });
  });

  it('GET no contexto do Tenant B retorna a mesma identidade mínima sem dados do Tenant A', async () => {
    const response = await request(app.getHttpServer())
      .get(`/clientes/by-cpf?cpf=${cpf}`)
      .set('x-tenant-id', tenantBId)
      .send();

    expect(response.status).toBe(200);
    expectPublicIdentity(response.body, {
      id: clienteGlobalId,
      nome: 'Cliente Global Boundary',
      cpf,
    });
    expect(response.body).not.toHaveProperty('tenantId', tenantAId);
    expect(response.body).not.toHaveProperty('ambienteId', ambienteAId);
    expect(response.body).not.toHaveProperty('pontoEntregaId', pontoEntregaAId);
  });

  it('POST /clientes/rapido para CPF existente não reabre o bypass da entidade completa', async () => {
    const response = await request(app.getHttpServer())
      .post('/clientes/rapido')
      .send({ nome: 'Nome ignorado', cpf })
      .set('x-tenant-id', tenantBId);

    expect(response.status).toBe(201);
    expectPublicIdentity(response.body, {
      id: clienteGlobalId,
      nome: 'Cliente Global Boundary',
      cpf,
    });
  });

  it('POST /clientes/rapido para novo cliente usa a mesma projeção mínima', async () => {
    const response = await request(app.getHttpServer())
      .post('/clientes/rapido')
      .send({ nome: 'Cliente Rápido Boundary' });
    const rapidoClienteId =
      response.status === 201 ? response.body.id : undefined;

    expect(response.status).toBe(201);
    expect(Object.keys(response.body).sort()).toEqual(['cpf', 'id', 'nome']);
    expect(response.body.nome).toBe('Cliente Rápido Boundary');
    expect(response.body.cpf).toMatch(/^999/);
    if (rapidoClienteId) {
      await dataSource.query('DELETE FROM clientes WHERE id = $1', [
        rapidoClienteId,
      ]);
    }
  });

  it('rejeita ambienteId válido sem contexto de tenant antes de persistir', async () => {
    await expectQuickClientOperationalFieldsRejected({
      nome: 'Cliente Ambiente Extra',
      cpf: generateTestCpf(),
      ambienteId: ambienteAId,
    });
  });

  it('rejeita pontoEntregaId real de Tenant A no contexto do Tenant B', async () => {
    await expectQuickClientOperationalFieldsRejected(
      {
        nome: 'Cliente Ponto Extra',
        cpf: generateTestCpf(),
        pontoEntregaId: pontoEntregaAId,
      },
      { 'x-tenant-id': tenantBId },
    );
  });

  it('rejeita ambos os campos operacionais reais no contexto do Tenant B', async () => {
    await expectQuickClientOperationalFieldsRejected(
      {
        nome: 'Cliente Campos Extras',
        cpf: generateTestCpf(),
        ambienteId: ambienteAId,
        pontoEntregaId: pontoEntregaAId,
      },
      { 'x-tenant-id': tenantBId },
    );
  });

  it('POST /clientes para nova identidade retorna a mesma projeção mínima', async () => {
    const newCpf = '15350946056';
    const response = await request(app.getHttpServer()).post('/clientes').send({
      nome: 'Cliente Novo Boundary',
      cpf: newCpf,
      email: 'novo-privado@example.test',
      celular: '11888888888',
    });
    const novoClienteId =
      response.status === 201 ? response.body.id : undefined;

    expect(response.status).toBe(201);
    expectPublicIdentity(response.body, {
      id: response.body.id,
      nome: 'Cliente Novo Boundary',
      cpf: newCpf,
    });
    if (novoClienteId) {
      await dataSource.query('DELETE FROM clientes WHERE id = $1', [
        novoClienteId,
      ]);
    }
  });

  it('CPF inexistente preserva 404 sem payload de cliente', async () => {
    const response = await request(app.getHttpServer())
      .get('/clientes/by-cpf?cpf=00000000000')
      .send();

    expect(response.status).toBe(404);
    expect(response.body).not.toHaveProperty('email');
    expect(response.body).not.toHaveProperty('celular');
    expect(response.body).not.toHaveProperty('tenantId');
  });
});
