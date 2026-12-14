import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { assertSafeTestDatabase } from './helpers/assert-safe-test-database';

describe('POST /caixa/fechamento cash contract (synthetic PostgreSQL)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let tokenA: string;
  let tokenCashierA: string;
  let tenantA: string;
  let tenantB: string;
  let operatorA: string;
  let operatorB: string;
  let cashierA: string;
  let openingA: string;
  let openingB: string;

  const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
  const emailA = `cash-close-a-${suffix}@op41.local.test`;
  const emailB = `cash-close-b-${suffix}@op41.local.test`;
  const emailCashierA = `cash-close-cashier-a-${suffix}@op41.local.test`;
  const password = `Op41Synthetic-${suffix}!`;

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
      new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }),
    );
    await app.init();
    dataSource = app.get(DataSource);

    const tenantRows = await dataSource.query(
      `INSERT INTO tenants (id, nome, slug, plano, status)
       VALUES ($1, $2, $3, 'ENTERPRISE', 'ATIVO'),
              ($4, $5, $6, 'ENTERPRISE', 'ATIVO')
       RETURNING id, slug`,
      [
        randomUUID(), `Cash close A ${suffix}`, `cash-close-a-${suffix}`,
        randomUUID(), `Cash close B ${suffix}`, `cash-close-b-${suffix}`,
      ],
    );
    tenantA = tenantRows.find((row: { slug: string }) => row.slug === `cash-close-a-${suffix}`).id;
    tenantB = tenantRows.find((row: { slug: string }) => row.slug === `cash-close-b-${suffix}`).id;

    const hash = await bcrypt.hash(password, 4);
    const employees = await dataSource.query(
      `INSERT INTO funcionarios (id, nome, email, senha, cargo, status, tenant_id)
       VALUES ($1, 'Cash Close Operator A', $2, $3, 'ADMIN', 'ATIVO', $4),
              ($5, 'Cash Close Operator B', $6, $3, 'ADMIN', 'ATIVO', $7),
              ($8, 'Cash Close Cashier A', $9, $3, 'CAIXA', 'ATIVO', $4)
       RETURNING id, email`,
      [randomUUID(), emailA, hash, tenantA, randomUUID(), emailB, tenantB, randomUUID(), emailCashierA],
    );
    operatorA = employees.find((row: { email: string }) => row.email === emailA).id;
    operatorB = employees.find((row: { email: string }) => row.email === emailB).id;
    cashierA = employees.find((row: { email: string }) => row.email === emailCashierA).id;

    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-tenant-id', tenantA)
      .send({ email: emailA, senha: password })
      .expect(201);
    tokenA = login.body.access_token;
    const cashierLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-tenant-id', tenantA)
      .send({ email: emailCashierA, senha: password })
      .expect(201);
    tokenCashierA = cashierLogin.body.access_token;

    openingA = await createOpening(tenantA, operatorA, 100);
    openingB = await createOpening(tenantB, operatorB, 70);
    await createMovements();
  }, 60000);

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      const tenantIds = [tenantA, tenantB].filter(Boolean);
      if (tenantIds.length) {
        await dataSource.query('DELETE FROM fechamentos_caixa WHERE tenant_id = ANY($1::uuid[])', [tenantIds]);
        await dataSource.query('DELETE FROM sangrias WHERE tenant_id = ANY($1::uuid[])', [tenantIds]);
        await dataSource.query('DELETE FROM movimentacoes_caixa WHERE tenant_id = ANY($1::uuid[])', [tenantIds]);
        await dataSource.query('DELETE FROM aberturas_caixa WHERE tenant_id = ANY($1::uuid[])', [tenantIds]);
        await dataSource.query('DELETE FROM tenants WHERE id = ANY($1::uuid[])', [tenantIds]);
      }
    }
    if (app) await app.close();
  }, 30000);

  async function createOpening(tenantId: string, funcionarioId: string, valorInicial: number): Promise<string> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO aberturas_caixa
         (id, tenant_id, turno_funcionario_id, funcionario_id, "dataAbertura", "horaAbertura", "valorInicial", status)
       VALUES ($1, $2, NULL, $3, CURRENT_DATE, '08:00:00', $4, 'ABERTO')`,
      [id, tenantId, funcionarioId, valorInicial],
    );
    return id;
  }

  async function createMovements(): Promise<void> {
    const insertMovement = (
      tenantId: string,
      openingId: string,
      funcionarioId: string,
      tipo: string,
      formaPagamento: string | null,
      valor: number,
      descricao: string,
    ) => dataSource.query(
      `INSERT INTO movimentacoes_caixa
         (id, tenant_id, abertura_caixa_id, tipo, data, hora, valor, "formaPagamento", descricao, funcionario_id)
       VALUES ($1, $2, $3, $4, CURRENT_DATE, '12:00:00', $5, $6, $7, $8)`,
      [randomUUID(), tenantId, openingId, tipo, valor, formaPagamento, descricao, funcionarioId],
    );

    await insertMovement(tenantA, openingA, operatorA, 'ABERTURA', null, 100, 'Synthetic opening float');
    await insertMovement(tenantA, openingA, operatorA, 'VENDA', 'DINHEIRO', 250, 'Synthetic cash sale');
    await insertMovement(tenantA, openingA, operatorA, 'VENDA', 'PIX', 80, 'Synthetic PIX sale');
    await insertMovement(tenantA, openingA, operatorA, 'VENDA', 'DEBITO', 60, 'Synthetic debit sale');
    await insertMovement(tenantA, openingA, operatorA, 'SUPRIMENTO', 'DINHEIRO', 25, 'Synthetic supply one');
    await insertMovement(tenantA, openingA, operatorA, 'SUPRIMENTO', 'DINHEIRO', 15, 'Synthetic supply two');

    for (const valor of [20, 10]) {
      await dataSource.query(
        `INSERT INTO sangrias
           (id, tenant_id, abertura_caixa_id, turno_funcionario_id, funcionario_id,
            "dataSangria", "horaSangria", valor, motivo)
         VALUES ($1, $2, $3, NULL, $4, CURRENT_DATE, '12:30:00', $5, 'Synthetic withdrawal')`,
        [randomUUID(), tenantA, openingA, operatorA, valor],
      );
    }
  }

  it('persists net cash expectation, tender deltas, gross sales, tenant and opening operator', async () => {
    await request(app.getHttpServer())
      .post('/caixa/fechamento')
      .set('x-tenant-id', tenantA)
      .set('Authorization', `Bearer ${tokenCashierA}`)
      .send({
        aberturaCaixaId: openingA,
        valorInformadoDinheiro: 360,
        valorInformadoPix: 80,
        valorInformadoDebito: 60,
        valorInformadoCredito: 0,
        valorInformadoValeRefeicao: 0,
        valorInformadoValeAlimentacao: 0,
      })
      .expect(403);
    const stillOpen = await dataSource.query(
      `SELECT status FROM aberturas_caixa WHERE id = $1`,
      [openingA],
    );
    expect(stillOpen[0].status).toBe('ABERTO');

    const response = await request(app.getHttpServer())
      .post('/caixa/fechamento')
      .set('x-tenant-id', tenantA)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        aberturaCaixaId: openingA,
        valorInformadoDinheiro: 365,
        valorInformadoPix: 75,
        valorInformadoDebito: 70,
        valorInformadoCredito: 0,
        valorInformadoValeRefeicao: 0,
        valorInformadoValeAlimentacao: 0,
      })
      .expect(201);

    expect(Number(response.body.valorEsperadoDinheiro)).toBe(360);
    expect(Number(response.body.valorEsperadoPix)).toBe(80);
    expect(Number(response.body.valorEsperadoDebito)).toBe(60);
    expect(Number(response.body.valorEsperadoTotal)).toBe(390);
    expect(Number(response.body.valorInformadoTotal)).toBe(510);
    expect(Number(response.body.diferencaDinheiro)).toBe(5);
    expect(Number(response.body.diferencaPix)).toBe(-5);
    expect(Number(response.body.diferencaDebito)).toBe(10);
    expect(Number(response.body.diferencaTotal)).toBe(10);
    expect(response.body.funcionarioId).toBe(operatorA);

    const rows = await dataSource.query(
      `SELECT tenant_id, funcionario_id, "valorEsperadoDinheiro", "valorEsperadoTotal",
              "diferencaTotal", "totalSangrias"
       FROM fechamentos_caixa WHERE abertura_caixa_id = $1`,
      [openingA],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].tenant_id).toBe(tenantA);
    expect(rows[0].funcionario_id).toBe(operatorA);
    expect(Number(rows[0].valorEsperadoDinheiro)).toBe(360);
    expect(Number(rows[0].valorEsperadoTotal)).toBe(390);
    expect(Number(rows[0].diferencaTotal)).toBe(10);
    expect(Number(rows[0].totalSangrias)).toBe(30);
  });

  it('does not close another tenant opening or create cross-tenant effects', async () => {
    await request(app.getHttpServer())
      .post('/caixa/fechamento')
      .set('x-tenant-id', tenantA)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        aberturaCaixaId: openingB,
        valorInformadoDinheiro: 70,
        valorInformadoPix: 0,
        valorInformadoDebito: 0,
        valorInformadoCredito: 0,
        valorInformadoValeRefeicao: 0,
        valorInformadoValeAlimentacao: 0,
      })
      .expect(404);

    const openingRows = await dataSource.query(
      `SELECT status FROM aberturas_caixa WHERE id = $1 AND tenant_id = $2`,
      [openingB, tenantB],
    );
    const closureRows = await dataSource.query(
      `SELECT count(*)::int AS count FROM fechamentos_caixa WHERE abertura_caixa_id = $1`,
      [openingB],
    );
    const closeMovementRows = await dataSource.query(
      `SELECT count(*)::int AS count FROM movimentacoes_caixa
       WHERE abertura_caixa_id = $1 AND tipo = 'FECHAMENTO'`,
      [openingB],
    );
    expect(openingRows).toEqual([{ status: 'ABERTO' }]);
    expect(closureRows[0].count).toBe(0);
    expect(closeMovementRows[0].count).toBe(0);
  });

  it('uses only the authenticated cashier identity for an owned opening', async () => {
    const cashierOpening = await createOpening(tenantA, cashierA, 0);
    await request(app.getHttpServer())
      .post('/caixa/fechamento')
      .set('x-tenant-id', tenantA)
      .set('Authorization', `Bearer ${tokenCashierA}`)
      .send({
        aberturaCaixaId: cashierOpening,
        valorInformadoDinheiro: 0,
        valorInformadoPix: 0,
        valorInformadoDebito: 0,
        valorInformadoCredito: 0,
        valorInformadoValeRefeicao: 0,
        valorInformadoValeAlimentacao: 0,
        forcarFechamento: true,
      })
      .expect(201);
  });
});
