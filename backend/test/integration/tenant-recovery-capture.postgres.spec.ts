import { gunzipSync } from 'zlib';
import { createHash, randomUUID } from 'crypto';
import { writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { In } from 'typeorm';
import { Ambiente, TipoAmbiente } from '../../src/modulos/ambiente/entities/ambiente.entity';
import { Cliente } from '../../src/modulos/cliente/entities/cliente.entity';
import { Comanda, ComandaStatus } from '../../src/modulos/comanda/entities/comanda.entity';
import { Evento } from '../../src/modulos/evento/entities/evento.entity';
import { PaginaEvento } from '../../src/modulos/pagina-evento/entities/pagina-evento.entity';
import { PaymentTransaction, TransactionStatus, TransactionType } from '../../src/modulos/payment/entities/payment-transaction.entity';
import { PaymentGateway } from '../../src/modulos/payment/entities/payment-config.entity';
import { BillingCycle, Subscription, SubscriptionStatus } from '../../src/modulos/payment/entities/subscription.entity';
import { Produto } from '../../src/modulos/produto/entities/produto.entity';
import { Tenant, TenantPlano, TenantStatus } from '../../src/common/tenant/entities/tenant.entity';
import { LocalTenantRecoveryArtifactStore, RecoveryWorkspace, TenantRecoveryArtifactStore } from '../../src/modulos/tenant-recovery/tenant-recovery-artifact-store';
import { TENANT_RECOVERY_CAPTURE_TIMEOUT_CODE, TenantRecoveryCaptureService, TenantRecoveryCaptureTimeoutError } from '../../src/modulos/tenant-recovery/tenant-recovery-capture.service';
import { createPostgresIntegrationContext, PostgresIntegrationContext } from '../helpers/postgres-integration-context';

class TrackingArtifactStore implements TenantRecoveryArtifactStore {
  readonly handles: RecoveryWorkspace[] = [];
  private readonly delegate = new LocalTenantRecoveryArtifactStore();
  async createWorkspace(packageId: string): Promise<RecoveryWorkspace> { const handle = await this.delegate.createWorkspace(packageId); this.handles.push(handle); return handle; }
}

const fingerprint = (value: unknown): string => createHash('sha256').update(JSON.stringify(value, (_key, current) => current instanceof Date ? current.toISOString() : current, 0)).digest('hex');

describe('TenantRecoveryCaptureService (PostgreSQL)', () => {
  let context: PostgresIntegrationContext;
  const createdTenants: string[] = [];
  const tenant = async (suffix: string): Promise<Tenant> => {
    const value = await context.observer.getRepository(Tenant).save({ nome: `Recovery ${suffix}`, slug: `recovery-${suffix}-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE });
    createdTenants.push(value.id); return value;
  };
  const expectReadOnlyTransactionRejectsWrite = async (): Promise<void> => {
    const runner = context.dataSourceA.createQueryRunner();
    const forbiddenId = randomUUID(); const forbiddenSlug = `forbidden-${randomUUID()}`;
    await runner.connect();
    try {
      await runner.startTransaction('REPEATABLE READ');
      await runner.query('SET TRANSACTION READ ONLY');
      expect((await runner.query('SHOW transaction_isolation'))[0].transaction_isolation).toBe('repeatable read');
      expect((await runner.query('SHOW transaction_read_only'))[0].transaction_read_only).toBe('on');
      await expect(runner.query(`INSERT INTO tenants (id, nome, slug, status, plano) VALUES ($1, 'forbidden', $2, 'ATIVO', 'FREE')`, [forbiddenId, forbiddenSlug])).rejects.toThrow();
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      if (!runner.isReleased) await runner.release();
    }
    expect(await context.dataSourceA.query('SELECT 1 AS value')).toEqual([{ value: 1 }]);
    expect(await context.observer.getRepository(Tenant).exist({ where: { id: forbiddenId } })).toBe(false);
  };
  beforeAll(async () => { context = await createPostgresIntegrationContext(); });
  afterAll(async () => {
    if (createdTenants.length) {
      await context.observer.getRepository(PaymentTransaction).delete({ tenantId: In(createdTenants) });
      await context.observer.getRepository(Subscription).delete({ tenantId: In(createdTenants) });
      await context.observer.getRepository(Evento).delete({ tenantId: In(createdTenants) });
      await context.observer.getRepository(Produto).delete({ tenantId: In(createdTenants) });
      await context.observer.getRepository(PaginaEvento).delete({ tenantId: In(createdTenants) });
      await context.observer.getRepository(Ambiente).delete({ tenantId: In(createdTenants) });
      await context.observer.getRepository(Cliente).delete({ tenantId: In(createdTenants) });
      await context.observer.getRepository(Comanda).delete({ tenantId: In(createdTenants) });
      await context.observer.getRepository(Tenant).delete(createdTenants);
    }
    await context.cleanup();
  });

  it('uses one PostgreSQL repeatable-read, read-only snapshot and excludes tenant B plus sensitive values', async () => {
    const [tenantA, tenantB] = await Promise.all([tenant('a'), tenant('b')]);
    const customerA = await context.observer.getRepository(Cliente).save({ tenantId: tenantA.id, cpf: `A${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: 'Cliente A' } as any);
    const customerB = await context.observer.getRepository(Cliente).save({ tenantId: tenantB.id, cpf: `B${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: 'Cliente B' } as any);
    const closeTimestamp = new Date('2026-12-15T14:30:00.000Z');
    const comandaA = await context.observer.getRepository(Comanda).save({ tenantId: tenantA.id, status: ComandaStatus.FECHADA, dataFechamento: closeTimestamp } as any);
    const comandaB = await context.observer.getRepository(Comanda).save({ tenantId: tenantB.id, status: ComandaStatus.FECHADA, dataFechamento: new Date('2026-12-15T15:30:00.000Z') } as any);
    const ambienteA = await context.observer.getRepository(Ambiente).save({ tenantId: tenantA.id, nome: `Preparo A ${randomUUID().slice(0, 8)}`, descricao: 'ambiente relation marker A', tipo: TipoAmbiente.PREPARO, isPontoDeRetirada: false } as any);
    const ambienteB = await context.observer.getRepository(Ambiente).save({ tenantId: tenantB.id, nome: `Preparo B ${randomUUID().slice(0, 8)}`, descricao: 'ambiente relation marker B', tipo: TipoAmbiente.PREPARO, isPontoDeRetirada: false } as any);
    const produtoA = await context.observer.getRepository(Produto).save({ tenantId: tenantA.id, nome: 'Produto A', descricao: 'produto tenant A', preco: 12.34, categoria: 'cozinha', urlImagem: null, ativo: true, ambiente: ambienteA } as any);
    const produtoB = await context.observer.getRepository(Produto).save({ tenantId: tenantB.id, nome: 'Produto B', descricao: 'produto tenant B', preco: 45.67, categoria: 'bar', urlImagem: null, ativo: true, ambiente: ambienteB } as any);
    const paginaEventoA = await context.observer.getRepository(PaginaEvento).save({ tenantId: tenantA.id, titulo: 'Pagina Evento A', urlImagem: null, ativa: true, corPrimaria: '#112233', fonte: 'Inter', tamanhoFonte: 18 } as any);
    const paginaEventoB = await context.observer.getRepository(PaginaEvento).save({ tenantId: tenantB.id, titulo: 'Pagina Evento B', urlImagem: null, ativa: true, corPrimaria: '#445566', fonte: 'Inter', tamanhoFonte: 18 } as any);
    const eventoA = await context.observer.getRepository(Evento).save({ tenantId: tenantA.id, titulo: 'Evento A', descricao: 'evento tenant A', dataEvento: new Date('2026-01-01T20:00:00.000Z'), valor: 20, urlImagem: null, ativo: true, paginaEvento: paginaEventoA } as any);
    const eventoB = await context.observer.getRepository(Evento).save({ tenantId: tenantB.id, titulo: 'Evento B', descricao: 'evento tenant B', dataEvento: new Date('2026-01-02T20:00:00.000Z'), valor: 30, urlImagem: null, ativo: true, paginaEvento: paginaEventoB } as any);
    const subscription = await context.observer.getRepository(Subscription).save({ tenantId: tenantA.id, plano: TenantPlano.FREE, status: SubscriptionStatus.ACTIVE, billingCycle: BillingCycle.MONTHLY, gateway: PaymentGateway.PICPAY, price: 10, metadata: { secretMarker: 'subscription-secret-marker' } } as any);
    const transaction = await context.observer.getRepository(PaymentTransaction).save({ tenantId: tenantA.id, subscriptionId: subscription.id, gateway: PaymentGateway.PICPAY, type: TransactionType.SUBSCRIPTION, status: TransactionStatus.APPROVED, amount: 10, gatewayResponse: { secretMarker: 'gateway-secret-marker' }, metadata: { secretMarker: 'payment-secret-marker' }, clientIdempotencyKey: 'idempotency-secret-marker', ipAddress: '203.0.113.42' } as any);
    const beforePackages = await context.observer.query('SELECT count(*)::int AS count FROM tenant_recovery_packages');
    let isolation = ''; let readOnly = '';
    const result = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: tenantA.id, packageId: `capture-${randomUUID()}`, batchSize: 1, observer: { onTransactionStarted: async (runner) => {
      isolation = (await runner.query('SHOW transaction_isolation'))[0].transaction_isolation;
      readOnly = (await runner.query('SHOW transaction_read_only'))[0].transaction_read_only;
    } } });
    try {
      expect(isolation).toBe('repeatable read'); expect(readOnly).toBe('on');
      const text = (await Promise.all((await result.handle.list()).filter((path) => path.startsWith('database/')).map(async (path) => gunzipSync(await result.handle.read(path)).toString('utf8')))).join('');
      const produtos = gunzipSync(await result.handle.read('database/produtos.jsonl.gz')).toString('utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
      const eventos = gunzipSync(await result.handle.read('database/eventos.jsonl.gz')).toString('utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
      const comandas = gunzipSync(await result.handle.read('database/comandas.jsonl.gz')).toString('utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
      const produtoRow = produtos.find((row) => row.id === produtoA.id);
      const eventoRow = eventos.find((row) => row.id === eventoA.id);
      const comandaRow = comandas.find((row) => row.id === comandaA.id);
      expect(text).toContain(customerA.id); expect(text).toContain(subscription.id); expect(text).toContain(transaction.id);
      expect(text).not.toContain(tenantB.id); expect(text).not.toContain(customerB.id); expect(text).not.toContain(produtoB.id); expect(text).not.toContain(eventoB.id); expect(text).not.toContain(paginaEventoB.id);
      expect(produtoRow).toMatchObject({ id: produtoA.id, tenantId: tenantA.id, ambienteId: ambienteA.id });
      expect(produtoRow).not.toHaveProperty('ambiente'); expect(JSON.stringify(produtoRow)).not.toContain('ambiente relation marker');
      expect(eventoRow).toMatchObject({ id: eventoA.id, tenantId: tenantA.id, paginaEventoId: paginaEventoA.id });
      expect(eventoRow).not.toHaveProperty('paginaEvento'); expect(JSON.stringify(eventoRow)).not.toContain('Pagina Evento A');
      expect(comandaRow).toMatchObject({ id: comandaA.id, tenantId: tenantA.id, dataFechamento: closeTimestamp.toISOString() });
      expect(comandas.map((row) => row.id)).not.toContain(comandaB.id);
      expect(text).not.toContain('gateway-secret-marker'); expect(text).not.toContain('payment-secret-marker'); expect(text).not.toContain('subscription-secret-marker'); expect(text).not.toContain('idempotency-secret-marker'); expect(text).not.toContain('203.0.113.42');
      expect(await context.observer.query('SELECT count(*)::int AS count FROM tenant_recovery_packages')).toEqual(beforePackages);
    } finally { await result.handle.dispose(); }
    await expectReadOnlyTransactionRejectsWrite();
  });

  it('keeps the original snapshot when another connection commits between keyset pages', async () => {
    const owner = await tenant('snapshot');
    const initial = await Promise.all([0, 1, 2].map((index) => context.observer.getRepository(Cliente).save({ tenantId: owner.id, cpf: `S${index}${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: `Inicial ${index}` } as any)));
    let lateId = '';
    const result = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: owner.id, packageId: `snapshot-${randomUUID()}`, batchSize: 1, observer: { onBatchCompleted: async (entityName, count) => {
      if (entityName === 'Cliente' && count === 1 && !lateId) {
        const late = await context.dataSourceB.getRepository(Cliente).save({ tenantId: owner.id, cpf: `L${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: 'Inserido depois do snapshot' } as any);
        lateId = late.id;
      }
    } } });
    try {
      const clienteFile = (await result.handle.list()).find((path) => path === 'database/clientes.jsonl.gz')!;
      const captured = gunzipSync(await result.handle.read(clienteFile)).toString('utf8');
      expect(captured).not.toContain(lateId);
      initial.forEach((item) => expect(captured).toContain(item.id));
      expect(await context.observer.getRepository(Cliente).exist({ where: { id: lateId } })).toBe(true);
    } finally { await result.handle.dispose(); }
  });

  it('uses stable UUID keyset pages without loss, duplication, or tenant leakage', async () => {
    const [owner, other] = await Promise.all([tenant('pages-a'), tenant('pages-b')]);
    const own = await Promise.all(Array.from({ length: 7 }, (_, index) => context.observer.getRepository(Cliente).save({ id: ['f0000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001'][index], tenantId: owner.id, cpf: `P${index}${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: `Página ${index}` } as any)));
    const foreign = await context.observer.getRepository(Cliente).save({ tenantId: other.id, cpf: `B${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: 'Tenant B' } as any);
    const result = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: owner.id, packageId: `pages-${randomUUID()}`, batchSize: 2 });
    try {
      const lines = gunzipSync(await result.handle.read('database/clientes.jsonl.gz')).toString('utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line).id as string);
      const expected = own.map((item) => item.id).sort();
      expect(lines).toEqual(expected); expect(new Set(lines).size).toBe(expected.length); expect(lines).not.toContain(foreign.id);
      expect(result.manifest.entities.find((item) => item.entityName === 'Cliente')?.count).toBe(expected.length);
    } finally { await result.handle.dispose(); }
  });

  it('rolls back and cleans up when PostgreSQL statement_timeout fires', async () => {
    const owner = await tenant('timeout'); const store = new LocalTenantRecoveryArtifactStore();
    await expect(new TenantRecoveryCaptureService(context.dataSourceA, store).capture({ sourceTenantId: owner.id, packageId: `timeout-${randomUUID()}`, timeoutMs: 1_000, observer: { onTransactionStarted: async (runner) => { await runner.query('SELECT pg_sleep(2)'); } } })).rejects.toThrow();
    expect(await context.observer.getRepository(Tenant).exist({ where: { id: owner.id } })).toBe(true);
  });

  it('rolls back and cleans up on an AbortSignal between batches', async () => {
    const owner = await tenant('abort');
    await Promise.all([0, 1, 2].map((index) => context.observer.getRepository(Cliente).save({ tenantId: owner.id, cpf: `C${index}${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: `Cancelamento ${index}` } as any)));
    const controller = new AbortController();
    const reason = new Error('test abort');
    await expect(new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: owner.id, packageId: `abort-${randomUUID()}`, batchSize: 1, signal: controller.signal, observer: { onBatchCompleted: async (entityName) => { if (entityName === 'Cliente') controller.abort(reason); } } })).rejects.toBe(reason);
    expect(await context.observer.getRepository(Tenant).exist({ where: { id: owner.id } })).toBe(true);
  });

  it('captures an empty tenant-scoped entity artifact with zero rows', async () => {
    const owner = await tenant('empty');
    const result = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: owner.id, packageId: `empty-${randomUUID()}` });
    try {
      const descriptor = result.manifest.entities.find((item) => item.entityName === 'PaymentTransaction')!;
      const content = gunzipSync(await result.handle.read(descriptor.path)).toString('utf8');
      expect(content).toBe(''); expect(descriptor.count).toBe(0); expect(descriptor.sizeBytes).toBe((await result.handle.read(descriptor.path)).length);
    } finally { await result.handle.dispose(); }
  });

  it('measures sanitized small, medium, and large synthetic tenant recovery packages', async () => {
    // This workflow uses a fresh disposable PostgreSQL source database and does
    // not apply app migrations. Build only the test entity schema in that guard.
    await context.dataSourceA.synchronize();
    const scenarios = [
      { label: 'small', cpfPrefix: '1', customerCount: 1 },
      { label: 'medium', cpfPrefix: '2', customerCount: 100 },
      { label: 'large', cpfPrefix: '3', customerCount: 1_000 },
    ] as const;
    const measurements = [] as Array<Record<string, unknown>>;

    for (const scenario of scenarios) {
      const owner = await tenant(`size-${scenario.label}`);
      const customers = Array.from({ length: scenario.customerCount }, (_, index) => ({
        tenantId: owner.id,
        cpf: `${scenario.cpfPrefix}${String(index).padStart(10, '0')}`,
        nome: `Synthetic ${scenario.label} customer ${String(index).padStart(5, '0')} ${'fixture'.repeat(8)}`,
      }));
      await context.observer.getRepository(Cliente).save(customers as any, { chunk: 100 });

      const result = await new TenantRecoveryCaptureService(
        context.dataSourceA,
        new LocalTenantRecoveryArtifactStore(),
      ).capture({
        sourceTenantId: owner.id,
        packageId: `size-${scenario.label}-${randomUUID()}`,
      });
      try {
        const artifacts = await Promise.all((await result.handle.list()).sort().map(async (relativePath) => {
          const bytes = await result.handle.read(relativePath);
          return {
            relativePath,
            bytes: bytes.byteLength,
            sha256: createHash('sha256').update(bytes).digest('hex'),
          };
        }));
        const packageDigest = createHash('sha256');
        for (const artifact of artifacts) packageDigest.update(`${artifact.relativePath}\0${artifact.bytes}\0${artifact.sha256}\n`);
        measurements.push({
          scenario: scenario.label,
          syntheticTenant: true,
          syntheticCustomerRows: scenario.customerCount,
          compressedArtifactBytes: artifacts.filter((item) => item.relativePath.endsWith('.gz')).reduce((sum, item) => sum + item.bytes, 0),
          allPackageBytes: artifacts.reduce((sum, item) => sum + item.bytes, 0),
          packageSha256: packageDigest.digest('hex'),
          artifactCount: artifacts.length,
          manifestEntityCount: result.manifest.entities.length,
          evidenceKind: 'synthetic-fixture-size-only-not-tenant-capacity-or-rpo',
        });
      } finally {
        await result.handle.dispose();
      }
    }

    const quotas = [
      { plan: 'BASIC', storageLimitBytes: 1_000_000_000, recoveryPointLimit: 2 },
      { plan: 'PRO', storageLimitBytes: 2_000_000_000, recoveryPointLimit: 5 },
      { plan: 'ENTERPRISE', storageLimitBytes: 5_000_000_000, recoveryPointLimit: 30 },
    ];
    const measurement = {
      evidenceKind: 'synthetic-fixture-size-only-not-tenant-capacity-or-rpo',
      scenarios: measurements,
      planQuotaReferences: quotas,
      measurementMethod: 'sum of persisted gzip artifact bytes plus manifest bytes; per-artifact SHA-256; no row values emitted',
    };
    const outputPath = process.env.TENANT_RECOVERY_PACKAGE_METRICS_PATH;
    if (outputPath) {
      writeFileSync(path.resolve(outputPath), JSON.stringify(measurement, null, 2), { mode: 0o600 });
    }
    console.info(JSON.stringify({ event: 'synthetic-tenant-recovery-package-size', ...measurement }));
    expect(measurements).toHaveLength(scenarios.length);
    expect(measurements.every((item) => typeof item.packageSha256 === 'string')).toBe(true);
  });

  it('captures exactly one tenant-scoped record', async () => {
    const [owner, other] = await Promise.all([tenant('one-a'), tenant('one-b')]);
    const own = await context.observer.getRepository(Cliente).save({ tenantId: owner.id, cpf: `O${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: 'Only A' } as any);
    await context.observer.getRepository(Cliente).save({ tenantId: other.id, cpf: `X${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: 'Only B' } as any);
    const result = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: owner.id, packageId: `one-${randomUUID()}` });
    try { const rows = gunzipSync(await result.handle.read('database/clientes.jsonl.gz')).toString('utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)); expect(rows).toHaveLength(1); expect(rows[0].id).toBe(own.id); expect(rows[0].tenantId).toBe(owner.id); } finally { await result.handle.dispose(); }
  });

  it('captures exactly one full keyset batch without duplication', async () => {
    const owner = await tenant('exact'); const batchSize = 2; const batches: number[] = [];
    const records = await Promise.all([0, 1].map((index) => context.observer.getRepository(Cliente).save({ tenantId: owner.id, cpf: `E${index}${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: `Exact ${index}` } as any)));
    const result = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: owner.id, packageId: `exact-${randomUUID()}`, batchSize, observer: { onBatchCompleted: (name, count) => { if (name === 'Cliente') batches.push(count); } } });
    try { const ids = gunzipSync(await result.handle.read('database/clientes.jsonl.gz')).toString('utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line).id); expect(ids).toEqual(records.map((row) => row.id).sort()); expect(new Set(ids).size).toBe(batchSize); expect(batches).toEqual([batchSize]); } finally { await result.handle.dispose(); }
  });

  it('captures batch size plus one across two keyset pages', async () => {
    const owner = await tenant('plus-one'); const batchSize = 2; const batches: number[] = [];
    const records = await Promise.all([0, 1, 2].map((index) => context.observer.getRepository(Cliente).save({ tenantId: owner.id, cpf: `N${index}${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: `Plus ${index}` } as any)));
    const result = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: owner.id, packageId: `plus-${randomUUID()}`, batchSize, observer: { onBatchCompleted: (name, count) => { if (name === 'Cliente') batches.push(count); } } });
    try { const ids = gunzipSync(await result.handle.read('database/clientes.jsonl.gz')).toString('utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line).id); expect(ids).toEqual(records.map((row) => row.id).sort()); expect(new Set(ids).size).toBe(batchSize + 1); expect(batches).toEqual([batchSize, batchSize + 1]); } finally { await result.handle.dispose(); }
  });

  it('times out the read-only transaction, cleans up, and leaves the pool usable', async () => {
    const owner = await tenant('timeout-pool'); const store = new TrackingArtifactStore(); let isolation = ''; let readOnly = '';
    let failure: unknown;
    try { await new TenantRecoveryCaptureService(context.dataSourceA, store).capture({ sourceTenantId: owner.id, packageId: `timeout-pool-${randomUUID()}`, timeoutMs: 500, observer: { onTransactionStarted: async (runner) => { isolation = (await runner.query('SHOW transaction_isolation'))[0].transaction_isolation; readOnly = (await runner.query('SHOW transaction_read_only'))[0].transaction_read_only; await runner.query('SELECT pg_sleep(2)'); } } }); } catch (error) { failure = error; }
    expect(failure).toBeInstanceOf(TenantRecoveryCaptureTimeoutError);
    const timeoutError = failure as TenantRecoveryCaptureTimeoutError;
    expect(timeoutError.code).toBe(TENANT_RECOVERY_CAPTURE_TIMEOUT_CODE); expect(timeoutError.message).toBe('Tenant recovery capture timed out.');
    const exposed = JSON.stringify({ name: timeoutError.name, code: timeoutError.code, message: timeoutError.message }).toLowerCase();
    for (const marker of ['pg_sleep', 'select', 'statement_timeout', 'postgres', 'database_url', process.env.DB_HOST, process.env.DB_DATABASE].filter(Boolean)) expect(exposed).not.toContain(marker!.toLowerCase());
    expect(isolation).toBe('repeatable read'); expect(readOnly).toBe('on');
    expect(store.handles).toHaveLength(1); await expect(store.handles[0].read('manifest.json')).rejects.toThrow(); expect(await store.handles[0].list()).toEqual([]);
    expect(await context.dataSourceA.query('SELECT 1 AS value')).toEqual([{ value: 1 }]);
    expect(await context.observer.getRepository(Tenant).exist({ where: { id: owner.id } })).toBe(true);
  });

  it('does not mutate domain tables or tenant recovery package records', async () => {
    const owner = await tenant('fingerprint');
    const customer = await context.observer.getRepository(Cliente).save({ tenantId: owner.id, cpf: `F${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: 'Fingerprint customer' } as any);
    const subscription = await context.observer.getRepository(Subscription).save({ tenantId: owner.id, plano: TenantPlano.FREE, status: SubscriptionStatus.ACTIVE, billingCycle: BillingCycle.MONTHLY, gateway: PaymentGateway.PICPAY, price: 10 } as any);
    const payment = await context.observer.getRepository(PaymentTransaction).save({ tenantId: owner.id, subscriptionId: subscription.id, gateway: PaymentGateway.PICPAY, type: TransactionType.SUBSCRIPTION, status: TransactionStatus.APPROVED, amount: 10 } as any);
    const snapshot = async () => ({ tenants: await context.observer.getRepository(Tenant).findBy({ id: owner.id }), customers: await context.observer.getRepository(Cliente).findBy({ id: customer.id }), subscriptions: await context.observer.getRepository(Subscription).findBy({ id: subscription.id }), payments: await context.observer.getRepository(PaymentTransaction).findBy({ id: payment.id }), packages: await context.observer.query('SELECT id, status, source_tenant_id, created_at, updated_at FROM tenant_recovery_packages WHERE source_tenant_id = $1 ORDER BY id', [owner.id]) });
    const before = await snapshot(); const result = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({ sourceTenantId: owner.id, packageId: `fingerprint-${randomUUID()}` });
    try { expect(fingerprint(await snapshot())).toBe(fingerprint(before)); } finally { await result.handle.dispose(); }
  });
});
