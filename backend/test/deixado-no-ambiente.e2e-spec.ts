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

const tenantSlug = 'deixado-no-ambiente-e2e';

/**
 * E2E — Fluxo DEIXADO_NO_AMBIENTE (Sprint 2.7.6)
 *
 * Regra de negócio (confirmada Sprint 2.7.5):
 *   Garçom retira → Mesmo garçom declara DEIXADO_NO_AMBIENTE
 *   O item PRECISA estar em status RETIRADO antes de chamar deixarNoAmbiente.
 *
 * Valida:
 *   Caso 2 — GARCOM sem turno ativo tenta retirar item → 400
 *
 *   Caso 1 — GARCOM com turno ativo:
 *     1a. retira item (PRONTO → RETIRADO)
 *     1b. declara DEIXADO_NO_AMBIENTE (RETIRADO → DEIXADO_NO_AMBIENTE)
 *     1c. status = DEIXADO_NO_AMBIENTE
 *     1d. ambienteRetiradaId preenchido
 *     1e. deixadoPorGarcomId = garcomId
 *     1f. 2 registros em retiradas_itens (retirada + cliente_nao_encontrado)
 *
 *   Caso 3 — garcomId no body é ignorado: executor vem do JWT (item em RETIRADO)
 *
 *   Caso 4 — Item não RETIRADO recebe 400
 *
 *   Caso 5 — Ranking existente não quebra (endpoint retorna 200)
 */
describe('Fluxo DEIXADO_NO_AMBIENTE (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  let testTenantId: string;
  let ambienteId: string;
  let mesaId: string;
  let produtoId: string;
  let garcomId: string;
  let adminId: string;
  let garcomToken: string;
  let adminToken: string;
  let comandaId: string;
  let pedidoId: string;
  let itemPedidoId: string;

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

    // Tenant PRO com TURNOS
    const tenantRes = await dataSource.query(
      `INSERT INTO tenants (nome, slug, plano, status) VALUES ('Deixado No Ambiente E2E', $1, 'PRO', 'ATIVO') RETURNING id`,
      [tenantSlug],
    );
    testTenantId = tenantRes[0].id;

    const ambRes = await dataSource.query(
      `INSERT INTO ambientes (nome, tenant_id) VALUES ('Ambiente DNA E2E', $1) RETURNING id`,
      [testTenantId],
    );
    ambienteId = ambRes[0].id;

    const mesaRes = await dataSource.query(
      `INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES (299, 'LIVRE', $1, $2) RETURNING id`,
      [testTenantId, ambienteId],
    );
    mesaId = mesaRes[0].id;

    const prodRes = await dataSource.query(
      `INSERT INTO produtos (nome, preco, categoria, ativo, tenant_id, "ambienteId") VALUES ('Produto DNA E2E', 25.00, 'Bebidas', true, $1, $2) RETURNING id`,
      [testTenantId, ambienteId],
    );
    produtoId = prodRes[0].id;

    adminId = await createTestUser('admin-dna@e2e.com', 'ADMIN', testTenantId);
    garcomId = await createTestUser('garcom-dna@e2e.com', 'GARCOM', testTenantId);

    adminToken = await loginAs('admin-dna@e2e.com', testTenantId);
    garcomToken = await loginAs('garcom-dna@e2e.com', testTenantId);
  }, 60000);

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

  // ─── Setup: comanda + pedido + item no estado PRONTO ─────────────────────
  describe('Setup — comanda, pedido e item', () => {
    it('cria comanda na mesa via ADMIN', async () => {
      const res = await request(app.getHttpServer())
        .post('/comandas')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-tenant-id', testTenantId)
        .send({ mesaId });

      expect(res.status).toBe(201);
      comandaId = res.body.id;
    });

    it('cria pedido na comanda', async () => {
      const res = await request(app.getHttpServer())
        .post('/pedidos')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-tenant-id', testTenantId)
        .send({
          comandaId,
          itens: [{ produtoId, quantidade: 1 }],
        });

      expect(res.status).toBe(201);
      pedidoId = res.body.id;
      itemPedidoId = res.body.itens[0].id;
    });

    it('avança item para PRONTO via ADMIN (simula cozinha: FEITO → EM_PREPARO → PRONTO)', async () => {
      let res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemPedidoId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-tenant-id', testTenantId)
        .send({ status: PedidoStatus.EM_PREPARO });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe(PedidoStatus.EM_PREPARO);

      res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemPedidoId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-tenant-id', testTenantId)
        .send({ status: PedidoStatus.PRONTO });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe(PedidoStatus.PRONTO);
    });
  });

  // ─── Caso 2: sem turno ativo → 400 ───────────────────────────────────────
  describe('Caso 2 — garçom sem turno ativo não pode retirar item', () => {
    it('retorna 400 ao tentar retirar item sem turno ativo', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemPedidoId}/retirar`)
        .set('Authorization', `Bearer ${garcomToken}`)
        .set('x-tenant-id', testTenantId)
        .send({});

      expect(res.status).toBe(400);
    });
  });

  // ─── Setup turno + Caso 1 ─────────────────────────────────────────────────
  describe('Caso 1 — garçom com turno ativo: retira e declara DEIXADO_NO_AMBIENTE', () => {
    it('garçom faz check-in', async () => {
      const res = await request(app.getHttpServer())
        .post('/turnos/check-in')
        .set('Authorization', `Bearer ${garcomToken}`)
        .send({ funcionarioId: garcomId });

      expect(res.status).toBe(201);
    });

    it('garçom retira item (PRONTO → RETIRADO)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemPedidoId}/retirar`)
        .set('Authorization', `Bearer ${garcomToken}`)
        .set('x-tenant-id', testTenantId)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(PedidoStatus.RETIRADO);
      expect(res.body.retiradoPorGarcomId).toBe(garcomId);
    });

    it('marca item como DEIXADO_NO_AMBIENTE com motivo', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemPedidoId}/deixar-no-ambiente`)
        .set('Authorization', `Bearer ${garcomToken}`)
        .set('x-tenant-id', testTenantId)
        .send({ motivo: 'Cliente não estava na mesa' });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(PedidoStatus.DEIXADO_NO_AMBIENTE);
      expect(res.body.ambienteRetiradaId).toBeTruthy();
      expect(res.body.deixadoPorGarcomId).toBe(garcomId);
      expect(res.body.deixadoNoAmbienteEm).toBeTruthy();
    });

    it('registra 2 entradas em retiradas_itens (retirada + cliente_nao_encontrado)', async () => {
      const rows = await dataSource.query(
        `SELECT * FROM retiradas_itens WHERE item_pedido_id = $1 ORDER BY retirado_em`,
        [itemPedidoId],
      );
      expect(rows.length).toBe(2);
      const clienteNaoEncontrado = rows.find((r: any) => r.observacao.includes('CLIENTE_NAO_ENCONTRADO'));
      expect(clienteNaoEncontrado).toBeTruthy();
      expect(clienteNaoEncontrado.garcom_id).toBe(garcomId);
    });

    it('ambienteRetiradaId aponta para o ambiente do produto', async () => {
      const rows = await dataSource.query(
        `SELECT ambiente_retirada_id FROM itens_pedido WHERE id = $1`,
        [itemPedidoId],
      );
      expect(rows[0].ambiente_retirada_id).toBe(ambienteId);
    });
  });

  // ─── Caso 3: spoofing de garcomId no body é ignorado ───────────────────────
  describe('Caso 3 — garcomId no body não altera autoria (JWT prevalece)', () => {
    let outroItemId: string;

    it('cria e avança outro item até RETIRADO', async () => {
      const res = await request(app.getHttpServer())
        .post('/pedidos')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-tenant-id', testTenantId)
        .send({ comandaId, itens: [{ produtoId, quantidade: 1 }] });

      expect(res.status).toBe(201);
      outroItemId = res.body.itens[0].id;

      await request(app.getHttpServer())
        .patch(`/pedidos/item/${outroItemId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-tenant-id', testTenantId)
        .send({ status: PedidoStatus.EM_PREPARO });

      await request(app.getHttpServer())
        .patch(`/pedidos/item/${outroItemId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-tenant-id', testTenantId)
        .send({ status: PedidoStatus.PRONTO });

      await request(app.getHttpServer())
        .patch(`/pedidos/item/${outroItemId}/retirar`)
        .set('Authorization', `Bearer ${garcomToken}`)
        .set('x-tenant-id', testTenantId)
        .send({});
    });

    it('ignora garcomId do body e usa executor do JWT', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${outroItemId}/deixar-no-ambiente`)
        .set('Authorization', `Bearer ${garcomToken}`)
        .set('x-tenant-id', testTenantId)
        .send({ garcomId: adminId, motivo: 'Spoofing attempt' });

      expect(res.status).toBe(200);
      expect(res.body.deixadoPorGarcomId).toBe(garcomId);
    });
  });

  // ─── Caso 4: item não RETIRADO → 400 ──────────────────────────────────────
  describe('Caso 4 — item não RETIRADO recebe 400', () => {
    it('retorna 400 para item já em DEIXADO_NO_AMBIENTE (status ≠ RETIRADO)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemPedidoId}/deixar-no-ambiente`)
        .set('Authorization', `Bearer ${garcomToken}`)
        .set('x-tenant-id', testTenantId)
        .send({});

      expect(res.status).toBe(400);
    });
  });

  // ─── Caso 5: ranking não quebra ───────────────────────────────────────────
  describe('Caso 5 — ranking existente não quebra', () => {
    it('GET /analytics/garcons/ranking retorna 200', async () => {
      const res = await request(app.getHttpServer())
        .get('/analytics/garcons/ranking?periodo=hoje')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('x-tenant-id', testTenantId);

      expect(res.status).toBe(200);
    });
  });
});
