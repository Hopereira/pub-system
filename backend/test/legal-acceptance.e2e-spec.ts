import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { assertSafeTestDatabase } from './helpers/assert-safe-test-database';
import { ActivateLegalVersions111752700000000 } from '../src/database/migrations/1752700000000-ActivateLegalVersions11';

describe('Legal acceptance 1.1 (e2e, synthetic database)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let tenantId: string;
  let userId: string;
  let token: string;
  const priorAcceptanceFlag = process.env.LEGAL_ACCEPTANCE_V2_ENABLED;
  const priorReacceptFlag = process.env.LEGAL_FORCE_REACCEPT;
  const email = `legal-acceptance-${Date.now()}@example.test`;

  beforeAll(async () => {
    process.env.LEGAL_ACCEPTANCE_V2_ENABLED = 'true';
    process.env.LEGAL_FORCE_REACCEPT = 'true';
    // AppModule's ConfigModule snapshots process.env at import time. Import it
    // only after enabling these flags for this synthetic E2E process.
    const { AppModule } = await import('../src/app.module');
    assertSafeTestDatabase({
      nodeEnv: process.env.NODE_ENV,
      host: process.env.DB_HOST,
      database: process.env.DB_DATABASE,
      databaseUrl: process.env.DATABASE_URL,
    });

    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);

    await dataSource.query(`
      CREATE TABLE IF NOT EXISTS legal_documents (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        type varchar(50) NOT NULL,
        version varchar(20) NOT NULL,
        title varchar(255) NOT NULL,
        is_active boolean NOT NULL DEFAULT true,
        effective_date timestamp NOT NULL DEFAULT now(),
        created_at timestamp NOT NULL DEFAULT now(),
        CONSTRAINT uq_legal_doc_type_version UNIQUE (type, version)
      )
    `);
    await dataSource.query(`
      CREATE TABLE IF NOT EXISTS legal_acceptances (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid,
        user_id uuid,
        user_email varchar(255),
        document_id uuid NOT NULL REFERENCES legal_documents(id) ON DELETE RESTRICT,
        document_type varchar(50) NOT NULL,
        document_version varchar(20) NOT NULL,
        accepted_at timestamp NOT NULL DEFAULT now(),
        ip_address varchar(45),
        user_agent text,
        source varchar(100) NOT NULL DEFAULT 'unknown'
      )
    `);

    await dataSource.query(`
      INSERT INTO legal_documents (type, version, title, is_active, effective_date)
      VALUES
        ('TERMS_OF_USE', '1.0', 'Termos de Uso', true, now() - interval '1 day'),
        ('PRIVACY_POLICY', '1.0', 'Política de Privacidade', true, now() - interval '1 day')
      ON CONFLICT (type, version) DO UPDATE
        SET is_active = EXCLUDED.is_active,
            effective_date = EXCLUDED.effective_date
    `);
    const queryRunner = dataSource.createQueryRunner();
    await queryRunner.connect();
    try {
      await new ActivateLegalVersions111752700000000().up(queryRunner);
    } finally {
      await queryRunner.release();
    }

    const tenantRows = await dataSource.query(
      `INSERT INTO tenants (nome, slug, plano, status)
       VALUES ('Synthetic legal acceptance e2e', $1, 'PRO', 'ATIVO') RETURNING id`,
      [`legal-acceptance-${Date.now()}`],
    );
    tenantId = tenantRows[0].id;
    const passwordHash = await bcrypt.hash('SyntheticLegal@123', 10);
    const userRows = await dataSource.query(
      `INSERT INTO funcionarios (nome, email, senha, cargo, tenant_id, status)
       VALUES ('Synthetic Legal Admin', $1, $2, 'ADMIN', $3, 'ATIVO') RETURNING id`,
      [email, passwordHash, tenantId],
    );
    userId = userRows[0].id;

    const oldDocuments = await dataSource.query(
      `SELECT id, type FROM legal_documents WHERE version = '1.0' AND type = ANY($1::varchar[])`,
      [['TERMS_OF_USE', 'PRIVACY_POLICY']],
    );
    for (const document of oldDocuments) {
      await dataSource.query(
        `INSERT INTO legal_acceptances
          (tenant_id, user_id, user_email, document_id, document_type, document_version, accepted_at, source)
         VALUES ($1, $2, $3, $4, $5, '1.0', now() - interval '1 day', 'synthetic_fixture')`,
        [tenantId, userId, email, document.id, document.type],
      );
    }

    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-tenant-id', tenantId)
      .send({ email, senha: 'SyntheticLegal@123' });
    expect(login.status).toBe(201);
    token = login.body.access_token;
  }, 30000);

  afterAll(async () => {
    if (dataSource?.isInitialized && userId) {
      await dataSource.query(`DELETE FROM legal_acceptances WHERE user_id = $1 AND tenant_id = $2`, [userId, tenantId]);
      await dataSource.query(`DELETE FROM funcionarios WHERE id = $1`, [userId]);
      await dataSource.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]);
    }
    if (app) await app.close();
    if (priorAcceptanceFlag === undefined) delete process.env.LEGAL_ACCEPTANCE_V2_ENABLED;
    else process.env.LEGAL_ACCEPTANCE_V2_ENABLED = priorAcceptanceFlag;
    if (priorReacceptFlag === undefined) delete process.env.LEGAL_FORCE_REACCEPT;
    else process.env.LEGAL_FORCE_REACCEPT = priorReacceptFlag;
  }, 30000);

  it('serves current versions and requires the signed-in user to reaccept version 1.1', async () => {
    const versions = await request(app.getHttpServer()).get('/legal/current-versions');
    expect(versions.status).toBe(200);
    expect(versions.body).toEqual(expect.objectContaining({
      termsVersion: '1.1',
      privacyVersion: '1.1',
      forceReaccept: true,
    }));

    const before = await request(app.getHttpServer())
      .get('/legal/acceptances/me')
      .set('Authorization', `Bearer ${token}`);
    expect(before.status).toBe(200);
    expect(before.body.TERMS_OF_USE.version).toBe('1.0');
    expect(before.body.PRIVACY_POLICY.version).toBe('1.0');

    const denied = await request(app.getHttpServer())
      .post('/legal/acceptances')
      .set('Authorization', `Bearer ${token}`)
      .send({ acceptedTerms: true, acceptedPrivacy: false });
    expect(denied.status).toBe(403);

    const accepted = await request(app.getHttpServer())
      .post('/legal/acceptances')
      .set('Authorization', `Bearer ${token}`)
      .set('x-forwarded-for', '192.0.2.15')
      .set('user-agent', 'synthetic-legal-acceptance-e2e')
      .send({ acceptedTerms: true, acceptedPrivacy: true });
    expect(accepted.status).toBe(201);
    expect(accepted.body.termsVersion).toBe('1.1');
    expect(accepted.body.privacyVersion).toBe('1.1');

    const after = await request(app.getHttpServer())
      .get('/legal/acceptances/me')
      .set('Authorization', `Bearer ${token}`);
    expect(after.status).toBe(200);
    expect(after.body.TERMS_OF_USE.version).toBe('1.1');
    expect(after.body.PRIVACY_POLICY.version).toBe('1.1');

    const auditRows = await dataSource.query(
      `SELECT document_type, document_version, user_id, tenant_id, ip_address, user_agent, source
       FROM legal_acceptances
       WHERE user_id = $1 AND tenant_id = $2 AND source = 'authenticated_reaccept'
       ORDER BY document_type`,
      [userId, tenantId],
    );
    expect(auditRows).toHaveLength(2);
    expect(auditRows.map((row: any) => row.document_version)).toEqual(['1.1', '1.1']);
    for (const row of auditRows) {
      expect(row.user_id).toBe(userId);
      expect(row.tenant_id).toBe(tenantId);
      expect(row.ip_address).toBe('192.0.2.15');
      expect(row.user_agent).toBe('synthetic-legal-acceptance-e2e');
    }

    const migration = new ActivateLegalVersions111752700000000();
    const queryRunner = dataSource.createQueryRunner();
    await queryRunner.connect();
    try {
      await migration.down(queryRunner);
    } finally {
      await queryRunner.release();
    }

    const rolledBackVersions = await request(app.getHttpServer()).get('/legal/current-versions');
    expect(rolledBackVersions.status).toBe(200);
    expect(rolledBackVersions.body.termsVersion).toBe('1.0');
    expect(rolledBackVersions.body.privacyVersion).toBe('1.0');
    const auditAfterDown = await dataSource.query(
      `SELECT document_version FROM legal_acceptances
       WHERE user_id = $1 AND tenant_id = $2 AND source = 'authenticated_reaccept'
       ORDER BY document_type`,
      [userId, tenantId],
    );
    expect(auditAfterDown.map((row: any) => row.document_version)).toEqual(['1.1', '1.1']);

    const rollForwardRunner = dataSource.createQueryRunner();
    await rollForwardRunner.connect();
    try {
      await migration.up(rollForwardRunner);
    } finally {
      await rollForwardRunner.release();
    }

    const rolledForwardVersions = await request(app.getHttpServer()).get('/legal/current-versions');
    expect(rolledForwardVersions.status).toBe(200);
    expect(rolledForwardVersions.body.termsVersion).toBe('1.1');
    expect(rolledForwardVersions.body.privacyVersion).toBe('1.1');
    const auditAfterRollForward = await dataSource.query(
      `SELECT document_version FROM legal_acceptances
       WHERE user_id = $1 AND tenant_id = $2 AND source = 'authenticated_reaccept'
       ORDER BY document_type`,
      [userId, tenantId],
    );
    expect(auditAfterRollForward.map((row: any) => row.document_version)).toEqual(['1.1', '1.1']);
  });
});

