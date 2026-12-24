import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { DataSource, QueryRunner } from 'typeorm';
import { randomUUID } from 'crypto';
import { PedidoStatus } from '../src/modulos/pedido/enums/pedido-status.enum';
import { FormaPagamento } from '../src/modulos/caixa/dto/create-venda.dto';
import * as bcrypt from 'bcrypt';
import { seedSuperAdmin } from './setup/seed-super-admin';
import { assertSafeTestDatabase } from './helpers/assert-safe-test-database';
import { EnableRowLevelSecurity1745520000000 } from '../src/database/migrations/1745520000000-EnableRowLevelSecurity';
import { Evento } from '../src/modulos/evento/entities/evento.entity';

// Configurar variáveis de ambiente para teste (antes de importar AppModule)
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

const tenantSlug = 'jornada-operacional-e2e';

async function assertRlsIsolationAsNonOwner(
  source: DataSource,
  tenantAId: string,
  tenantBId: string,
  comandaAId: string,
  comandaBId: string,
): Promise<void> {
  const suffix = randomUUID().replace(/-/g, '');
  const databaseName = `op41_rls_${suffix}_test`;
  const roleName = `op41_rls_${suffix}`;
  const options = source.options;
  if (options.type !== 'postgres') throw new Error('RLS harness requires PostgreSQL.');

  let isolatedSource: DataSource | undefined;
  let runner: QueryRunner | undefined;
  let databaseCreated = false;
  let roleCreated = false;
  const cleanupErrors: Error[] = [];
  const attemptCleanup = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (error) {
      cleanupErrors.push(error instanceof Error ? error : new Error(String(error)));
    }
  };

  try {
    await source.query(`CREATE DATABASE "${databaseName}"`);
    databaseCreated = true;

    isolatedSource = new DataSource({
      type: 'postgres',
      host: options.host,
      port: options.port,
      username: options.username,
      password: options.password,
      database: databaseName,
      ssl: options.ssl,
      extra: options.extra,
      logging: false,
    });
    await isolatedSource.initialize();
    await isolatedSource.query(`
      CREATE TABLE public.comandas (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL
      )
    `);
    await isolatedSource.query(
      `INSERT INTO public.comandas (id, tenant_id) VALUES ($1, $2), ($3, $4)`,
      [comandaAId, tenantAId, comandaBId, tenantBId],
    );

    const migrationRunner = isolatedSource.createQueryRunner();
    await migrationRunner.connect();
    try {
      await new EnableRowLevelSecurity1745520000000().up(migrationRunner);
    } finally {
      await migrationRunner.release();
    }

    await source.query(`CREATE ROLE "${roleName}" NOLOGIN NOSUPERUSER NOBYPASSRLS`);
    roleCreated = true;
    await isolatedSource.query(`GRANT SELECT ON comandas TO "${roleName}"`);

    runner = isolatedSource.createQueryRunner();
    await runner.connect();
    await runner.query(`SET ROLE "${roleName}"`);

    const roleState = await runner.query(
      `SELECT current_user AS role_name, r.rolsuper, r.rolbypassrls,
                c.relrowsecurity, pg_get_userbyid(c.relowner) AS table_owner
         FROM pg_roles r
         CROSS JOIN pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE r.rolname = current_user AND n.nspname = 'public' AND c.relname = 'comandas'`,
    );
    expect(roleState).toHaveLength(1);
    expect(roleState[0].role_name).toBe(roleName);
    expect(roleState[0].rolsuper).toBe(false);
    expect(roleState[0].rolbypassrls).toBe(false);
    expect(roleState[0].relrowsecurity).toBe(true);
    expect(roleState[0].table_owner).not.toBe(roleName);

    const policy = await runner.query(
      `SELECT policyname FROM pg_policies
         WHERE schemaname = 'public' AND tablename = 'comandas'
           AND policyname = 'tenant_isolation_policy'`,
    );
    expect(policy).toHaveLength(1);

    await runner.startTransaction();
    await runner.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantAId]);
    const tenantARows = await runner.query(
      `SELECT id FROM comandas WHERE id IN ($1, $2)`,
      [comandaAId, comandaBId],
    );
    const tenantAPid = await runner.query(`SELECT pg_backend_pid() AS pid`);
    await runner.commitTransaction();
    expect(tenantARows.map((row: { id: string }) => row.id)).toEqual([comandaAId]);

    await runner.startTransaction();
    await runner.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantBId]);
    const tenantBRows = await runner.query(
      `SELECT id FROM comandas WHERE id = $1`,
      [comandaAId],
    );
    const tenantBVisibleRows = await runner.query(
      `SELECT id FROM comandas WHERE id = $1`,
      [comandaBId],
    );
    const tenantBPid = await runner.query(`SELECT pg_backend_pid() AS pid`);
    await runner.commitTransaction();
    expect(tenantBRows).toHaveLength(0);
    expect(tenantBVisibleRows.map((row: { id: string }) => row.id)).toEqual([comandaBId]);

    await runner.startTransaction();
    const context = await runner.query(
      `SELECT current_setting('app.current_tenant_id', true) AS tenant_id`,
    );
    const noContextRows = await runner.query(
      `SELECT id FROM comandas WHERE id IN ($1, $2)`,
      [comandaAId, comandaBId],
    );
    const noContextPid = await runner.query(`SELECT pg_backend_pid() AS pid`);
    await runner.commitTransaction();

    expect([null, '']).toContain(context[0].tenant_id);
    expect(noContextRows.map((row: { id: string }) => row.id).sort()).toEqual(
      [comandaAId, comandaBId].sort(),
    );
    expect(tenantAPid[0].pid).toBe(tenantBPid[0].pid);
    expect(tenantBPid[0].pid).toBe(noContextPid[0].pid);
  } finally {
    if (runner) {
      if (runner.isTransactionActive) await attemptCleanup(() => runner!.rollbackTransaction());
      if (runner.isReleased === false) {
        await attemptCleanup(() => runner!.query('RESET ROLE'));
        await attemptCleanup(() => runner!.release());
      }
    }
    if (roleCreated && isolatedSource?.isInitialized) {
      await attemptCleanup(() => isolatedSource!.query(`DROP OWNED BY "${roleName}"`));
    }
    if (isolatedSource?.isInitialized) await attemptCleanup(() => isolatedSource!.destroy());
    if (databaseCreated) {
      await attemptCleanup(() => source.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`));
    }
    if (roleCreated) await attemptCleanup(() => source.query(`DROP ROLE IF EXISTS "${roleName}"`));
    if (cleanupErrors.length > 0) {
      throw new Error(`RLS harness cleanup failed: ${cleanupErrors.map((error) => error.message).join('; ')}`);
    }
  }
}

/**
 * E2E da Jornada Operacional com papéis reais.
 *
 * Objetivo: eliminar o falso positivo de fluxo-financeiro.e2e-spec.ts,
 * que usa o token ADMIN para executar ações de GARCOM, COZINHEIRO e CAIXA.
 *
 * Fluxo coberto:
 *   CAIXA check-in -> abre caixa
 *   GARCOM check-in -> cria comanda/pedido
 *   COZINHEIRO check-in -> marca item como pronto
 *   GARCOM retira e entrega item
 *   CAIXA fecha comanda (registra venda no caixa automaticamente)
 *   CAIXA fecha caixa
 *   ADMIN consulta resumo financeiro
 *
 * Casos negativos:
 *   CAIXA não cria pedido
 *   GARCOM não fecha caixa
 *   COZINHEIRO não retira/entrega item
 *   sem token -> 401
 */
describe('Jornada Operacional com Papéis Reais (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  let adminToken: string;
  let gerenteToken: string;
  let garcomToken: string;
  let entregadorGarcomToken: string;
  let cozinheiroToken: string;
  let bartenderToken: string;
  let caixaToken: string;
  let outroCaixaToken: string;

  let testTenantId: string;
  let ambienteId: string;
  let mesaId: string;
  let produtoId: string;
  let eventoId: string;
  let adminId: string;
  let gerenteId: string;
  let garcomId: string;
  let entregadorGarcomId: string;
  let cozinheiroId: string;
  let bartenderId: string;
  let caixaId: string;
  let turnoGarcomId: string;
  let turnoEntregadorGarcomId: string;
  let turnoCozinheiroId: string;
  let turnoBartenderId: string;
  let turnoCaixaId: string;
  let aberturaCaixaId: string;
  let comandaId: string;
  let pedidoId: string;
  let itemPedidoId: string;

  beforeAll(async () => {
    assertSafeTestDatabase({
      nodeEnv: process.env.NODE_ENV,
      host: process.env.DB_HOST,
      database: process.env.DB_DATABASE,
      databaseUrl: process.env.DATABASE_URL,
    });

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
      }),
    );
    await app.init();

    dataSource = moduleFixture.get<DataSource>(DataSource);

    // Seed SUPER_ADMIN para fluxo de autenticação de admin
    await seedSuperAdmin(dataSource, SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD);

    // Limpar possíveis dados de execuções anteriores
    await cleanupTestData();

    // Criar tenant de teste com plano PRO (feature TURNOS)
    const tenantRes = await dataSource.query(
      `INSERT INTO tenants (nome, slug, plano, status) VALUES ('Jornada Operacional E2E', $1, 'PRO', 'ATIVO') RETURNING id`,
      [tenantSlug],
    );
    testTenantId = tenantRes[0].id;

    const evento = await dataSource.getRepository(Evento).save({
      titulo: 'Couvert Jornada E2E',
      descricao: 'Evento sintético para validar a cobrança de couvert',
      dataEvento: new Date(),
      valor: 15,
      tenantId: testTenantId,
      ativo: true,
    });
    eventoId = evento.id;

    // Criar ambiente
    const ambienteRes = await dataSource.query(
      `INSERT INTO ambientes (nome, tenant_id) VALUES ('Ambiente Jornada E2E', $1) RETURNING id`,
      [testTenantId],
    );
    ambienteId = ambienteRes[0].id;

    // Criar mesa
    const mesaRes = await dataSource.query(
      `INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES (199, 'LIVRE', $1, $2) RETURNING id`,
      [testTenantId, ambienteId],
    );
    mesaId = mesaRes[0].id;

    // Criar produto ativo com ambiente de preparo
    const produtoRes = await dataSource.query(
      `INSERT INTO produtos (nome, preco, categoria, ativo, tenant_id, "ambienteId") VALUES ('Produto Jornada E2E', 30.00, 'Bebidas', true, $1, $2) RETURNING id`,
      [testTenantId, ambienteId],
    );
    produtoId = produtoRes[0].id;

    // Criar funcionários por cargo
    adminId = await createTestUser('admin-jornada@e2e.com', 'ADMIN', testTenantId);
    gerenteId = await createTestUser('gerente-jornada@e2e.com', 'GERENTE', testTenantId);
    garcomId = await createTestUser('garcom-jornada@e2e.com', 'GARCOM', testTenantId);
    entregadorGarcomId = await createTestUser('garcom-entrega-jornada@e2e.com', 'GARCOM', testTenantId);
    cozinheiroId = await createTestUser('cozinheiro-jornada@e2e.com', 'COZINHEIRO', testTenantId);
    bartenderId = await createTestUser('bartender-jornada@e2e.com', 'BARTENDER', testTenantId);
    caixaId = await createTestUser('caixa-jornada@e2e.com', 'CAIXA', testTenantId);
    await createTestUser('caixa-secundario-jornada@e2e.com', 'CAIXA', testTenantId);

    // Autenticar cada persona com x-tenant-id
    adminToken = await loginAs('admin-jornada@e2e.com', testTenantId);
    gerenteToken = await loginAs('gerente-jornada@e2e.com', testTenantId);
    garcomToken = await loginAs('garcom-jornada@e2e.com', testTenantId);
    entregadorGarcomToken = await loginAs('garcom-entrega-jornada@e2e.com', testTenantId);
    cozinheiroToken = await loginAs('cozinheiro-jornada@e2e.com', testTenantId);
    bartenderToken = await loginAs('bartender-jornada@e2e.com', testTenantId);
    caixaToken = await loginAs('caixa-jornada@e2e.com', testTenantId);
    outroCaixaToken = await loginAs('caixa-secundario-jornada@e2e.com', testTenantId);
  }, 60000);

  afterAll(async () => {
    await cleanupTestData();
    if (app) await app.close();
  }, 30000);

  async function cleanupTestData() {
    try {
      await dataSource.query('DELETE FROM retiradas_itens WHERE item_pedido_id IN (SELECT id FROM itens_pedido WHERE "pedidoId" IN (SELECT id FROM pedidos WHERE tenant_id = $1))', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM movimentacoes_caixa WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM sangrias WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM fechamentos_caixa WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM aberturas_caixa WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM itens_pedido WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM pedidos WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM comandas WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM turnos_funcionario WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM produtos WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.getRepository(Evento).delete({ tenantId: testTenantId }).catch(() => {});
      await dataSource.query('DELETE FROM mesas WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM ambientes WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM funcionarios WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM tenants WHERE slug = $1', [tenantSlug]).catch(() => {});
    } catch {
      // Ignora erros de limpeza
    }
  }

  async function createTestUser(email: string, cargo: string, tenantId: string): Promise<string> {
    const senhaHash = await bcrypt.hash(TEST_PASSWORD, 10);
    const result = await dataSource.query(
      `INSERT INTO funcionarios (nome, email, senha, cargo, status, tenant_id)
       VALUES ($1, $2, $3, $4, 'ATIVO', $5) RETURNING id`,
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
      throw new Error(`Falha no login de ${email}: ${res.status} ${JSON.stringify(res.body)}`);
    }
    return res.body.access_token;
  }

  // ============================================
  // FASE 1: CHECK-IN E ABERTURA DE CAIXA (CAIXA)
  // ============================================
  describe('FASE 1 - Turnos e caixa', () => {
    it('CAIXA faz check-in com seu token (ignora funcionarioId do body)', async () => {
      const res = await request(app.getHttpServer())
        .post('/turnos/check-in')
        .set('Authorization', `Bearer ${caixaToken}`)
        .send({ funcionarioId: adminId }); // tentativa de enviar outro id

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.funcionarioId).toBe(caixaId);
      turnoCaixaId = res.body.id;
    });

    it('GARCOM faz check-in com seu token', async () => {
      const res = await request(app.getHttpServer())
        .post('/turnos/check-in')
        .set('Authorization', `Bearer ${garcomToken}`)
        .send({ funcionarioId: garcomId });

      expect(res.status).toBe(201);
      expect(res.body.funcionarioId).toBe(garcomId);
      turnoGarcomId = res.body.id;
    });

    it('GARCOM distinto faz check-in para assumir a entrega', async () => {
      const res = await request(app.getHttpServer())
        .post('/turnos/check-in')
        .set('Authorization', `Bearer ${entregadorGarcomToken}`)
        .send({ funcionarioId: entregadorGarcomId });

      expect(res.status).toBe(201);
      expect(res.body.funcionarioId).toBe(entregadorGarcomId);
      turnoEntregadorGarcomId = res.body.id;
    });

    it('COZINHEIRO faz check-in com seu token', async () => {
      const res = await request(app.getHttpServer())
        .post('/turnos/check-in')
        .set('Authorization', `Bearer ${cozinheiroToken}`)
        .send({ funcionarioId: cozinheiroId });

      expect(res.status).toBe(201);
      expect(res.body.funcionarioId).toBe(cozinheiroId);
      turnoCozinheiroId = res.body.id;
    });

    it('BARTENDER faz check-in com seu token', async () => {
      const res = await request(app.getHttpServer())
        .post('/turnos/check-in')
        .set('Authorization', `Bearer ${bartenderToken}`)
        .send({ funcionarioId: bartenderId });

      expect(res.status).toBe(201);
      expect(res.body.funcionarioId).toBe(bartenderId);
      turnoBartenderId = res.body.id;
    });

    it('CAIXA abre caixa vinculado ao turno', async () => {
      const res = await request(app.getHttpServer())
        .post('/caixa/abertura')
        .set('Authorization', `Bearer ${caixaToken}`)
        .send({
          turnoFuncionarioId: turnoCaixaId,
          valorInicial: 100,
          observacao: 'Caixa jornada operacional',
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.status).toBe('ABERTO');
      expect(parseFloat(res.body.valorInicial)).toBe(100);
      aberturaCaixaId = res.body.id;
    });
  });

  // ============================================
  // FASE 2: GARCOM CRIA COMANDA E PEDIDO
  // ============================================
  describe('FASE 2 - GARCOM cria comanda e pedido', () => {
    it('GARCOM cria comanda na mesa (rota pública /comandas)', async () => {
      const res = await request(app.getHttpServer())
        .post('/comandas')
        .set('x-tenant-id', testTenantId)
        .send({ mesaId, eventoId });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      comandaId = res.body.id;

      const comanda = await request(app.getHttpServer())
        .get(`/comandas/${comandaId}`)
        .set('Authorization', `Bearer ${garcomToken}`);

      expect(comanda.status).toBe(200);
      const pedidoCouvert = comanda.body.pedidos.find((pedido: any) =>
        pedido.itens.some((item: any) =>
          item.observacao === 'Couvert Artístico - Couvert Jornada E2E',
        ),
      );
      expect(pedidoCouvert).toBeDefined();
      expect(pedidoCouvert.status).toBe(PedidoStatus.ENTREGUE);
      expect(Number(pedidoCouvert.total)).toBe(15);

      const itemCouvert = pedidoCouvert.itens.find((item: any) =>
        item.observacao === 'Couvert Artístico - Couvert Jornada E2E',
      );
      expect(itemCouvert).toMatchObject({ produto: null, quantidade: 1 });
      expect(Number(itemCouvert.precoUnitario)).toBe(15);
      expect(Number(comanda.body.total)).toBe(15);
    });

    it('GARCOM cria pedido com itens na comanda', async () => {
      const res = await request(app.getHttpServer())
        .post('/pedidos')
        .set('Authorization', `Bearer ${garcomToken}`)
        .send({
          comandaId,
          itens: [
            {
              produtoId,
              quantidade: 2,
              observacao: 'Sem gelo',
            },
          ],
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.itens).toBeDefined();
      expect(res.body.itens.length).toBe(1);
      expect(parseFloat(res.body.total)).toBe(60);

      pedidoId = res.body.id;
      itemPedidoId = res.body.itens[0].id;
    });

    it('GARCOM visualiza comanda aberta', async () => {
      const res = await request(app.getHttpServer())
        .get(`/comandas/${comandaId}`)
        .set('Authorization', `Bearer ${garcomToken}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(comandaId);
      expect(res.body.status).toBe('ABERTA');
    });
  });

  // ============================================
  // FASE 3: COZINHEIRO PREPARA
  // ============================================
  describe('FASE 3 - COZINHEIRO prepara item', () => {
    it('COZINHEIRO visualiza pedidos pendentes', async () => {
      const res = await request(app.getHttpServer())
        .get('/pedidos')
        .set('Authorization', `Bearer ${cozinheiroToken}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
    });

    it('BARTENDER marca item como EM_PREPARO', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemPedidoId}/status`)
        .set('Authorization', `Bearer ${bartenderToken}`)
        .send({ status: PedidoStatus.EM_PREPARO });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(PedidoStatus.EM_PREPARO);
    });

    it('COZINHEIRO marca item como PRONTO', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemPedidoId}/status`)
        .set('Authorization', `Bearer ${cozinheiroToken}`)
        .send({ status: PedidoStatus.PRONTO });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(PedidoStatus.PRONTO);
    });
  });

  // ============================================
  // FASE 4: GARCOM distinto assume e conclui a entrega
  // ============================================
  describe('FASE 4 - GARCOM distinto retira e entrega', () => {
    it('GARCOM distinto retira item pronto', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemPedidoId}/retirar`)
        .set('Authorization', `Bearer ${entregadorGarcomToken}`)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(PedidoStatus.RETIRADO);
    });

    it('COZINHEIRO não consegue marcar item como entregue (403)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemPedidoId}/marcar-entregue`)
        .set('Authorization', `Bearer ${cozinheiroToken}`)
        .send({});

      expect(res.status).toBe(403);
    });

    it('GARCOM distinto marca item como entregue e fica registrado como responsável', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemPedidoId}/marcar-entregue`)
        .set('Authorization', `Bearer ${entregadorGarcomToken}`)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.status).toBe(PedidoStatus.ENTREGUE);

      const [item] = await dataSource.query(
        'SELECT garcom_entrega_id FROM itens_pedido WHERE id = $1',
        [itemPedidoId],
      );
      expect(item.garcom_entrega_id).toBe(entregadorGarcomId);
    });
  });

  // ============================================
  // FASE 5: CAIXA FECHA COMANDA
  // ============================================
  describe('FASE 5 - CAIXA fecha comanda', () => {
    it('CAIXA fecha comanda com PIX (registra venda no caixa)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/comandas/${comandaId}/fechar`)
        .set('Authorization', `Bearer ${caixaToken}`)
        .send({
          formaPagamento: FormaPagamento.PIX,
          observacao: 'Pagamento jornada operacional',
        });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('FECHADA');
    });

    it('CAIXA retry após commit retorna o resultado sem duplicar a venda', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/comandas/${comandaId}/fechar`)
        .set('Authorization', `Bearer ${caixaToken}`)
        .send({
          formaPagamento: FormaPagamento.PIX,
          observacao: 'Pagamento jornada operacional',
        });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('FECHADA');
    });

    it('CAIXA retry com mesma forma e descrição diferente recebe 404 opaco', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/comandas/${comandaId}/fechar`)
        .set('Authorization', `Bearer ${caixaToken}`)
        .send({ formaPagamento: FormaPagamento.PIX, observacao: 'Descrição divergente' });

      expect(res.status).toBe(404);
    });

    it('outro CAIXA do mesmo tenant recebe resposta opaca no retry', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/comandas/${comandaId}/fechar`)
        .set('Authorization', `Bearer ${outroCaixaToken}`)
        .send({ formaPagamento: FormaPagamento.PIX });

      expect(res.status).toBe(404);
    });

    it('CAIXA verifica resumo com venda registrada', async () => {
      const res = await request(app.getHttpServer())
        .get(`/caixa/${aberturaCaixaId}/resumo`)
        .set('Authorization', `Bearer ${caixaToken}`);

      expect(res.status).toBe(200);
      expect(res.body.abertura.status).toBe('ABERTO');
      expect(parseFloat(res.body.totalVendas)).toBe(75);
      expect(res.body.movimentacoes.some((m: any) => m.tipo === 'VENDA')).toBe(true);
      expect(res.body.movimentacoes.filter((m: any) => m.tipo === 'VENDA')).toHaveLength(1);
    });
  });

  // ============================================
  // FASE 6: CAIXA FECHA CAIXA
  // ============================================
  describe('FASE 6 - CAIXA fecha caixa', () => {
    it('CAIXA fecha caixa com valores corretos', async () => {
      const res = await request(app.getHttpServer())
        .post('/caixa/fechamento')
        .set('Authorization', `Bearer ${caixaToken}`)
        .send({
          aberturaCaixaId,
          valorInformadoDinheiro: 100,
          valorInformadoPix: 75,
          valorInformadoDebito: 0,
          valorInformadoCredito: 0,
          valorInformadoValeRefeicao: 0,
          valorInformadoValeAlimentacao: 0,
          observacao: 'Fechamento jornada operacional',
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(Number(res.body.valorEsperadoDinheiro)).toBe(100);
      expect(Number(res.body.valorEsperadoPix)).toBe(75);
      expect(Number(res.body.valorInformadoPix)).toBe(75);
      expect(Number(res.body.diferencaPix)).toBe(0);
      expect(Math.abs(res.body.diferencaTotal)).toBeLessThan(0.01);
    });

    it('CAIXA verifica que caixa está fechado', async () => {
      const res = await request(app.getHttpServer())
        .get(`/caixa/${aberturaCaixaId}/resumo`)
        .set('Authorization', `Bearer ${caixaToken}`);

      expect(res.status).toBe(200);
      expect(res.body.abertura.status).toBe('FECHADO');
    });
  });

  // ============================================
  // FASE 7: ADMIN/GERENTE CONSULTA RESUMO
  // ============================================
  describe('FASE 7 - ADMIN/GERENTE consulta resumo financeiro', () => {
    it('ADMIN acessa relatório de vendas', async () => {
      const res = await request(app.getHttpServer())
        .get('/caixa/analytics/resumo?periodo=hoje')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(Number(res.body.financeiro.totalVendas)).toBe(75);
      expect(res.body.financeiro.quantidadeVendas).toBe(1);
      expect(Number(res.body.financeiro.ticketMedio)).toBe(75);
      expect(Number(res.body.financeiro.maiorVenda)).toBe(75);
      expect(Number(res.body.financeiro.menorVenda)).toBe(75);
      expect(res.body.porFormaPagamento).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ formaPagamento: FormaPagamento.PIX, total: 75, quantidade: 1 }),
        ]),
      );
      expect(res.body.produtosMaisVendidos).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            produtoId,
            nome: 'Produto Jornada E2E',
            quantidadeVendida: 2,
            totalVendido: 60,
          }),
        ]),
      );
    });

    it('GERENTE acessa relatório de vendas', async () => {
      const res = await request(app.getHttpServer())
        .get('/caixa/analytics/resumo?periodo=hoje')
        .set('Authorization', `Bearer ${gerenteToken}`);

      expect(res.status).toBe(200);
    });

    it('CAIXA não acessa analytics/resumo (403)', async () => {
      const res = await request(app.getHttpServer())
        .get('/caixa/analytics/resumo?periodo=hoje')
        .set('Authorization', `Bearer ${caixaToken}`);

      expect(res.status).toBe(403);
    });
  });

  // ============================================
  // FASE 8: CASOS NEGATIVOS
  // ============================================
  describe('FASE 8 - Casos negativos de RBAC', () => {
    it('GARCOM não cria pedido em comanda FECHADA (400)', async () => {
      const res = await request(app.getHttpServer())
        .post('/pedidos')
        .set('Authorization', `Bearer ${garcomToken}`)
        .send({
          comandaId,
          itens: [{ produtoId, quantidade: 1 }],
        });

      expect(res.status).toBe(400);
    });

    it('GARCOM não cria pedido em comanda PAGA (400)', async () => {
      const mesaPagaRes = await dataSource.query(
        `INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES (198, 'LIVRE', $1, $2) RETURNING id`,
        [testTenantId, ambienteId],
      );

      const comandaPagaRes = await request(app.getHttpServer())
        .post('/comandas')
        .set('x-tenant-id', testTenantId)
        .send({ mesaId: mesaPagaRes[0].id });

      expect(comandaPagaRes.status).toBe(201);

      const comandaPagaId = comandaPagaRes.body.id;
      await dataSource.query(
        `UPDATE comandas SET status = 'PAGA' WHERE id = $1`,
        [comandaPagaId],
      );

      const res = await request(app.getHttpServer())
        .post('/pedidos')
        .set('Authorization', `Bearer ${garcomToken}`)
        .send({
          comandaId: comandaPagaId,
          itens: [{ produtoId, quantidade: 1 }],
        });

      expect(res.status).toBe(400);
    });

    it('CAIXA não consegue criar pedido (403)', async () => {
      const res = await request(app.getHttpServer())
        .post('/pedidos')
        .set('Authorization', `Bearer ${caixaToken}`)
        .send({
          comandaId,
          itens: [{ produtoId, quantidade: 1 }],
        });

      expect(res.status).toBe(403);
    });

    it('GARCOM não consegue abrir caixa (403)', async () => {
      const res = await request(app.getHttpServer())
        .post('/caixa/abertura')
        .set('Authorization', `Bearer ${garcomToken}`)
        .send({
          valorInicial: 50,
        });

      expect(res.status).toBe(403);
    });

    it('GARCOM não consegue fechar caixa (403)', async () => {
      const res = await request(app.getHttpServer())
        .post('/caixa/fechamento')
        .set('Authorization', `Bearer ${garcomToken}`)
        .send({
          aberturaCaixaId,
          valorInformadoDinheiro: 100,
          valorInformadoPix: 60,
          valorInformadoDebito: 0,
          valorInformadoCredito: 0,
          valorInformadoValeRefeicao: 0,
          valorInformadoValeAlimentacao: 0,
        });

      expect(res.status).toBe(403);
    });

    it('COZINHEIRO não consegue retirar item (403)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/pedidos/item/${itemPedidoId}/retirar`)
        .set('Authorization', `Bearer ${cozinheiroToken}`)
        .send({});

      expect(res.status).toBe(403);
    });

    it('COZINHEIRO não consegue fechar comanda (403)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/comandas/${comandaId}/fechar`)
        .set('Authorization', `Bearer ${cozinheiroToken}`)
        .send({ formaPagamento: FormaPagamento.PIX });

      expect(res.status).toBe(403);
    });

    it('sem token recebe 401 nas rotas protegidas', async () => {
      const res = await request(app.getHttpServer())
        .post('/pedidos')
        .send({ comandaId, itens: [{ produtoId, quantidade: 1 }] });

      expect(res.status).toBe(401);
    });
  });

  // ============================================
  // FASE 9: MULTI-TENANT ISOLATION
  // ============================================
  describe('FASE 9 - Isolamento multi-tenant', () => {
    it('GARCOM de outro tenant não acessa comanda deste tenant (404)', async () => {
      // Criar tenant B
      const tenantBRes = await dataSource.query(
        `INSERT INTO tenants (nome, slug, plano, status) VALUES ('Tenant B Isolamento', 'jornada-isolamento-b', 'PRO', 'ATIVO') RETURNING id`,
      );
      const tenantBId = tenantBRes[0].id;

      // Criar ambiente, mesa e produto no tenant B
      const ambienteBRes = await dataSource.query(
        `INSERT INTO ambientes (nome, tenant_id) VALUES ('Ambiente B', $1) RETURNING id`,
        [tenantBId],
      );
      const ambienteBId = ambienteBRes[0].id;
      const mesaBRes = await dataSource.query(
        `INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES (299, 'LIVRE', $1, $2) RETURNING id`,
        [tenantBId, ambienteBId],
      );
      await dataSource.query(
        `INSERT INTO produtos (nome, preco, categoria, ativo, tenant_id, "ambienteId") VALUES ('Produto B', 10.00, 'Bebidas', true, $1, $2)`,
        [tenantBId, ambienteBId],
      );
      const comandaBRes = await request(app.getHttpServer())
        .post('/comandas')
        .set('x-tenant-id', tenantBId)
        .send({ mesaId: mesaBRes[0]?.id });
      expect(comandaBRes.status).toBe(201);
      await assertRlsIsolationAsNonOwner(dataSource, testTenantId, tenantBId, comandaId, comandaBRes.body.id);

      // Criar garçom no tenant B
      await createTestUser('garcom-b@e2e.com', 'GARCOM', tenantBId);
      const garcomBToken = await loginAs('garcom-b@e2e.com', tenantBId);
      await createTestUser('caixa-b@e2e.com', 'CAIXA', tenantBId);
      const caixaBToken = await loginAs('caixa-b@e2e.com', tenantBId);

      // Tentar acessar comanda do tenant A com token do tenant B
      const res = await request(app.getHttpServer())
        .get(`/comandas/${comandaId}`)
        .set('Authorization', `Bearer ${garcomBToken}`);

      expect(res.status).toBe(404);

      const retry = await request(app.getHttpServer())
        .patch(`/comandas/${comandaId}/fechar`)
        .set('Authorization', `Bearer ${caixaBToken}`)
        .send({ formaPagamento: FormaPagamento.PIX });
      expect(retry.status).toBe(404);

      // Limpar tenant B
      await dataSource.query('DELETE FROM comandas WHERE tenant_id = $1', [tenantBId]).catch(() => {});
      await dataSource.query('DELETE FROM pedidos WHERE tenant_id = $1', [tenantBId]).catch(() => {});
      await dataSource.query('DELETE FROM itens_pedido WHERE tenant_id = $1', [tenantBId]).catch(() => {});
      await dataSource.query('DELETE FROM produtos WHERE tenant_id = $1', [tenantBId]).catch(() => {});
      await dataSource.query('DELETE FROM mesas WHERE tenant_id = $1', [tenantBId]).catch(() => {});
      await dataSource.query('DELETE FROM ambientes WHERE tenant_id = $1', [tenantBId]).catch(() => {});
      await dataSource.query('DELETE FROM turnos_funcionario WHERE tenant_id = $1', [tenantBId]).catch(() => {});
      await dataSource.query('DELETE FROM funcionarios WHERE tenant_id = $1', [tenantBId]).catch(() => {});
      await dataSource.query('DELETE FROM tenants WHERE id = $1', [tenantBId]).catch(() => {});
    });
  });

  // ============================================
  // FASE 10: CHECK-OUT
  // ============================================
  describe('FASE 10 - Check-out operacional', () => {
    it('GARCOM faz check-out', async () => {
      const res = await request(app.getHttpServer())
        .post('/turnos/check-out')
        .set('Authorization', `Bearer ${garcomToken}`)
        .send({ funcionarioId: garcomId });

      expect([200, 201]).toContain(res.status);
      expect(res.body.ativo).toBe(false);
    });

    it('COZINHEIRO faz check-out', async () => {
      const res = await request(app.getHttpServer())
        .post('/turnos/check-out')
        .set('Authorization', `Bearer ${cozinheiroToken}`)
        .send({ funcionarioId: cozinheiroId });

      expect([200, 201]).toContain(res.status);
      expect(res.body.ativo).toBe(false);
    });

    it('CAIXA faz check-out', async () => {
      const res = await request(app.getHttpServer())
        .post('/turnos/check-out')
        .set('Authorization', `Bearer ${caixaToken}`)
        .send({ funcionarioId: caixaId });

      expect([200, 201]).toContain(res.status);
      expect(res.body.ativo).toBe(false);
    });
  });
});
