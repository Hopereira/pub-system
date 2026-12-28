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
  const foreignProductName = `Produto A tentando usar ambiente B ${suffix}`;
  const tenantIds: string[] = [];
  const emails = [`admin-a-${suffix}@op33.test`, `admin-b-${suffix}@op33.test`];

  let app: INestApplication;
  let dataSource: DataSource;
  let tokenA: string;
  let tokenB: string;
  let tenantAId: string;
  let tenantBId: string;
  let ambienteAId: string;
  let ambienteBId: string;
  let mesaAId: string;
  let mesaBId: string;
  let produtoAId: string;
  let produtoBId: string;
  let comandaAId: string;
  let comandaBId: string;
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

    ambienteAId = await createAmbiente(tenantAId, 'Cozinha A');
    ambienteBId = await createAmbiente(tenantBId, 'Cozinha B');
    mesaAId = await createMesa(tenantAId, ambienteAId, 1);
    mesaBId = await createMesa(tenantBId, ambienteBId, 1);
    produtoAId = await createProduto(tenantAId, ambienteAId, 'Produto A');
    produtoBId = await createProduto(tenantBId, ambienteBId, 'Produto B');

    comandaAId = await createComanda(tokenA, tenantAId, mesaAId);
    comandaBId = await createComanda(tokenB, tenantBId, mesaBId);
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

  it('allows A/B own commercial access and rejects A reads/writes against B resources', async () => {
    const violations: string[] = [];
    const recordStatus = (label: string, status: number, accepted: number[]) => {
      if (!accepted.includes(status)) violations.push(`${label}: HTTP ${status}`);
    };

    const ownAReads = await Promise.all([
      getAsTenant(tokenA, tenantAId, `/comandas/${comandaAId}`),
      getAsTenant(tokenA, tenantAId, `/produtos/${produtoAId}`),
      getAsTenant(tokenA, tenantAId, `/pedidos/${pedidoAId}`),
    ]);
    const ownBReads = await Promise.all([
      getAsTenant(tokenB, tenantBId, `/comandas/${comandaBId}`),
      getAsTenant(tokenB, tenantBId, `/produtos/${produtoBId}`),
      getAsTenant(tokenB, tenantBId, `/pedidos/${pedidoBId}`),
    ]);
    const ownReadLabels = [
      'tenant A own comanda read',
      'tenant A own product read',
      'tenant A own order read',
      'tenant B own comanda read',
      'tenant B own product read',
      'tenant B own order read',
    ];
    [...ownAReads, ...ownBReads].forEach((response, index) => {
      recordStatus(ownReadLabels[index], response.status, [200]);
    });
    if (
      JSON.stringify(ownAReads.map((response) => response.body.id)) !==
      JSON.stringify([comandaAId, produtoAId, pedidoAId])
    ) {
      violations.push('tenant A own-resource read returned unexpected IDs');
    }
    if (
      JSON.stringify(ownBReads.map((response) => response.body.id)) !==
      JSON.stringify([comandaBId, produtoBId, pedidoBId])
    ) {
      violations.push('tenant B own-resource read returned unexpected IDs');
    }

    const ownProductCreateA = await createProductAsTenant(
      tokenA,
      tenantAId,
      ambienteAId,
      `Produto A positivo ${suffix}`,
    );
    recordStatus('tenant A own product create', ownProductCreateA.status, [201]);

    const ownProductCreateB = await createProductAsTenant(
      tokenB,
      tenantBId,
      ambienteBId,
      `Produto B positivo ${suffix}`,
    );
    recordStatus('tenant B own product create', ownProductCreateB.status, [201]);

    const bBefore = await readTenantCommercialState(tenantBId, pedidoBId);
    if (bBefore.comanda_mesa_tenant !== tenantBId) {
      violations.push('tenant B baseline comanda is not linked to a tenant B mesa');
    }
    const foreignReads = await Promise.all([
      getAsTenant(tokenA, tenantAId, `/comandas/${comandaBId}`),
      getAsTenant(tokenA, tenantAId, `/produtos/${produtoBId}`),
      getAsTenant(tokenA, tenantAId, `/pedidos/${pedidoBId}`),
    ]);
    const foreignReadLabels = [
      'tenant A foreign comanda read',
      'tenant A foreign product read',
      'tenant A foreign order read',
    ];
    foreignReads.forEach((response, index) => {
      recordStatus(foreignReadLabels[index], response.status, [403, 404]);
    });

    const foreignComandaUpdate = await request(app.getHttpServer())
      .patch(`/comandas/${comandaBId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .set('x-tenant-id', tenantAId)
      .send({ mesaId: mesaAId });
    recordStatus('tenant A foreign comanda update', foreignComandaUpdate.status, [403, 404]);

    const foreignProductCreate = await createProductAsTenant(
      tokenA,
      tenantAId,
      ambienteBId,
      foreignProductName,
    );
    recordStatus('tenant A product create in tenant B environment', foreignProductCreate.status, [403, 404]);

    const foreignOrderCreate = await request(app.getHttpServer())
      .post('/pedidos')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('x-tenant-id', tenantAId)
      .send({ comandaId: comandaBId, itens: [{ produtoId: produtoBId, quantidade: 1 }] });
    recordStatus('tenant A order create in tenant B comanda', foreignOrderCreate.status, [403, 404]);

    const bAfter = await readTenantCommercialState(tenantBId, pedidoBId);
    if (JSON.stringify(bAfter) !== JSON.stringify(bBefore)) {
      violations.push('tenant B commercial state changed after tenant A attempts');
    }
    const bItemAfter = await readItem(itemBId);
    if (
      bItemAfter.tenant_id !== tenantBId ||
      bItemAfter.status !== PedidoStatus.FEITO ||
      bItemAfter.pedido_tenant_id !== tenantBId
    ) {
      violations.push('tenant B order item changed after tenant A attempts');
    }
    if ((await readPedidoStatus(pedidoBId)) !== PedidoStatus.FEITO) {
      violations.push('tenant B order status changed after tenant A attempts');
    }
    expect(violations).toEqual([]);
  }, 30000);

  it('rejects B reads/writes against A resources and keeps A data and WebSocket events isolated', async () => {
    const violations: string[] = [];
    const recordStatus = (label: string, status: number, accepted: number[]) => {
      if (!accepted.includes(status)) violations.push(`${label}: HTTP ${status}`);
    };
    const aBefore = await readTenantCommercialState(tenantAId, pedidoAId);
    const aItemBefore = await readItem(itemAId);
    const eventCounts = { a: eventsA.length, b: eventsB.length };

    const foreignReads = await Promise.all([
      getAsTenant(tokenB, tenantBId, `/comandas/${comandaAId}`),
      getAsTenant(tokenB, tenantBId, `/produtos/${produtoAId}`),
      getAsTenant(tokenB, tenantBId, `/pedidos/${pedidoAId}`),
    ]);
    ['comanda', 'product', 'order'].forEach((resource, index) => {
      recordStatus(`tenant B foreign ${resource} read`, foreignReads[index].status, [403, 404]);
    });

    const foreignComandaUpdate = await request(app.getHttpServer())
      .patch(`/comandas/${comandaAId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .set('x-tenant-id', tenantBId)
      .send({ mesaId: mesaBId });
    recordStatus('tenant B foreign comanda update', foreignComandaUpdate.status, [403, 404]);

    const foreignProductCreate = await createProductAsTenant(
      tokenB, tenantBId, ambienteAId, `Produto B tentando usar ambiente A ${suffix}`,
    );
    recordStatus('tenant B product create in tenant A environment', foreignProductCreate.status, [403, 404]);

    const foreignOrderCreate = await request(app.getHttpServer())
      .post('/pedidos')
      .set('Authorization', `Bearer ${tokenB}`)
      .set('x-tenant-id', tenantBId)
      .send({ comandaId: comandaAId, itens: [{ produtoId: produtoAId, quantidade: 1 }] });
    recordStatus('tenant B order create in tenant A comanda', foreignOrderCreate.status, [403, 404]);

    const foreignItemUpdate = await request(app.getHttpServer())
      .patch(`/pedidos/item/${itemAId}/status`)
      .set('Authorization', `Bearer ${tokenB}`)
      .set('x-tenant-id', tenantBId)
      .send({ status: PedidoStatus.FEITO });
    recordStatus('tenant B foreign item update', foreignItemUpdate.status, [403, 404]);

    if (JSON.stringify(await readTenantCommercialState(tenantAId, pedidoAId)) !== JSON.stringify(aBefore)) {
      violations.push('tenant A commercial state changed after tenant B attempts');
    }
    if (JSON.stringify(await readItem(itemAId)) !== JSON.stringify(aItemBefore)) {
      violations.push('tenant A order item changed after tenant B attempts');
    }
    await pause(150);
    if (eventsA.length !== eventCounts.a || eventsB.length !== eventCounts.b) {
      violations.push('cross-tenant attempt emitted a WebSocket status event');
    }

    const ownBItemUpdate = await request(app.getHttpServer())
      .patch(`/pedidos/item/${itemBId}/status`)
      .set('Authorization', `Bearer ${tokenB}`)
      .set('x-tenant-id', tenantBId)
      .send({ status: PedidoStatus.EM_PREPARO });
    recordStatus('tenant B own item update', ownBItemUpdate.status, [200]);
    if (ownBItemUpdate.status === 200) {
      await waitUntil(() => eventsB.some((event) => event.id === pedidoBId));
      if (eventsA.length !== eventCounts.a) {
        violations.push('tenant B own update emitted a WebSocket status event to A');
      }
    }
    expect(violations).toEqual([]);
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

  function getAsTenant(token: string, tenantId: string, path: string) {
    return request(app.getHttpServer())
      .get(path)
      .set('Authorization', `Bearer ${token}`)
      .set('x-tenant-id', tenantId);
  }

  function createProductAsTenant(token: string, tenantId: string, ambienteId: string, nome: string) {
    return request(app.getHttpServer())
      .post('/produtos')
      .set('Authorization', `Bearer ${token}`)
      .set('x-tenant-id', tenantId)
      .field('nome', nome)
      .field('descricao', 'Fixture sintética de isolamento multi-tenant')
      .field('preco', '12.50')
      .field('categoria', 'E2E')
      .field('ambienteId', ambienteId);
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

  async function readTenantCommercialState(tenantId: string, pedidoId: string) {
    const rows = await dataSource.query(
      `SELECT
         (SELECT COUNT(*) FROM ambientes WHERE tenant_id = $1) AS ambientes,
         (SELECT COUNT(*) FROM mesas WHERE tenant_id = $1) AS mesas,
         (SELECT COUNT(*) FROM produtos WHERE tenant_id = $1) AS produtos,
         (SELECT COUNT(*) FROM comandas WHERE tenant_id = $1) AS comandas,
         (SELECT COUNT(*) FROM pedidos WHERE tenant_id = $1) AS pedidos,
         (SELECT COUNT(*) FROM itens_pedido item JOIN pedidos pedido ON pedido.id = item."pedidoId" WHERE pedido.tenant_id = $1) AS itens,
         (SELECT mesa.tenant_id FROM pedidos pedido JOIN comandas comanda ON comanda.id = pedido."comandaId" JOIN mesas mesa ON mesa.id = comanda."mesaId" WHERE pedido.id = $2 AND pedido.tenant_id = $1 AND comanda.tenant_id = $1) AS comanda_mesa_tenant,
         (SELECT status FROM pedidos WHERE id = $2 AND tenant_id = $1) AS pedido_status,
         (SELECT total FROM pedidos WHERE id = $2 AND tenant_id = $1) AS pedido_total`,
      [tenantId, pedidoId],
    );
    return rows[0];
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
    await dataSource.query(
      'DELETE FROM produtos WHERE tenant_id = ANY($1::uuid[]) OR nome = $2',
      [ids, foreignProductName],
    );
    await dataSource.query('DELETE FROM mesas WHERE tenant_id = ANY($1::uuid[])', [ids]);
    await dataSource.query('DELETE FROM ambientes WHERE tenant_id = ANY($1::uuid[])', [ids]);
    await dataSource.query('DELETE FROM funcionarios WHERE tenant_id = ANY($1::uuid[])', [ids]);
    await dataSource.query(
      'DELETE FROM tenants WHERE id = ANY($1::uuid[]) OR slug = ANY($2::text[])',
      [ids, tenantSlugs],
    );

    const remainingRows = await dataSource.query(
      `SELECT
         (SELECT COUNT(*) FROM tenants WHERE id = ANY($1::uuid[]) OR slug = ANY($2::text[])) AS tenants,
         (SELECT COUNT(*) FROM funcionarios WHERE tenant_id = ANY($1::uuid[])) AS funcionarios,
         (SELECT COUNT(*) FROM ambientes WHERE tenant_id = ANY($1::uuid[])) AS ambientes,
         (SELECT COUNT(*) FROM mesas WHERE tenant_id = ANY($1::uuid[])) AS mesas,
         (SELECT COUNT(*) FROM produtos WHERE tenant_id = ANY($1::uuid[])) AS produtos,
         (SELECT COUNT(*) FROM produtos WHERE nome = $3) AS attempted_foreign_product,
         (SELECT COUNT(*) FROM comandas WHERE tenant_id = ANY($1::uuid[])) AS comandas,
         (SELECT COUNT(*) FROM pedidos WHERE tenant_id = ANY($1::uuid[])) AS pedidos,
         (SELECT COUNT(*) FROM itens_pedido WHERE tenant_id = ANY($1::uuid[])) AS itens`,
      [ids, tenantSlugs, foreignProductName],
    );
    expect(Object.values(remainingRows[0]).every((value) => Number(value) === 0)).toBe(true);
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

function pause(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

