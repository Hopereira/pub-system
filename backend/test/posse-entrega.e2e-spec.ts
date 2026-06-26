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

const tenantSlug = 'posse-entrega-e2e';

/**
 * E2E — Validação de Posse na Entrega (Sprint 2.7.6)
 *
 * Regra de negócio confirmada:
 *   Garçom retira → Mesmo garçom entrega
 *   Garçom retira → Mesmo garçom declara DEIXADO_NO_AMBIENTE
 *
 * Simulações:
 *   S1 — João retira + João entrega → 200 (fluxo normal)
 *   S2 — João retira + Maria tenta entregar → 400 (POSSE_VIOLADA)
 *   S3 — João retira + Maria tenta DEIXADO_NO_AMBIENTE → 400 (POSSE_VIOLADA)
 *   S4 — João retira + João declara DEIXADO_NO_AMBIENTE → 200 (fluxo completo)
 *   S5 — Race condition: João e Maria tentam retirar o mesmo item → um 200, um 400
 */
describe('Validação de Posse na Entrega (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  let testTenantId: string;
  let ambienteId: string;
  let mesaId: string;
  let produtoId: string;
  let joaoId: string;
  let mariaId: string;
  let adminId: string;
  let joaoToken: string;
  let mariaToken: string;
  let adminToken: string;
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

    // Tenant PRO
    const tenantRes = await dataSource.query(
      `INSERT INTO tenants (nome, slug, plano, status) VALUES ('Posse Entrega E2E', $1, 'PRO', 'ATIVO') RETURNING id`,
      [tenantSlug],
    );
    testTenantId = tenantRes[0].id;

    const ambRes = await dataSource.query(
      `INSERT INTO ambientes (nome, tenant_id) VALUES ('Cozinha Posse E2E', $1) RETURNING id`,
      [testTenantId],
    );
    ambienteId = ambRes[0].id;

    const mesaRes = await dataSource.query(
      `INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES (398, 'LIVRE', $1, $2) RETURNING id`,
      [testTenantId, ambienteId],
    );
    mesaId = mesaRes[0].id;

    const prodRes = await dataSource.query(
      `INSERT INTO produtos (nome, preco, categoria, ativo, tenant_id, "ambienteId") VALUES ('Produto Posse E2E', 20.00, 'Bebidas', true, $1, $2) RETURNING id`,
      [testTenantId, ambienteId],
    );
    produtoId = prodRes[0].id;

    adminId = await createTestUser('admin-posse@e2e.com', 'ADMIN', testTenantId);
    joaoId  = await createTestUser('joao-posse@e2e.com', 'GARCOM', testTenantId);
    mariaId = await createTestUser('maria-posse@e2e.com', 'GARCOM', testTenantId);

    adminToken = await loginAs('admin-posse@e2e.com', testTenantId);
    joaoToken  = await loginAs('joao-posse@e2e.com', testTenantId);
    mariaToken = await loginAs('maria-posse@e2e.com', testTenantId);

    // Criar comanda base
    const cmdRes = await request(app.getHttpServer())
      .post('/comandas')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-tenant-id', testTenantId)
      .send({ mesaId });
    comandaId = cmdRes.body.id;

    // Check-in de João e Maria
    await request(app.getHttpServer())
      .post('/turnos/check-in')
      .set('Authorization', `Bearer ${joaoToken}`)
      .send({ funcionarioId: joaoId });

    await request(app.getHttpServer())
      .post('/turnos/check-in')
      .set('Authorization', `Bearer ${mariaToken}`)
      .send({ funcionarioId: mariaId });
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

  async function criarItemPronto(): Promise<string> {
    const pedRes = await request(app.getHttpServer())
      .post('/pedidos')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-tenant-id', testTenantId)
      .send({ comandaId, itens: [{ produtoId, quantidade: 1 }] });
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

  // ─── S1: João retira + João entrega (fluxo normal) ───────────────────────
  describe('S1 — João retira, João entrega → 200', () => {
    let itemId: string;

    it('setup: cria item PRONTO', async () => {
      itemId = await criarItemPronto();
      expect(itemId).toBeTruthy();
    });

    it('João retira o item', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemId}/retirar`)
        .set('Authorization', `Bearer ${joaoToken}`)
        .set('x-tenant-id', testTenantId)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.retiradoPorGarcomId).toBe(joaoId);
    });

    it('João entrega o item → 200', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemId}/marcar-entregue`)
        .set('Authorization', `Bearer ${joaoToken}`)
        .set('x-tenant-id', testTenantId)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(PedidoStatus.ENTREGUE);
      expect(res.body.garcomEntregaId).toBe(joaoId);
    });
  });

  // ─── S2: João retira + Maria tenta entregar (violação de posse) ──────────
  describe('S2 — João retira, Maria tenta entregar → 400 POSSE_VIOLADA', () => {
    let itemId: string;

    it('setup: cria item PRONTO + João retira', async () => {
      itemId = await criarItemPronto();
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemId}/retirar`)
        .set('Authorization', `Bearer ${joaoToken}`)
        .set('x-tenant-id', testTenantId)
        .send({});

      expect(res.status).toBe(200);
    });

    it('Maria tenta entregar item de João → 400', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemId}/marcar-entregue`)
        .set('Authorization', `Bearer ${mariaToken}`)
        .set('x-tenant-id', testTenantId)
        .send({});

      expect(res.status).toBe(400);
    });

    it('João ainda é o detentor do item (retiradoPorGarcomId intacto)', async () => {
      const rows = await dataSource.query(
        `SELECT retirado_por_garcom_id, garcom_entrega_id, status FROM itens_pedido WHERE id = $1`,
        [itemId],
      );
      expect(rows[0].retirado_por_garcom_id).toBe(joaoId);
      expect(rows[0].garcom_entrega_id).toBeNull();
      expect(rows[0].status).toBe(PedidoStatus.RETIRADO);
    });
  });

  // ─── S3: João retira + Maria tenta DEIXADO_NO_AMBIENTE ───────────────────
  describe('S3 — João retira, Maria tenta DEIXADO_NO_AMBIENTE → 400 POSSE_VIOLADA', () => {
    let itemId: string;

    it('setup: cria item PRONTO + João retira', async () => {
      itemId = await criarItemPronto();
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemId}/retirar`)
        .set('Authorization', `Bearer ${joaoToken}`)
        .set('x-tenant-id', testTenantId)
        .send({});

      expect(res.status).toBe(200);
    });

    it('Maria tenta marcar cliente não encontrado no item de João → 400', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemId}/deixar-no-ambiente`)
        .set('Authorization', `Bearer ${mariaToken}`)
        .set('x-tenant-id', testTenantId)
        .send({ motivo: 'Tentativa indevida' });

      expect(res.status).toBe(400);
    });

    it('item permanece RETIRADO com João como detentor', async () => {
      const rows = await dataSource.query(
        `SELECT retirado_por_garcom_id, deixado_por_garcom_id, status FROM itens_pedido WHERE id = $1`,
        [itemId],
      );
      expect(rows[0].retirado_por_garcom_id).toBe(joaoId);
      expect(rows[0].deixado_por_garcom_id).toBeNull();
      expect(rows[0].status).toBe(PedidoStatus.RETIRADO);
    });
  });

  // ─── S4: João retira + João declara DEIXADO_NO_AMBIENTE (fluxo completo) ─
  describe('S4 — João retira + João declara DEIXADO_NO_AMBIENTE → 200', () => {
    let itemId: string;

    it('setup: cria item PRONTO', async () => {
      itemId = await criarItemPronto();
      expect(itemId).toBeTruthy();
    });

    it('João retira o item', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemId}/retirar`)
        .set('Authorization', `Bearer ${joaoToken}`)
        .set('x-tenant-id', testTenantId)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(PedidoStatus.RETIRADO);
    });

    it('João declara cliente não encontrado → 200', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemId}/deixar-no-ambiente`)
        .set('Authorization', `Bearer ${joaoToken}`)
        .set('x-tenant-id', testTenantId)
        .send({ motivo: 'Mesa vazia' });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(PedidoStatus.DEIXADO_NO_AMBIENTE);
      expect(res.body.retiradoPorGarcomId).toBe(joaoId);
      expect(res.body.deixadoPorGarcomId).toBe(joaoId);
    });

    it('autoria é consistente: mesmo garçom nas duas ações', async () => {
      const rows = await dataSource.query(
        `SELECT retirado_por_garcom_id, deixado_por_garcom_id FROM itens_pedido WHERE id = $1`,
        [itemId],
      );
      expect(rows[0].retirado_por_garcom_id).toBe(joaoId);
      expect(rows[0].deixado_por_garcom_id).toBe(joaoId);
    });
  });

  // ─── S5: Race condition — dois garçons tentam retirar o mesmo item ────────
  describe('S5 — Race condition: João e Maria tentam retirar o mesmo item', () => {
    let itemId: string;

    it('setup: cria item PRONTO', async () => {
      itemId = await criarItemPronto();
      expect(itemId).toBeTruthy();
    });

    it('apenas um garçom consegue retirar (o outro recebe 400)', async () => {
      // Dispara as duas requisições simultaneamente
      const [resJoao, resMaria] = await Promise.all([
        request(app.getHttpServer())
          .patch(`/pedidos/item/${itemId}/retirar`)
          .set('Authorization', `Bearer ${joaoToken}`)
          .set('x-tenant-id', testTenantId)
          .send({}),
        request(app.getHttpServer())
          .patch(`/pedidos/item/${itemId}/retirar`)
          .set('Authorization', `Bearer ${mariaToken}`)
          .set('x-tenant-id', testTenantId)
          .send({}),
      ]);

      const statuses = [resJoao.status, resMaria.status].sort();
      // Um deve ser 200 e outro 400
      expect(statuses).toEqual([200, 400]);
    });

    it('retiradoPorGarcomId tem exatamente um detentor (sem sobrescrita)', async () => {
      const rows = await dataSource.query(
        `SELECT retirado_por_garcom_id, status FROM itens_pedido WHERE id = $1`,
        [itemId],
      );
      expect(rows[0].status).toBe(PedidoStatus.RETIRADO);
      // Deve ser João ou Maria — mas apenas um, não null e não duplicado
      expect([joaoId, mariaId]).toContain(rows[0].retirado_por_garcom_id);
    });

    it('somente um registro de retirada foi criado em retiradas_itens', async () => {
      const rows = await dataSource.query(
        `SELECT * FROM retiradas_itens WHERE item_pedido_id = $1`,
        [itemId],
      );
      expect(rows.length).toBe(1);
    });
  });
});
