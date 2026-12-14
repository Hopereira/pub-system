import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { assertSafeTestDatabase } from './helpers/assert-safe-test-database';

describe('POST /caixa/abertura tenant isolation (Op09 synthetic PostgreSQL)', () => {
  let app: INestApplication;
  let db: DataSource;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    assertSafeTestDatabase({
      nodeEnv: process.env.NODE_ENV,
      host: process.env.DB_HOST,
      database: process.env.DB_DATABASE,
      databaseUrl: process.env.DATABASE_URL,
    });

    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
    db = app.get(DataSource);
  }, 60000);

  afterAll(async () => {
    if (db?.isInitialized && tenantIds.length) {
      await db.query('DELETE FROM tenants WHERE id = ANY($1::uuid[])', [tenantIds]);
    }
    if (app) await app.close();
  }, 30000);

  it('permite abrir caixa no turno A e impede A de abrir caixa usando turno B sem efeitos em B', async () => {
    const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
    const tenantRows = await db.query(
      `INSERT INTO tenants (id, nome, slug, plano, status)
       VALUES (gen_random_uuid(), $1, $2, 'PRO', 'ATIVO'),
              (gen_random_uuid(), $3, $4, 'PRO', 'ATIVO') RETURNING id, slug`,
      [`Op09 Caixa A ${suffix}`, `op09-caixa-a-${suffix}`, `Op09 Caixa B ${suffix}`, `op09-caixa-b-${suffix}`],
    );
    const tenantA = tenantRows.find((row: { slug: string }) => row.slug === `op09-caixa-a-${suffix}`)?.id as string;
    const tenantB = tenantRows.find((row: { slug: string }) => row.slug === `op09-caixa-b-${suffix}`)?.id as string;
    tenantIds.push(tenantA, tenantB);

    const password = `Op09Synthetic-${suffix}!`;
    const passwordHash = await bcrypt.hash(password, 4);
    const employees = await db.query(
      `INSERT INTO funcionarios (id, nome, email, senha, cargo, status, tenant_id)
       VALUES (gen_random_uuid(), 'Op09 Admin A', $1, $2, 'ADMIN', 'ATIVO', $3),
              (gen_random_uuid(), 'Op09 Admin B', $4, $2, 'ADMIN', 'ATIVO', $5)
       RETURNING id, email`,
      [`admin-a-${suffix}@op09.local.test`, passwordHash, tenantA, `admin-b-${suffix}@op09.local.test`, tenantB],
    );
    const employeeA = employees.find((row: { email: string }) => row.email === `admin-a-${suffix}@op09.local.test`);
    expect(employeeA).toBeDefined();
    const tokenResponse = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-tenant-id', tenantA)
      .send({ email: employeeA.email, senha: password })
      .expect(201);
    const authToken = tokenResponse.body.access_token as string;

    const shifts = await db.query(
      `INSERT INTO turnos_funcionario (id, tenant_id, funcionario_id, "checkIn", ativo)
       VALUES (gen_random_uuid(), $1, $2, now(), true),
              (gen_random_uuid(), $3, $4, now(), true)
       RETURNING id, tenant_id`,
      [
        tenantA,
        employeeA.id,
        tenantB,
        employees.find((row: { email: string }) => row.email === `admin-b-${suffix}@op09.local.test`)?.id,
      ],
    );
    const turnoA = shifts.find((row: { tenant_id: string }) => row.tenant_id === tenantA)?.id as string;
    const turnoB = shifts.find((row: { tenant_id: string }) => row.tenant_id === tenantB)?.id as string;

    const legitimate = await request(app.getHttpServer())
      .post('/caixa/abertura')
      .set('x-tenant-id', tenantA)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ turnoFuncionarioId: turnoA, valorInicial: 50, observacao: 'Op09 synthetic A' })
      .expect(201);
    expect(legitimate.body.turnoFuncionarioId).toBe(turnoA);

    const beforeB = await db.query(
      `SELECT id, tenant_id, ativo, "checkOut" FROM turnos_funcionario WHERE id = $1`,
      [turnoB],
    );
    const forbidden = await request(app.getHttpServer())
      .post('/caixa/abertura')
      .set('x-tenant-id', tenantA)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ turnoFuncionarioId: turnoB, valorInicial: 75, observacao: 'cross-tenant synthetic attempt' })
      .expect(404);
    expect(forbidden.body.message).toContain('Turno não encontrado');

    const afterB = await db.query(
      `SELECT id, tenant_id, ativo, "checkOut" FROM turnos_funcionario WHERE id = $1`,
      [turnoB],
    );
    expect(afterB).toEqual(beforeB);
    const sideEffects = await db.query(
      `SELECT count(*)::int AS movements FROM movimentacoes_caixa WHERE abertura_caixa_id = $1`,
      [legitimate.body.id],
    );
    expect(sideEffects[0].movements).toBeGreaterThan(0);
    const crossTenantOpenings = await db.query(
      `SELECT count(*)::int AS openings FROM aberturas_caixa WHERE turno_funcionario_id = $1`,
      [turnoB],
    );
    expect(crossTenantOpenings[0].openings).toBe(0);
  }, 30000);
});
