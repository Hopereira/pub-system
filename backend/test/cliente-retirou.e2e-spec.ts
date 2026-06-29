import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { DataSource } from 'typeorm';
import { PedidoStatus } from '../src/modulos/pedido/enums/pedido-status.enum';
import * as bcrypt from 'bcrypt';
import { seedSuperAdmin } from './setup/seed-super-admin';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'substitua-por-um-segredo-forte-e-aleatorio-em-producao';
process.env.DB_HOST = process.env.DB_HOST || 'localhost';
process.env.DB_PORT = process.env.DB_PORT || '5432';
process.env.DB_USER = process.env.DB_USER || 'postgres';
process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'admin';
process.env.DB_DATABASE = process.env.DB_DATABASE || 'pub_system_db';
process.env.FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3001';

const SUPER_ADMIN_EMAIL = process.env.CI_ADMIN_EMAIL || 'admin@admin.com';
const SUPER_ADMIN_PASSWORD = process.env.CI_ADMIN_PASSWORD || 'admin123';
const TEST_PASSWORD = 'Test@123';

const tenantSlug = 'cliente-retirou-e2e';

/**
 * E2E — Fluxos B e C: Cliente Retirou no Ambiente de Preparo (Sprint 3.9.1)
 *
 * Fluxo A (garçom tradicional — testado em posse-entrega.e2e-spec.ts):
 *   PRONTO → RETIRADO → ENTREGUE (garcomEntregaId = garcomId)
 *
 * Fluxo B (garçom deixa no ambiente, qualquer papel confirma retirada):
 *   PRONTO → RETIRADO → DEIXADO_NO_AMBIENTE → ENTREGUE
 *   - Executor GARCOM: garcomEntregaId gravado
 *   - Executor BARTENDER: garcomEntregaId NULL (sem contaminação)
 *
 * Fluxo C (confirmação direta — balcão/cozinha):
 *   PRONTO → ENTREGUE (sem passar por RETIRADO)
 *   - Executor COZINHEIRO: garcomEntregaId NULL
 *   - Executor ADMIN: garcomEntregaId NULL
 *
 * Casos de erro:
 *   E1 — status inválido (EM_PREPARO) → 400
 *   E2 — GARCOM diferente viola posse no Fluxo B → 400
 *
 * Casos de ranking:
 *   R1 — ranking endpoint retorna 200 após confirmações por BARTENDER/COZINHEIRO
 *   R2 — garcomEntregaId permanece NULL no banco para não-GARCOM
 */
describe('Fluxo Cliente Retirou no Ambiente de Preparo (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  let testTenantId: string;
  let ambienteId: string;
  let mesaId: string;
  let produtoId: string;

  let adminId: string;
  let garcomId: string;
  let garcom2Id: string;
  let bartenderId: string;
  let cozinheiroId: string;

  let adminToken: string;
  let garcomToken: string;
  let garcom2Token: string;
  let bartenderToken: string;
  let cozinheiroToken: string;

  let comandaId: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    await app.init();

    dataSource = moduleFixture.get<DataSource>(DataSource);
    await seedSuperAdmin(dataSource, SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD);
    await cleanupTestData();

    const tenantRes = await dataSource.query(
      `INSERT INTO tenants (nome, slug, plano, status) VALUES ('Cliente Retirou E2E', $1, 'PRO', 'ATIVO') RETURNING id`,
      [tenantSlug],
    );
    testTenantId = tenantRes[0].id;

    const ambRes = await dataSource.query(
      `INSERT INTO ambientes (nome, tenant_id) VALUES ('Bar CR E2E', $1) RETURNING id`,
      [testTenantId],
    );
    ambienteId = ambRes[0].id;

    const mesaRes = await dataSource.query(
      `INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES (491, 'LIVRE', $1, $2) RETURNING id`,
      [testTenantId, ambienteId],
    );
    mesaId = mesaRes[0].id;

    const prodRes = await dataSource.query(
      `INSERT INTO produtos (nome, preco, categoria, ativo, tenant_id, "ambienteId") VALUES ('Produto CR E2E', 18.00, 'Bebidas', true, $1, $2) RETURNING id`,
      [testTenantId, ambienteId],
    );
    produtoId = prodRes[0].id;

    adminId      = await createTestUser('admin-cr@e2e.com',      'ADMIN',      testTenantId);
    garcomId     = await createTestUser('garcom-cr@e2e.com',     'GARCOM',     testTenantId);
    garcom2Id    = await createTestUser('garcom2-cr@e2e.com',    'GARCOM',     testTenantId);
    bartenderId  = await createTestUser('bartender-cr@e2e.com',  'BARTENDER',  testTenantId);
    cozinheiroId = await createTestUser('cozinheiro-cr@e2e.com', 'COZINHEIRO', testTenantId);

    adminToken      = await loginAs('admin-cr@e2e.com',      testTenantId);
    garcomToken     = await loginAs('garcom-cr@e2e.com',     testTenantId);
    garcom2Token    = await loginAs('garcom2-cr@e2e.com',    testTenantId);
    bartenderToken  = await loginAs('bartender-cr@e2e.com',  testTenantId);
    cozinheiroToken = await loginAs('cozinheiro-cr@e2e.com', testTenantId);

    // Comanda base
    const cmdRes = await request(app.getHttpServer())
      .post('/comandas')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-tenant-id', testTenantId)
      .send({ mesaId });
    comandaId = cmdRes.body.id;

    // Turnos para todos os operacionais
    for (const [token, id] of [
      [garcomToken, garcomId],
      [garcom2Token, garcom2Id],
      [bartenderToken, bartenderId],
      [cozinheiroToken, cozinheiroId],
    ] as [string, string][]) {
      await request(app.getHttpServer())
        .post('/turnos/check-in')
        .set('Authorization', `Bearer ${token}`)
        .send({ funcionarioId: id });
    }
  }, 90000);

  afterAll(async () => {
    await cleanupTestData();
    if (app) await app.close();
  }, 30000);

  async function cleanupTestData() {
    try {
      await dataSource.query(`DELETE FROM retiradas_itens WHERE item_pedido_id IN (SELECT id FROM itens_pedido WHERE "pedidoId" IN (SELECT id FROM pedidos WHERE tenant_id = $1))`, [testTenantId]).catch(() => {});
      await dataSource.query(`DELETE FROM itens_pedido WHERE tenant_id = $1`, [testTenantId]).catch(() => {});
      await dataSource.query(`DELETE FROM pedidos WHERE tenant_id = $1`, [testTenantId]).catch(() => {});
      await dataSource.query(`DELETE FROM comandas WHERE tenant_id = $1`, [testTenantId]).catch(() => {});
      await dataSource.query(`DELETE FROM turnos_funcionario WHERE tenant_id = $1`, [testTenantId]).catch(() => {});
      await dataSource.query(`DELETE FROM produtos WHERE tenant_id = $1`, [testTenantId]).catch(() => {});
      await dataSource.query(`DELETE FROM mesas WHERE tenant_id = $1`, [testTenantId]).catch(() => {});
      await dataSource.query(`DELETE FROM ambientes WHERE tenant_id = $1`, [testTenantId]).catch(() => {});
      await dataSource.query(`DELETE FROM funcionarios WHERE tenant_id = $1`, [testTenantId]).catch(() => {});
      await dataSource.query(`DELETE FROM tenants WHERE slug = $1`, [tenantSlug]).catch(() => {});
    } catch { /* ignorar */ }
  }

  async function createTestUser(email: string, cargo: string, tenantId: string): Promise<string> {
    const senhaHash = await bcrypt.hash(TEST_PASSWORD, 10);
    const result = await dataSource.query(
      `INSERT INTO funcionarios (nome, email, senha, cargo, status, tenant_id) VALUES ($1, $2, $3, $4, 'ATIVO', $5) RETURNING id`,
      [`Test ${cargo}`, email, senhaHash, cargo, tenantId],
    );
    return result[0].id;
  }

  async function loginAs(email: string, tenantId: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-tenant-id', tenantId)
      .send({ email, senha: TEST_PASSWORD });
    if (res.status !== 200 && res.status !== 201) {
      throw new Error(`Login falhou para ${email}: ${res.status} ${JSON.stringify(res.body)}`);
    }
    return res.body.access_token;
  }

  async function criarItemPronto(): Promise<string> {
    const pedRes = await request(app.getHttpServer())
      .post('/pedidos')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-tenant-id', testTenantId)
      .send({ comandaId, itens: [{ produtoId, quantidade: 1 }] });

    expect(pedRes.status).toBe(201);
    const itemId = pedRes.body.itens[0].id;

    await request(app.getHttpServer())
      .patch(`/pedidos/item/${itemId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-tenant-id', testTenantId)
      .send({ status: PedidoStatus.EM_PREPARO });

    await request(app.getHttpServer())
      .patch(`/pedidos/item/${itemId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-tenant-id', testTenantId)
      .send({ status: PedidoStatus.PRONTO });

    return itemId;
  }

  async function avancarParaDeixadoNoAmbiente(itemId: string): Promise<void> {
    await request(app.getHttpServer())
      .patch(`/pedidos/item/${itemId}/retirar`)
      .set('Authorization', `Bearer ${garcomToken}`)
      .set('x-tenant-id', testTenantId)
      .send({});

    await request(app.getHttpServer())
      .patch(`/pedidos/item/${itemId}/deixar-no-ambiente`)
      .set('Authorization', `Bearer ${garcomToken}`)
      .set('x-tenant-id', testTenantId)
      .send({ motivo: 'Cliente não estava' });
  }

  // ─── Fluxo A: GARCOM confirma retirada de item DEIXADO_NO_AMBIENTE ─────────
  describe('Fluxo A — GARCOM confirma cliente-retirou (DEIXADO_NO_AMBIENTE → ENTREGUE)', () => {
    let itemId: string;

    it('setup: cria item em PRONTO e avança para DEIXADO_NO_AMBIENTE', async () => {
      itemId = await criarItemPronto();
      await avancarParaDeixadoNoAmbiente(itemId);

      const rows = await dataSource.query(
        `SELECT status, deixado_por_garcom_id FROM itens_pedido WHERE id = $1`,
        [itemId],
      );
      expect(rows[0].status).toBe(PedidoStatus.DEIXADO_NO_AMBIENTE);
      expect(rows[0].deixado_por_garcom_id).toBe(garcomId);
    });

    it('GARCOM (mesmo que deixou) confirma cliente retirou → 200', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemId}/cliente-retirou`)
        .set('Authorization', `Bearer ${garcomToken}`)
        .set('x-tenant-id', testTenantId)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(PedidoStatus.ENTREGUE);
    });

    it('garcomEntregaId = garcomId (Fluxo A preserva autoria)', async () => {
      const rows = await dataSource.query(
        `SELECT garcom_entrega_id, status FROM itens_pedido WHERE id = $1`,
        [itemId],
      );
      expect(rows[0].status).toBe(PedidoStatus.ENTREGUE);
      expect(rows[0].garcom_entrega_id).toBe(garcomId);
    });
  });

  // ─── Fluxo B: BARTENDER confirma retirada de item DEIXADO_NO_AMBIENTE ──────
  describe('Fluxo B — BARTENDER confirma cliente-retirou (garcomEntregaId deve ser NULL)', () => {
    let itemId: string;

    it('setup: cria item e avança para DEIXADO_NO_AMBIENTE via garçom', async () => {
      itemId = await criarItemPronto();
      await avancarParaDeixadoNoAmbiente(itemId);
    });

    it('BARTENDER confirma cliente retirou → 200', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemId}/cliente-retirou`)
        .set('Authorization', `Bearer ${bartenderToken}`)
        .set('x-tenant-id', testTenantId)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(PedidoStatus.ENTREGUE);
    });

    it('garcomEntregaId permanece NULL (sem contaminação do ranking)', async () => {
      const rows = await dataSource.query(
        `SELECT garcom_entrega_id, status FROM itens_pedido WHERE id = $1`,
        [itemId],
      );
      expect(rows[0].status).toBe(PedidoStatus.ENTREGUE);
      expect(rows[0].garcom_entrega_id).toBeNull();
    });
  });

  // ─── Fluxo C: COZINHEIRO confirma PRONTO → ENTREGUE direto ─────────────────
  describe('Fluxo C — COZINHEIRO confirma cliente-retirou (PRONTO → ENTREGUE direto)', () => {
    let itemId: string;

    it('setup: cria item em PRONTO (sem retirar)', async () => {
      itemId = await criarItemPronto();

      const rows = await dataSource.query(
        `SELECT status FROM itens_pedido WHERE id = $1`,
        [itemId],
      );
      expect(rows[0].status).toBe(PedidoStatus.PRONTO);
    });

    it('COZINHEIRO confirma cliente retirou direto de PRONTO → 200', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemId}/cliente-retirou`)
        .set('Authorization', `Bearer ${cozinheiroToken}`)
        .set('x-tenant-id', testTenantId)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(PedidoStatus.ENTREGUE);
    });

    it('garcomEntregaId permanece NULL e status é ENTREGUE', async () => {
      const rows = await dataSource.query(
        `SELECT garcom_entrega_id, status, entregue_em FROM itens_pedido WHERE id = $1`,
        [itemId],
      );
      expect(rows[0].status).toBe(PedidoStatus.ENTREGUE);
      expect(rows[0].garcom_entrega_id).toBeNull();
      expect(rows[0].entregue_em).not.toBeNull();
    });
  });

  // ─── Fluxo C: ADMIN confirma PRONTO → ENTREGUE (balcão) ────────────────────
  describe('Fluxo C — ADMIN confirma cliente-retirou no balcão (PRONTO → ENTREGUE)', () => {
    let itemId: string;

    it('setup: cria item em PRONTO', async () => {
      itemId = await criarItemPronto();
    });

    it('ADMIN confirma cliente retirou direto de PRONTO → 200', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemId}/cliente-retirou`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-tenant-id', testTenantId)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(PedidoStatus.ENTREGUE);
    });

    it('garcomEntregaId NULL para ADMIN (ADMIN não é GARCOM)', async () => {
      const rows = await dataSource.query(
        `SELECT garcom_entrega_id FROM itens_pedido WHERE id = $1`,
        [itemId],
      );
      expect(rows[0].garcom_entrega_id).toBeNull();
    });
  });

  // ─── Erro E1: status inválido para cliente-retirou ─────────────────────────
  describe('Erro E1 — status EM_PREPARO bloqueia cliente-retirou → 400', () => {
    let itemId: string;

    it('setup: item em EM_PREPARO', async () => {
      const pedRes = await request(app.getHttpServer())
        .post('/pedidos')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-tenant-id', testTenantId)
        .send({ comandaId, itens: [{ produtoId, quantidade: 1 }] });

      itemId = pedRes.body.itens[0].id;

      await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-tenant-id', testTenantId)
        .send({ status: PedidoStatus.EM_PREPARO });
    });

    it('retorna 400 para item em EM_PREPARO', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemId}/cliente-retirou`)
        .set('Authorization', `Bearer ${bartenderToken}`)
        .set('x-tenant-id', testTenantId)
        .send({});

      expect(res.status).toBe(400);
    });
  });

  // ─── Erro E2: posse GARCOM diferente no Fluxo B ────────────────────────────
  describe('Erro E2 — GARCOM diferente viola posse no Fluxo B → 400', () => {
    let itemId: string;

    it('setup: garcom1 deixa item no ambiente', async () => {
      itemId = await criarItemPronto();
      await avancarParaDeixadoNoAmbiente(itemId);
    });

    it('garcom2 tenta confirmar cliente-retirou do item de garcom1 → 400', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemId}/cliente-retirou`)
        .set('Authorization', `Bearer ${garcom2Token}`)
        .set('x-tenant-id', testTenantId)
        .send({});

      expect(res.status).toBe(400);
    });

    it('item permanece DEIXADO_NO_AMBIENTE com garcomEntregaId NULL', async () => {
      const rows = await dataSource.query(
        `SELECT status, garcom_entrega_id FROM itens_pedido WHERE id = $1`,
        [itemId],
      );
      expect(rows[0].status).toBe(PedidoStatus.DEIXADO_NO_AMBIENTE);
      expect(rows[0].garcom_entrega_id).toBeNull();
    });
  });

  // ─── Ranking: endpoint não quebra após confirmações por não-GARCOM ──────────
  describe('Ranking R1 — endpoint retorna 200 após entregas por BARTENDER/COZINHEIRO', () => {
    it('GET /analytics/garcons/ranking retorna 200', async () => {
      const res = await request(app.getHttpServer())
        .get('/analytics/garcons/ranking?periodo=hoje')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-tenant-id', testTenantId);

      expect(res.status).toBe(200);
    });

    it('BARTENDER e COZINHEIRO não aparecem no ranking de garçons', async () => {
      const res = await request(app.getHttpServer())
        .get('/analytics/garcons/ranking?periodo=hoje')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-tenant-id', testTenantId);

      expect(res.status).toBe(200);
      const itens: any[] = res.body;
      const ids = itens.map((i: any) => i.garcomId ?? i.id ?? i.funcionarioId);
      expect(ids).not.toContain(bartenderId);
      expect(ids).not.toContain(cozinheiroId);
    });
  });
});
