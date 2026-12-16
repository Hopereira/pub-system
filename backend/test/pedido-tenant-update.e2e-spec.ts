import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { PedidoStatus } from '../src/modulos/pedido/enums/pedido-status.enum';
import { PedidosGateway } from '../src/modulos/pedido/pedidos.gateway';
import { assertSafeTestDatabase } from './helpers/assert-safe-test-database';

const TEST_PASSWORD = 'Op33-Pedido-E2E-Test@123';
const TEST_DATABASE = 'pub_system_test';

interface PedidoResponse {
  id: string;
  itens: Array<{ id: string }>;
}

describe('Pedido item status tenant isolation (PostgreSQL E2E)', () => {
  const suffix = randomUUID().replace(/-/g, '');
  const tenantSlugs = [`op33-pedido-a-${suffix}`, `op33-pedido-b-${suffix}`];
  const tenantIds: string[] = [];
  const emails = [`admin-a-${suffix}@op33.test`, `admin-b-${suffix}@op33.test`];

  let app: INestApplication;
  let dataSource: DataSource;
  let tokenA: string;
  let tokenB: string;
  let tenantAId: string;
  let tenantBId: string;
  let pedidoAId: string;
  let pedidoBId: string;
  let itemAId: string;
  let itemBId: string;
  let mismatchedItemId: string;
  let socketA: Socket | undefined;
  let socketB: Socket | undefined;
  const eventsA: Array<{ id: string }> = [];
  const eventsB: Array<{ id: string }> = [];

  beforeAll(async () => {
    // AppModule E2E initializes a real DataSource. Fail closed unless this is
    // the dedicated CI/test database; never use a fallback/default database.
    assertSafeTestDatabase({
      nodeEnv: process.env.NODE_ENV,
      host: process.env.DB_HOST,
      database: process.env.DB_DATABASE,
      databaseUrl: process.env.DATABASE_URL,
      allowedHosts: ['localhost', '127.0.0.1'],
    });
    if (process.env.DB_DATABASE !== TEST_DATABASE) {
      throw new Error(`This E2E suite only allows ${TEST_DATABASE}.`);
    }
    if (process.env.RLS_ENABLED?.toLowerCase() === 'true') {
      throw new Error('This synthetic legacy-association E2E requires the CI app-level tenant mode.');
    }

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    tenantAId = await createTenant(tenantSlugs[0], 'OP33 Pedido A');
    tenantBId = await createTenant(tenantSlugs[1], 'OP33 Pedido B');
    await createAdmin(emails[0], tenantAId);
    await createAdmin(emails[1], tenantBId);
    tokenA = await login(emails[0], tenantAId);
    tokenB = await login(emails[1], tenantBId);

    const ambienteAId = await createAmbiente(tenantAId, 'Cozinha A');
    const ambienteBId = await createAmbiente(tenantBId, 'Cozinha B');
    const mesaAId = await createMesa(tenantAId, ambienteAId, 1);
    const mesaBId = await createMesa(tenantBId, ambienteBId, 1);
    const produtoAId = await createProduto(tenantAId, ambienteAId, 'Produto A');
    const produtoBId = await createProduto(tenantBId, ambienteBId, 'Produto B');

    const comandaAId = await createComanda(tokenA, tenantAId, mesaAId);
    const comandaBId = await createComanda(tokenB, tenantBId, mesaBId);
    const pedidoA = await createPedido(tokenA, comandaAId, produtoAId);
    const pedidoB = await createPedido(tokenB, comandaBId, produtoBId, 2);
    pedidoAId = pedidoA.id;
    pedidoBId = pedidoB.id;
    itemAId = pedidoA.itens[0].id;
    itemBId = pedidoB.itens[0].id;
    mismatchedItemId = pedidoB.itens[1].id;

    // Reproduce a legacy cross-tenant item→parent association: the item row
    // belongs to A while its Pedido belongs to B. The fixture is synthetic and
    // is cleaned by this suite; it exercises the FK gap the service must guard.
    await dataSource.query(
      'UPDATE itens_pedido SET tenant_id = $1 WHERE id = $2',
      [tenantAId, mismatchedItemId],
    );

    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address() as AddressInfo;
    const socketUrl = `http://127.0.0.1:${address.port}`;
    socketA = await connectTenantSocket(socketUrl, tokenA);
    socketB = await connectTenantSocket(socketUrl, tokenB);
    socketA.on('status_atualizado', (event) => eventsA.push(event));
    socketB.on('status_atualizado', (event) => eventsB.push(event));

    const gateway = app.get(PedidosGateway);
    // Socket.IO emits the client-side `connect` event before Nest finishes the
    // async post-connect room join. Wait on the server-side membership barrier
    // so this tenant isolation assertion does not race the authorization path.
    await waitUntilAsync(async () => {
      const [socketsA, socketsB] = await Promise.all([
        gateway.server.in(`tenant_${tenantAId}`).fetchSockets(),
        gateway.server.in(`tenant_${tenantBId}`).fetchSockets(),
      ]);
      return socketsA.some((socket) => socket.id === socketA?.id)
        && socketsB.some((socket) => socket.id === socketB?.id);
    });
    const roomA = await gateway.server.in(`tenant_${tenantAId}`).fetchSockets();
    const roomB = await gateway.server.in(`tenant_${tenantBId}`).fetchSockets();
    expect(roomA.map((socket) => socket.id)).toContain(socketA.id);
    expect(roomA.map((socket) => socket.id)).not.toContain(socketB.id);
    expect(roomB.map((socket) => socket.id)).toContain(socketB.id);
    expect(roomB.map((socket) => socket.id)).not.toContain(socketA.id);
  }, 60000);

  afterAll(async () => {
    socketA?.disconnect();
    socketB?.disconnect();
    if (dataSource?.isInitialized && tenantIds.length > 0) {
      await cleanupSyntheticRows();
    }
    if (app) await app.close();
  }, 30000);

  it('updates A, rejects A→B and malformed A-item→B-Pedido, preserves B, and emits only to A room', async () => {
    const updateA = await request(app.getHttpServer())
      .patch(`/pedidos/item/${itemAId}/status`)
      .set('Authorization', `Bearer ${tokenA}`)
      .set('x-tenant-id', tenantAId)
      .send({ status: PedidoStatus.EM_PREPARO });

    expect(updateA.status).toBe(200);
    expect(updateA.body.status).toBe(PedidoStatus.EM_PREPARO);
    await waitUntil(() => eventsA.some((event) => event.id === pedidoAId));
    await pause(150);
    expect(eventsA.some((event) => event.id === pedidoAId)).toBe(true);
    expect(eventsB).toHaveLength(0);

    const eventCounts = { a: eventsA.length, b: eventsB.length };
    const foreignItemUpdate = await request(app.getHttpServer())
      .patch(`/pedidos/item/${itemBId}/status`)
      .set('Authorization', `Bearer ${tokenA}`)
      .set('x-tenant-id', tenantAId)
      .send({ status: PedidoStatus.EM_PREPARO });

    expect(foreignItemUpdate.status).toBe(404);
    expect(await readItem(itemBId)).toMatchObject({
      tenant_id: tenantBId,
      status: PedidoStatus.FEITO,
      pedido_tenant_id: tenantBId,
    });

    const mismatchedParentUpdate = await request(app.getHttpServer())
      .patch(`/pedidos/item/${mismatchedItemId}/status`)
      .set('Authorization', `Bearer ${tokenA}`)
      .set('x-tenant-id', tenantAId)
      .send({ status: PedidoStatus.EM_PREPARO });

    expect(mismatchedParentUpdate.status).toBe(404);
    expect(await readItem(mismatchedItemId)).toMatchObject({
      tenant_id: tenantAId,
      status: PedidoStatus.FEITO,
      pedido_tenant_id: tenantBId,
    });
    expect(await readPedidoStatus(pedidoBId)).toBe(PedidoStatus.FEITO);
    await pause(150);
    expect(eventsA).toHaveLength(eventCounts.a);
    expect(eventsB).toHaveLength(eventCounts.b);
  }, 30000);

  async function createTenant(slug: string, nome: string): Promise<string> {
    const rows = await dataSource.query(
      `INSERT INTO tenants (nome, slug, plano, status)
       VALUES ($1, $2, 'PRO', 'ATIVO') RETURNING id`,
      [nome, slug],
    );
    tenantIds.push(rows[0].id);
    return rows[0].id;
  }

  async function createAdmin(email: string, tenantId: string): Promise<void> {
    const passwordHash = await bcrypt.hash(TEST_PASSWORD, 10);
    const rows = await dataSource.query(
      `INSERT INTO funcionarios (nome, email, senha, cargo, status, tenant_id)
       VALUES ($1, $2, $3, 'ADMIN', 'ATIVO', $4) RETURNING id`,
      [`OP33 ${email}`, email, passwordHash, tenantId],
    );
    expect(rows[0].id).toBeDefined();
  }

  async function login(email: string, tenantId: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-tenant-id', tenantId)
      .send({ email, senha: TEST_PASSWORD });
    if (![200, 201].includes(response.status)) {
      throw new Error(`Synthetic E2E login failed with HTTP ${response.status}.`);
    }
    return response.body.access_token;
  }

  async function createAmbiente(tenantId: string, nome: string): Promise<string> {
    const rows = await dataSource.query(
      'INSERT INTO ambientes (nome, tenant_id) VALUES ($1, $2) RETURNING id',
      [`${nome} ${suffix}`, tenantId],
    );
    return rows[0].id;
  }

  async function createMesa(tenantId: string, ambienteId: string, numero: number): Promise<string> {
    const rows = await dataSource.query(
      `INSERT INTO mesas (numero, status, tenant_id, ambiente_id)
       VALUES ($1, 'LIVRE', $2, $3) RETURNING id`,
      [numero, tenantId, ambienteId],
    );
    return rows[0].id;
  }

  async function createProduto(tenantId: string, ambienteId: string, nome: string): Promise<string> {
    const rows = await dataSource.query(
      `INSERT INTO produtos (nome, preco, categoria, ativo, tenant_id, "ambienteId")
       VALUES ($1, 12.50, 'E2E', true, $2, $3) RETURNING id`,
      [`${nome} ${suffix}`, tenantId, ambienteId],
    );
    return rows[0].id;
  }

  async function createComanda(token: string, tenantId: string, mesaId: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/comandas')
      .set('Authorization', `Bearer ${token}`)
      .set('x-tenant-id', tenantId)
      .send({ mesaId });
    if (response.status !== 201) {
      throw new Error(`Synthetic E2E comanda creation failed with HTTP ${response.status}.`);
    }
    return response.body.id;
  }

  async function createPedido(
    token: string,
    comandaId: string,
    produtoId: string,
    itemCount = 1,
  ): Promise<PedidoResponse> {
    const response = await request(app.getHttpServer())
      .post('/pedidos')
      .set('Authorization', `Bearer ${token}`)
      .send({
        comandaId,
        itens: Array.from({ length: itemCount }, () => ({ produtoId, quantidade: 1 })),
      });
    if (response.status !== 201) {
      throw new Error(`Synthetic E2E pedido creation failed with HTTP ${response.status}.`);
    }
    return response.body;
  }

  async function readItem(itemId: string): Promise<{
    tenant_id: string;
    status: string;
    pedido_tenant_id: string;
  }> {
    const rows = await dataSource.query(
      `SELECT item.tenant_id, item.status, pedido.tenant_id AS pedido_tenant_id
       FROM itens_pedido item JOIN pedidos pedido ON pedido.id = item."pedidoId"
       WHERE item.id = $1`,
      [itemId],
    );
    return rows[0] as {
      tenant_id: string;
      status: string;
      pedido_tenant_id: string;
    };
  }

  async function readPedidoStatus(pedidoId: string): Promise<string> {
    const rows = await dataSource.query('SELECT status FROM pedidos WHERE id = $1', [pedidoId]);
    return rows[0]?.status;
  }

  async function cleanupSyntheticRows(): Promise<void> {
    const ids = tenantIds;
    await dataSource.query(
      `DELETE FROM retiradas_itens WHERE item_pedido_id IN
       (SELECT id FROM itens_pedido WHERE "pedidoId" IN
         (SELECT id FROM pedidos WHERE tenant_id = ANY($1::uuid[])))`,
      [ids],
    );
    await dataSource.query(
      `DELETE FROM itens_pedido WHERE tenant_id = ANY($1::uuid[]) OR "pedidoId" IN
       (SELECT id FROM pedidos WHERE tenant_id = ANY($1::uuid[]))`,
      [ids],
    );
    await dataSource.query('DELETE FROM pedidos WHERE tenant_id = ANY($1::uuid[])', [ids]);
    await dataSource.query('DELETE FROM comandas WHERE tenant_id = ANY($1::uuid[])', [ids]);
    await dataSource.query('DELETE FROM produtos WHERE tenant_id = ANY($1::uuid[])', [ids]);
    await dataSource.query('DELETE FROM mesas WHERE tenant_id = ANY($1::uuid[])', [ids]);
    await dataSource.query('DELETE FROM ambientes WHERE tenant_id = ANY($1::uuid[])', [ids]);
    await dataSource.query('DELETE FROM funcionarios WHERE tenant_id = ANY($1::uuid[])', [ids]);
    await dataSource.query(
      'DELETE FROM tenants WHERE id = ANY($1::uuid[]) OR slug = ANY($2::text[])',
      [ids, tenantSlugs],
    );
  }
});

async function connectTenantSocket(url: string, token: string): Promise<Socket> {
  const socket = io(url, {
    auth: { token },
    forceNew: true,
    reconnection: false,
    transports: ['websocket'],
  });
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Synthetic Socket.IO client connection timed out.')), 5000);
    socket.once('connect', () => {
      clearTimeout(timeout);
      resolve();
    });
    socket.once('connect_error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
  return socket;
}

async function waitUntil(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!condition() && Date.now() < deadline) {
    await pause(20);
  }
  expect(condition()).toBe(true);
}

async function waitUntilAsync(condition: () => Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (await condition()) return;
    await pause(20);
  }
  expect(await condition()).toBe(true);
}

function pause(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
