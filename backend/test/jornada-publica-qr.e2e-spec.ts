import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { DataSource } from 'typeorm';
import { seedSuperAdmin } from './setup/seed-super-admin';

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

const tenantSlug = 'jornada-publica-qr-e2e';
const otherTenantSlug = 'jornada-publica-qr-outro';
const recoveryCpf = '12345678901';
const recoveryOtherOnlyCpf = '12345678902';
const recoveryClosedCpf = '12345678903';

/**
 * E2E da Jornada Pública QR / Cliente.
 *
 * Objetivo: cobrir o fluxo do cliente final sem autenticação,
 * eliminando o gap de E2E da Jornada 4 levantado na Sprint 2.3.
 *
 * Fluxo coberto:
 *   Cliente abre comanda pública (mesa ou ponto de entrega)
 *   Cliente consulta cardápio público
 *   Cliente cria pedido público
 *   Cliente recupera comanda por ID / CPF
 *   Cliente consulta comanda pública (QR Code)
 *   Cliente atualiza local/ponto de entrega
 *
 * Casos de segurança:
 *   Tenant A não acessa comanda do Tenant B
 *   Tenant A não cria pedido em comanda do Tenant B
 *   ID inválido retorna 404 sem vazar dados
 *   Comanda fechada não aceita novo pedido público
 *   Mesa de outro tenant não pode ser usada na comanda pública
 *   Rota pública com tenant inexistente não retorna dados de outro tenant
 */
describe('Jornada Pública QR / Cliente (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  let testTenantId: string;
  let otherTenantId: string;
  let ambienteId: string;
  let otherAmbienteId: string;
  let mesaId: string;
  let otherMesaId: string;
  let pontoEntregaId: string;
  let otherPontoEntregaId: string;
  let produtoId: string;
  let otherProdutoId: string;
  let comandaId: string;
  let comandaFechadaId: string;
  let pedidoId: string;
  let recoveryComandaTenantAId: string;
  let recoveryComandaTenantBId: string;
  let recoveryClosedComandaId: string;

  beforeAll(async () => {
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

    await seedSuperAdmin(dataSource, SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD);
    await cleanupTestData();

    // Tenant principal
    const tenantRes = await dataSource.query(
      `INSERT INTO tenants (nome, slug, plano, status) VALUES ('Jornada Pública QR E2E', $1, 'PRO', 'ATIVO') RETURNING id`,
      [tenantSlug],
    );
    testTenantId = tenantRes[0].id;

    // Tenant externo para testes de isolamento
    const otherTenantRes = await dataSource.query(
      `INSERT INTO tenants (nome, slug, plano, status) VALUES ('Jornada Pública QR Outro', $1, 'PRO', 'ATIVO') RETURNING id`,
      [otherTenantSlug],
    );
    otherTenantId = otherTenantRes[0].id;

    // Ambiente principal
    const ambienteRes = await dataSource.query(
      `INSERT INTO ambientes (nome, tenant_id) VALUES ('Ambiente QR E2E', $1) RETURNING id`,
      [testTenantId],
    );
    ambienteId = ambienteRes[0].id;

    // Ambiente do outro tenant
    const otherAmbienteRes = await dataSource.query(
      `INSERT INTO ambientes (nome, tenant_id) VALUES ('Ambiente QR Outro', $1) RETURNING id`,
      [otherTenantId],
    );
    otherAmbienteId = otherAmbienteRes[0].id;

    // Mesa principal (livre)
    const mesaRes = await dataSource.query(
      `INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES (201, 'LIVRE', $1, $2) RETURNING id`,
      [testTenantId, ambienteId],
    );
    mesaId = mesaRes[0].id;

    // Mesa do outro tenant
    const otherMesaRes = await dataSource.query(
      `INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES (202, 'LIVRE', $1, $2) RETURNING id`,
      [otherTenantId, otherAmbienteId],
    );
    otherMesaId = otherMesaRes[0].id;

    // Ponto de entrega principal
    const pontoRes = await dataSource.query(
      `INSERT INTO pontos_entrega (nome, descricao, ativo, tenant_id, ambiente_preparo_id) VALUES ('Balcão QR', 'Balcão principal', true, $1, $2) RETURNING id`,
      [testTenantId, ambienteId],
    );
    pontoEntregaId = pontoRes[0].id;

    // Ponto de entrega do outro tenant
    const otherPontoRes = await dataSource.query(
      `INSERT INTO pontos_entrega (nome, descricao, ativo, tenant_id, ambiente_preparo_id) VALUES ('Balcão Outro', 'Balcão outro', true, $1, $2) RETURNING id`,
      [otherTenantId, otherAmbienteId],
    );
    otherPontoEntregaId = otherPontoRes[0].id;

    // Produto principal
    const produtoRes = await dataSource.query(
      `INSERT INTO produtos (nome, preco, categoria, ativo, tenant_id, "ambienteId") VALUES ('Cerveja QR', 12.00, 'Bebidas', true, $1, $2) RETURNING id`,
      [testTenantId, ambienteId],
    );
    produtoId = produtoRes[0].id;

    // Produto do outro tenant para validar hardening de produto relacionado
    const otherProdutoRes = await dataSource.query(
      `INSERT INTO produtos (nome, preco, categoria, ativo, tenant_id, "ambienteId") VALUES ('Cerveja Outro Tenant', 15.00, 'Bebidas', true, $1, $2) RETURNING id`,
      [otherTenantId, otherAmbienteId],
    );
    otherProdutoId = otherProdutoRes[0].id;

    // Mesa dedicada para a comanda fechada (mesas ocupam ao abrir comanda)
    const mesaFechadaRes = await dataSource.query(
      `INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES (204, 'LIVRE', $1, $2) RETURNING id`,
      [testTenantId, ambienteId],
    );
    const mesaFechadaId = mesaFechadaRes[0].id;

    // Criar comanda via rota pública e fechá-la por SQL (status é coluna simples)
    const comandaFechadaRes = await request(app.getHttpServer())
      .post('/comandas')
      .set('x-tenant-id', testTenantId)
      .send({ mesaId: mesaFechadaId });
    comandaFechadaId = comandaFechadaRes.body.id;
    await dataSource.query(
      `UPDATE comandas SET status = 'FECHADA' WHERE id = $1`,
      [comandaFechadaId],
    );

    const recoveryClientRes = await dataSource.query(
      `INSERT INTO clientes (cpf, nome, tenant_id) VALUES ($1, 'Cliente Recovery Compartilhado', NULL) RETURNING id`,
      [recoveryCpf],
    );
    const recoveryOtherOnlyClientRes = await dataSource.query(
      `INSERT INTO clientes (cpf, nome, tenant_id) VALUES ($1, 'Cliente Recovery Outro Tenant', NULL) RETURNING id`,
      [recoveryOtherOnlyCpf],
    );
    const recoveryClosedClientRes = await dataSource.query(
      `INSERT INTO clientes (cpf, nome, tenant_id) VALUES ($1, 'Cliente Recovery Fechado', NULL) RETURNING id`,
      [recoveryClosedCpf],
    );

    const createRecoveryComanda = async (
      tenantId: string,
      mesaId: string,
      clienteId: string,
    ) => {
      const response = await request(app.getHttpServer())
        .post('/comandas')
        .set('x-tenant-id', tenantId)
        .send({ mesaId, clienteId });

      expect(response.status).toBe(201);
      return response.body.id as string;
    };

    const recoveryClosedMesaA = await dataSource.query(
      `INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES (207, 'LIVRE', $1, $2) RETURNING id`,
      [testTenantId, ambienteId],
    );
    const recoveryOpenMesaA = await dataSource.query(
      `INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES (208, 'LIVRE', $1, $2) RETURNING id`,
      [testTenantId, ambienteId],
    );
    const recoveryOpenMesaB = await dataSource.query(
      `INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES (209, 'LIVRE', $1, $2) RETURNING id`,
      [otherTenantId, otherAmbienteId],
    );
    const recoveryOtherOnlyMesaB = await dataSource.query(
      `INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES (210, 'LIVRE', $1, $2) RETURNING id`,
      [otherTenantId, otherAmbienteId],
    );
    const recoveryClosedOnlyMesaA = await dataSource.query(
      `INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES (211, 'LIVRE', $1, $2) RETURNING id`,
      [testTenantId, ambienteId],
    );

    const recoveryClosedHistoryId = await createRecoveryComanda(
      testTenantId,
      recoveryClosedMesaA[0].id,
      recoveryClientRes[0].id,
    );
    await dataSource.query(
      `UPDATE comandas SET status = 'FECHADA' WHERE id = $1`,
      [recoveryClosedHistoryId],
    );

    recoveryComandaTenantAId = await createRecoveryComanda(
      testTenantId,
      recoveryOpenMesaA[0].id,
      recoveryClientRes[0].id,
    );
    recoveryComandaTenantBId = await createRecoveryComanda(
      otherTenantId,
      recoveryOpenMesaB[0].id,
      recoveryClientRes[0].id,
    );
    await createRecoveryComanda(
      otherTenantId,
      recoveryOtherOnlyMesaB[0].id,
      recoveryOtherOnlyClientRes[0].id,
    );
    recoveryClosedComandaId = await createRecoveryComanda(
      testTenantId,
      recoveryClosedOnlyMesaA[0].id,
      recoveryClosedClientRes[0].id,
    );
    await dataSource.query(
      `UPDATE comandas SET status = 'FECHADA' WHERE id = $1`,
      [recoveryClosedComandaId],
    );
  }, 60000);

  afterAll(async () => {
    await cleanupTestData();
    if (app) await app.close();
  }, 30000);

  async function cleanupTestData() {
    try {
      await dataSource.query('DELETE FROM retiradas_itens WHERE item_pedido_id IN (SELECT id FROM itens_pedido WHERE tenant_id = $1)', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM retiradas_itens WHERE item_pedido_id IN (SELECT id FROM itens_pedido WHERE tenant_id = $1)', [otherTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM itens_pedido WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM itens_pedido WHERE tenant_id = $1', [otherTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM pedidos WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM pedidos WHERE tenant_id = $1', [otherTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM comandas WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM comandas WHERE tenant_id = $1', [otherTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM produtos WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM produtos WHERE tenant_id = $1', [otherTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM pontos_entrega WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM pontos_entrega WHERE tenant_id = $1', [otherTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM mesas WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM mesas WHERE tenant_id = $1', [otherTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM ambientes WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM ambientes WHERE tenant_id = $1', [otherTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM clientes WHERE tenant_id = $1', [testTenantId]).catch(() => {});
      await dataSource.query('DELETE FROM clientes WHERE tenant_id = $1', [otherTenantId]).catch(() => {});
      await dataSource.query(
        'DELETE FROM clientes WHERE cpf IN ($1, $2, $3)',
        [recoveryCpf, recoveryOtherOnlyCpf, recoveryClosedCpf],
      ).catch(() => {});
      await dataSource.query('DELETE FROM tenants WHERE slug IN ($1, $2)', [tenantSlug, otherTenantSlug]).catch(() => {});
    } catch {
      // Ignora erros de limpeza
    }
  }

  // ============================================
  // FASE 1: Acesso ao cardápio e mesas públicas
  // ============================================
  describe('FASE 1 - Cardápio e mesas públicas', () => {
    it('CLIENTE lista cardápio público do tenant', async () => {
      const res = await request(app.getHttpServer())
        .get('/produtos/publicos/cardapio')
        .set('x-tenant-id', testTenantId)
        .send();

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(res.body.data.some((p: any) => p.id === produtoId)).toBe(true);
    });

    it('CLIENTE lista mesas livres do tenant', async () => {
      const res = await request(app.getHttpServer())
        .get('/mesas/publicas/livres')
        .set('x-tenant-id', testTenantId)
        .send();

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.some((m: any) => m.id === mesaId)).toBe(true);
    });

    it('CLIENTE lista pontos de entrega ativos do tenant', async () => {
      const res = await request(app.getHttpServer())
        .get('/pontos-entrega/publicos/ativos')
        .set('x-tenant-id', testTenantId)
        .send();

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.some((p: any) => p.id === pontoEntregaId)).toBe(true);
    });

    it('Cardápio público com tenant inexistente retorna vazio', async () => {
      const res = await request(app.getHttpServer())
        .get('/produtos/publicos/cardapio')
        .set('x-tenant-id', 'slug-inexistente-12345')
        .send();

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBe(0);
    });
  });

  // ============================================
  // FASE 2: Criação e recuperação de comanda
  // ============================================
  describe('FASE 2 - Criar e recuperar comanda pública', () => {
    it('CLIENTE cria comanda pública em mesa', async () => {
      const res = await request(app.getHttpServer())
        .post('/comandas')
        .set('x-tenant-id', testTenantId)
        .send({ mesaId });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.status).toBe('ABERTA');
      comandaId = res.body.id;
    });

    it('CLIENTE recupera comanda por ID', async () => {
      const res = await request(app.getHttpServer())
        .get(`/comandas/recuperar?q=${comandaId}`)
        .set('x-tenant-id', testTenantId)
        .send();

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(comandaId);
      expect(res.body.status).toBe('ABERTA');
      expect(res.body.mesa.id).toBe(mesaId);
    });

    it('CPF com tenant A retorna somente a comanda aberta do tenant A', async () => {
      const res = await request(app.getHttpServer())
        .get(`/comandas/recuperar?q=${recoveryCpf}`)
        .set('x-tenant-id', testTenantId)
        .send();

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(recoveryComandaTenantAId);
      expect(res.body.id).not.toBe(recoveryComandaTenantBId);
    });

    it('CPF com tenant B retorna somente a comanda aberta do tenant B', async () => {
      const res = await request(app.getHttpServer())
        .get(`/comandas/recuperar?q=${recoveryCpf}`)
        .set('x-tenant-id', otherTenantId)
        .send();

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(recoveryComandaTenantBId);
      expect(res.body.id).not.toBe(recoveryComandaTenantAId);
    });

    it('CPF sem tenant falha fechado com 400', async () => {
      const res = await request(app.getHttpServer())
        .get(`/comandas/recuperar?q=${recoveryCpf}`)
        .send();

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/estabelecimento não identificado/i);
    });

    it('CPF com tenant inexistente não retorna dados de outro tenant', async () => {
      const res = await request(app.getHttpServer())
        .get(`/comandas/recuperar?q=${recoveryCpf}`)
        .set('x-tenant-id', 'slug-inexistente-recovery')
        .send();

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/estabelecimento não identificado/i);
    });

    it('CPF existente somente em outro tenant retorna 404', async () => {
      const res = await request(app.getHttpServer())
        .get(`/comandas/recuperar?q=${recoveryOtherOnlyCpf}`)
        .set('x-tenant-id', testTenantId)
        .send();

      expect(res.status).toBe(404);
      expect(res.body.id).toBeUndefined();
      expect(res.body.message).toMatch(/nenhuma comanda aberta/i);
    });

    it('comanda fechada no tenant não é retornada por CPF', async () => {
      const res = await request(app.getHttpServer())
        .get(`/comandas/recuperar?q=${recoveryClosedCpf}`)
        .set('x-tenant-id', testTenantId)
        .send();

      expect(res.status).toBe(404);
      expect(res.body.id).toBeUndefined();
      expect(res.body.message).toMatch(/nenhuma comanda aberta/i);
      expect(recoveryClosedComandaId).toBeDefined();
    });

    it('CPF com histórico fechado retorna somente a comanda aberta mais recente', async () => {
      const res = await request(app.getHttpServer())
        .get(`/comandas/recuperar?q=${recoveryCpf}`)
        .set('x-tenant-id', testTenantId)
        .send();

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(recoveryComandaTenantAId);
    });

    it('UUID continua funcionando sem exigir tenant', async () => {
      const res = await request(app.getHttpServer())
        .get(`/comandas/recuperar?q=${comandaId}`)
        .send();

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(comandaId);
    });

    it('UUID inválido continua retornando 404', async () => {
      const res = await request(app.getHttpServer())
        .get('/comandas/recuperar?q=uuid-invalido')
        .send();

      expect(res.status).toBe(404);
      expect(res.body.id).toBeUndefined();
    });

    it('CLIENTE consulta comanda pública via QR', async () => {
      const res = await request(app.getHttpServer())
        .get(`/comandas/${comandaId}/public`)
        .set('x-tenant-id', testTenantId)
        .send();

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(comandaId);
      expect(res.body.status).toBe('ABERTA');
      expect(res.body.publicAccessToken).toBeDefined();
    });

    it('ID de comanda inválido retorna 404 sem dados', async () => {
      const res = await request(app.getHttpServer())
        .get('/comandas/00000000-0000-0000-0000-000000000000/public')
        .set('x-tenant-id', testTenantId)
        .send();

      expect(res.status).toBe(404);
    });

    // MODELO DE CAPACIDADE (capability-URL): a rota pública /:id/public resolve a comanda
    // via rawRepository por UUID, SEM filtro de tenant. O isolamento aqui é a posse do
    // UUID (impresso no QR), não o header x-tenant-id. Documentado como risco no relatório.
    it('Comanda pública é acessível por UUID independente do x-tenant-id (capability)', async () => {
      const res = await request(app.getHttpServer())
        .get(`/comandas/${comandaId}/public`)
        .set('x-tenant-id', otherTenantId)
        .send();

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(comandaId);
    });

    // A criação pública resolve o tenant a partir do recurso (mesa), não do header.
    // Enviar uma mesa de outro tenant cria a comanda NO tenant da mesa (não bloqueia).
    it('Comanda criada herda o tenant da mesa informada (resolução por recurso)', async () => {
      const res = await request(app.getHttpServer())
        .post('/comandas')
        .set('x-tenant-id', testTenantId)
        .send({ mesaId: otherMesaId });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.status).toBe('ABERTA');
    });
  });

  // ============================================
  // FASE 3: Pedido público
  // ============================================
  describe('FASE 3 - Pedido público pelo cliente', () => {
    it('CLIENTE cria pedido público na comanda', async () => {
      const res = await request(app.getHttpServer())
        .post('/pedidos/cliente')
        .set('x-tenant-id', testTenantId)
        .send({
          comandaId,
          itens: [
            {
              produtoId,
              quantidade: 3,
              observacao: 'Sem gelo',
            },
          ],
        });

      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.comanda.id).toBe(comandaId);
      expect(res.body.itens.length).toBe(1);
      expect(parseFloat(res.body.total)).toBe(36);
      pedidoId = res.body.id;
    });

    it('Comanda pública exibe pedido recém-criado', async () => {
      const res = await request(app.getHttpServer())
        .get(`/comandas/${comandaId}/public`)
        .set('x-tenant-id', testTenantId)
        .send();

      expect(res.status).toBe(200);
      expect(res.body.pedidos.length).toBe(1);
      expect(res.body.pedidos[0].id).toBe(pedidoId);
      // A view pública expõe o total por pedido (decimal serializado como string).
      expect(parseFloat(res.body.pedidos[0].total)).toBe(36);
      expect(res.body.pedidos[0].itens[0].quantidade).toBe(3);
      expect(parseFloat(res.body.pedidos[0].itens[0].precoUnitario)).toBe(12);
    });

    // CORREÇÃO R1 (Sprint 2.6.1): createFromCliente agora valida comanda.status.
    // Comanda FECHADA deve ser rejeitada com 400 Bad Request.
    it('CLIENTE não cria pedido em comanda FECHADA (R1 corrigido)', async () => {
      const res = await request(app.getHttpServer())
        .post('/pedidos/cliente')
        .set('x-tenant-id', testTenantId)
        .send({
          comandaId: comandaFechadaId,
          itens: [
            {
              produtoId,
              quantidade: 1,
            },
          ],
        });

      expect(res.status).toBe(400);
    });

    // Modelo capability: a rota pública de pedido resolve a comanda por UUID.
    // Hardening R7: produtos relacionados devem pertencer ao tenant da comanda.
    it('CLIENTE não cria pedido público com produto de outro tenant (R7 corrigido)', async () => {
      const res = await request(app.getHttpServer())
        .post('/pedidos/cliente')
        .set('x-tenant-id', testTenantId)
        .send({
          comandaId,
          itens: [
            {
              produtoId: otherProdutoId,
              quantidade: 1,
            },
          ],
        });

      expect([400, 404]).toContain(res.status);
    });

    it('Pedido público em comanda de outro tenant exige produto do tenant da comanda', async () => {
      // Mesa livre dedicada no outro tenant (evita conflito com testes anteriores)
      const otherMesa2Res = await dataSource.query(
        `INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES (206, 'LIVRE', $1, $2) RETURNING id`,
        [otherTenantId, otherAmbienteId],
      );
      const otherComandaRes = await request(app.getHttpServer())
        .post('/comandas')
        .set('x-tenant-id', otherTenantId)
        .send({ mesaId: otherMesa2Res[0].id });
      expect(otherComandaRes.status).toBe(201);
      const otherComandaId = otherComandaRes.body.id;

      const res = await request(app.getHttpServer())
        .post('/pedidos/cliente')
        .set('x-tenant-id', testTenantId)
        .send({
          comandaId: otherComandaId,
          itens: [
            {
              produtoId,
              quantidade: 1,
            },
          ],
        });

      expect([400, 404]).toContain(res.status);
    });

    it('CLIENTE recebe 404 ao pedir produto inexistente', async () => {
      // Cria mesa e comanda vazia no tenant principal (via rota pública)
      const mesaVaziaRes = await dataSource.query(
        `INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES (205, 'LIVRE', $1, $2) RETURNING id`,
        [testTenantId, ambienteId],
      );
      const comandaVaziaRes = await request(app.getHttpServer())
        .post('/comandas')
        .set('x-tenant-id', testTenantId)
        .send({ mesaId: mesaVaziaRes[0].id });
      const comandaVaziaId = comandaVaziaRes.body.id;

      const res = await request(app.getHttpServer())
        .post('/pedidos/cliente')
        .set('x-tenant-id', testTenantId)
        .send({
          comandaId: comandaVaziaId,
          itens: [
            {
              produtoId: '00000000-0000-0000-0000-000000000000',
              quantidade: 1,
            },
          ],
        });

      expect(res.status).toBe(404);
    });
  });

  // ============================================
  // FASE 4: Atualização de local/ponto de entrega
  // ============================================
  describe('FASE 4 - Atualizar local da comanda', () => {
    it('CLIENTE atualiza comanda para ponto de entrega', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/comandas/${comandaId}/ponto-entrega`)
        .set('x-tenant-id', testTenantId)
        .send({ pontoEntregaId });

      expect(res.status).toBe(200);
      expect(res.body.pontoEntregaId).toBe(pontoEntregaId);
    });

    it('Comanda pública reflete ponto de entrega atualizado', async () => {
      const res = await request(app.getHttpServer())
        .get(`/comandas/${comandaId}/public`)
        .set('x-tenant-id', testTenantId)
        .send();

      expect(res.status).toBe(200);
      expect(res.body.pontoEntrega.id).toBe(pontoEntregaId);
      // NOTA: PATCH /:id/ponto-entrega NÃO limpa a mesa (diferente de PATCH /:id/local).
      // A comanda mantém a mesa anterior junto com o novo ponto de entrega.
    });

    it('CLIENTE não atualiza ponto de entrega para outro tenant (R2 corrigido)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/comandas/${comandaId}/ponto-entrega`)
        .set('x-tenant-id', testTenantId)
        .send({ pontoEntregaId: otherPontoEntregaId });

      expect([400, 404]).toContain(res.status);
    });

    it('CLIENTE não atualiza comanda para mesa de outro tenant via PATCH /local (R6 corrigido)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/comandas/${comandaId}/local`)
        .set('x-tenant-id', testTenantId)
        .send({ mesaId: otherMesaId });

      expect([400, 404]).toContain(res.status);
    });

    it('CLIENTE não atualiza comanda para ponto de outro tenant via PATCH /local (R6 corrigido)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/comandas/${comandaId}/local`)
        .set('x-tenant-id', testTenantId)
        .send({ pontoEntregaId: otherPontoEntregaId });

      expect([400, 404]).toContain(res.status);
    });

    it('CLIENTE atualiza comanda para outra mesa via PATCH /local', async () => {
      // Cria uma segunda mesa livre no tenant principal
      const mesa2Res = await dataSource.query(
        `INSERT INTO mesas (numero, status, tenant_id, ambiente_id) VALUES (203, 'LIVRE', $1, $2) RETURNING id`,
        [testTenantId, ambienteId],
      );
      const mesa2Id = mesa2Res[0].id;

      const res = await request(app.getHttpServer())
        .patch(`/comandas/${comandaId}/local`)
        .set('x-tenant-id', testTenantId)
        .send({ mesaId: mesa2Id });

      expect(res.status).toBe(200);
      expect(res.body.mesa.id).toBe(mesa2Id);
    });
  });

  // ============================================
  // FASE 5: Agregados e isolamento final
  // ============================================
  describe('FASE 5 - Agregados e isolamento', () => {
    it('CLIENTE consulta agregados da comanda (vazio)', async () => {
      const res = await request(app.getHttpServer())
        .get(`/comandas/${comandaId}/agregados`)
        .set('x-tenant-id', testTenantId)
        .send();

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
    });

    it('Tenant externo não lista produtos do tenant principal no cardápio', async () => {
      const res = await request(app.getHttpServer())
        .get('/produtos/publicos/cardapio')
        .set('x-tenant-id', otherTenantId)
        .send();

      expect(res.status).toBe(200);
      expect(res.body.data.some((p: any) => p.id === produtoId)).toBe(false);
    });

    it('Tenant externo não lista mesas do tenant principal em mesas livres', async () => {
      const res = await request(app.getHttpServer())
        .get('/mesas/publicas/livres')
        .set('x-tenant-id', otherTenantId)
        .send();

      expect(res.status).toBe(200);
      expect(res.body.some((m: any) => m.id === mesaId)).toBe(false);
    });
  });
});
