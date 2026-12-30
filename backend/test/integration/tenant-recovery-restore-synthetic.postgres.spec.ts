import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { DataSource, In, QueryRunner } from 'typeorm';
import { Cliente } from '../../src/modulos/cliente/entities/cliente.entity';
import { LifecycleType, Tenant, TenantPlano, TenantStatus } from '../../src/common/tenant/entities/tenant.entity';
import { Ambiente } from '../../src/modulos/ambiente/entities/ambiente.entity';
import { Mesa } from '../../src/modulos/mesa/entities/mesa.entity';
import { Produto } from '../../src/modulos/produto/entities/produto.entity';
import { Empresa } from '../../src/modulos/empresa/entities/empresa.entity';
import { PontoEntrega } from '../../src/modulos/ponto-entrega/entities/ponto-entrega.entity';
import { Evento } from '../../src/modulos/evento/entities/evento.entity';
import { Cargo } from '../../src/modulos/funcionario/enums/cargo.enum';
import { FuncionarioStatus } from '../../src/modulos/funcionario/enums/funcionario-status.enum';
import { Funcionario } from '../../src/modulos/funcionario/entities/funcionario.entity';
import { Pedido } from '../../src/modulos/pedido/entities/pedido.entity';
import { ItemPedido } from '../../src/modulos/pedido/entities/item-pedido.entity';
import { TurnoFuncionario } from '../../src/modulos/turno/entities/turno-funcionario.entity';
import { AberturaCaixa, StatusCaixa } from '../../src/modulos/caixa/entities/abertura-caixa.entity';
import { PaginaEvento } from '../../src/modulos/pagina-evento/entities/pagina-evento.entity';
import { PaymentTransaction, TransactionStatus, TransactionType } from '../../src/modulos/payment/entities/payment-transaction.entity';
import { PaymentGateway } from '../../src/modulos/payment/entities/payment-config.entity';
import { BillingCycle, Subscription, SubscriptionStatus } from '../../src/modulos/payment/entities/subscription.entity';
import { TenantRecoveryCaptureService } from '../../src/modulos/tenant-recovery/tenant-recovery-capture.service';
import { TenantRecoveryAdmissionDataSource } from '../../src/modulos/tenant-recovery/tenant-recovery-admission-data-source';
import { LocalTenantRecoveryArtifactStore } from '../../src/modulos/tenant-recovery/tenant-recovery-artifact-store';
import { TenantRecoveryIntegrityVerifier } from '../../src/modulos/tenant-recovery/tenant-recovery-integrity-verifier';
import { TenantRecoveryMaintenanceCoordinator } from '../../src/modulos/tenant-recovery/tenant-recovery-maintenance-coordinator';
import { deriveTenantRecoveryAdvisoryLockKey } from '../../src/modulos/tenant-recovery/tenant-recovery-advisory-lock';
import { TenantRecoveryPointService } from '../../src/modulos/tenant-recovery/tenant-recovery-point.service';
import { TenantRecoveryRestoreError, TenantRecoveryRestoreExecutor } from '../../src/modulos/tenant-recovery/tenant-recovery-restore-executor.service';
import { TenantRecoveryPointObjectStorage } from '../../src/modulos/tenant-recovery/tenant-recovery-point-storage';
import { createIsolatedRecoveryPostgresContext } from '../helpers/isolated-recovery-postgres-context';

const hash = (contents: Buffer): string => createHash('sha256').update(contents).digest('hex');
type RecoveryPostgresContext = Awaited<ReturnType<typeof createIsolatedRecoveryPostgresContext>>;
const admissionPools: TenantRecoveryAdmissionDataSource[] = [];

async function createMaintenanceCoordinator(dataSource: DataSource): Promise<TenantRecoveryMaintenanceCoordinator> {
  const admissionPool = new TenantRecoveryAdmissionDataSource(dataSource);
  await admissionPool.onModuleInit();
  admissionPools.push(admissionPool);
  return new TenantRecoveryMaintenanceCoordinator(admissionPool);
}

async function snapshotTenantRows(dataSource: RecoveryPostgresContext['observer'], tenantId: string): Promise<Record<string, unknown>> {
  const tables = await dataSource.query(
    "SELECT DISTINCT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'tenant_id' ORDER BY table_name",
  ) as Array<{ table_name: string }>;
  const snapshot: Record<string, unknown> = {};
  for (const { table_name: tableName } of tables) {
    if (!/^[A-Za-z_][A-Za-z0-9_$]*$/.test(tableName)) throw new Error('Unexpected synthetic schema table name');
    const quotedTable = `"${tableName}"`;
    const rows = await dataSource.query(
      `SELECT COALESCE(jsonb_agg(row_json ORDER BY row_json::text), '[]'::jsonb) AS rows FROM (SELECT to_jsonb(t) AS row_json FROM public.${quotedTable} t WHERE t.tenant_id = $1::uuid) scoped`,
      [tenantId],
    );
    snapshot[tableName] = rows[0].rows;
  }
  return snapshot;
}

/** Test-only local object storage: isolated temp root, immutable writes, restrictive file modes. */
class SyntheticLocalRecoveryPointStorage implements TenantRecoveryPointObjectStorage {
  readonly root: string;

  private constructor(root: string) { this.root = root; }

  static async create(): Promise<SyntheticLocalRecoveryPointStorage> {
    return new SyntheticLocalRecoveryPointStorage(await fs.mkdtemp(join(tmpdir(), 'pubsystem-op34-recovery-proof-')));
  }

  async prepare(): Promise<void> { await fs.mkdir(this.root, { recursive: true, mode: 0o700 }); }

  private resolveKey(key: string): string {
    if (!/^tenant-recovery\/tenants\/[0-9a-f-]{36}\/recovery-points\/[0-9a-f-]{36}\/(?:manifest\.json|checksums\.sha256|recovery-point\.json|database\/.+)$/i.test(key)
      || key.includes('\\') || key.includes('\0') || key.split('/').some((part) => !part || part === '.' || part === '..')) {
      throw new Error('Invalid synthetic recovery object key');
    }
    const path = resolve(this.root, ...key.split('/'));
    if (!path.startsWith(`${this.root}${sep}`)) throw new Error('Synthetic recovery object escaped storage root');
    return path;
  }

  async writeObject(key: string, contents: Buffer, checksumSha256: string): Promise<void> {
    if (hash(contents) !== checksumSha256) throw new Error('Synthetic recovery write checksum mismatch');
    const path = this.resolveKey(key);
    await fs.mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await fs.writeFile(path, contents, { flag: 'wx', mode: 0o600 });
  }

  readObject(key: string): Promise<Buffer> { return fs.readFile(this.resolveKey(key)); }

  async overwriteObjectForTamperProof(key: string, contents: Buffer): Promise<void> {
    await fs.writeFile(this.resolveKey(key), contents, { mode: 0o600 });
  }

  async deletePrefix(prefix: string): Promise<void> {
    if (!/^tenant-recovery\/tenants\/[0-9a-f-]{36}\/recovery-points\/[0-9a-f-]{36}\/$/i.test(prefix)) {
      throw new Error('Invalid synthetic recovery prefix');
    }
    const path = resolve(this.root, ...prefix.slice(0, -1).split('/'));
    if (!path.startsWith(`${this.root}${sep}`)) throw new Error('Synthetic recovery prefix escaped storage root');
    await fs.rm(path, { recursive: true, force: true });
  }

  async listPrefix(prefix: string): Promise<string[]> {
    if (!/^tenant-recovery\/tenants\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/recovery-points\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/$/i.test(prefix)) {
      throw new Error('Invalid synthetic recovery prefix');
    }
    return (await this.listObjects()).filter((objectKey) => objectKey.startsWith(prefix));
  }

  async listObjects(): Promise<string[]> {
    const paths: string[] = [];
    const visit = async (directory: string): Promise<void> => {
      for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) await visit(path);
        else if (entry.isFile()) paths.push(relative(this.root, path).split(sep).join('/'));
      }
    };
    await visit(this.root);
    return paths.sort();
  }

  async dispose(): Promise<void> {
    if (!this.root.startsWith(join(tmpdir(), 'pubsystem-op34-recovery-proof-'))) {
      throw new Error('Refusing to remove a non-test recovery root');
    }
    await fs.rm(this.root, { recursive: true, force: true });
  }
}

describe('Synthetic tenant restore path (PostgreSQL + local protected recovery storage)', () => {
  let context: RecoveryPostgresContext;
  let pointStorage: SyntheticLocalRecoveryPointStorage;
  const tenantIds: string[] = [];

  beforeAll(async () => {
    context = await createIsolatedRecoveryPostgresContext();
    pointStorage = await SyntheticLocalRecoveryPointStorage.create();
  });

  afterAll(async () => {
    if (context?.observer?.isInitialized && tenantIds.length) {
      await context.observer.query('DELETE FROM tenant_recovery_points WHERE tenant_id = ANY($1::uuid[])', [tenantIds]);
      await context.observer.query('DELETE FROM tenant_recovery_maintenance WHERE tenant_id = ANY($1::uuid[])', [tenantIds]);
      await context.observer.getRepository(PaymentTransaction).delete({ tenantId: In(tenantIds) });
      await context.observer.getRepository(Subscription).delete({ tenantId: In(tenantIds) });
      await context.observer.getRepository(AberturaCaixa).delete({ tenantId: In(tenantIds) });
      await context.observer.getRepository(TurnoFuncionario).delete({ tenantId: In(tenantIds) });
      await context.observer.getRepository(Funcionario).delete({ tenantId: In(tenantIds) });
      await context.observer.getRepository(ItemPedido).delete({ tenantId: In(tenantIds) });
      await context.observer.getRepository(Pedido).delete({ tenantId: In(tenantIds) });
      await context.observer.getRepository(Produto).delete({ tenantId: In(tenantIds) });
      await context.observer.getRepository(PontoEntrega).delete({ tenantId: In(tenantIds) });
      await context.observer.getRepository(Evento).delete({ tenantId: In(tenantIds) });
      await context.observer.getRepository(Mesa).delete({ tenantId: In(tenantIds) });
      await context.observer.getRepository(Empresa).delete({ tenantId: In(tenantIds) });
      await context.observer.getRepository(Ambiente).delete({ tenantId: In(tenantIds) });
      await context.observer.getRepository(PaginaEvento).delete({ tenantId: In(tenantIds) });
      await context.observer.getRepository(Cliente).delete({ tenantId: In(tenantIds) });
      await context.observer.getRepository(Tenant).delete(tenantIds);
    }
    await Promise.all(admissionPools.map((pool) => pool.onModuleDestroy()));
    admissionPools.length = 0;
    if (context?.observer?.isInitialized) await context.cleanup();
    await pointStorage?.dispose();
  });

  it('fences direct tenant writes at PostgreSQL, drains A, permits B, and rolls back on the fence-owning session', async () => {
    const [tenantA, tenantB] = await Promise.all([
      context.observer.getRepository(Tenant).save({ nome: 'Fence A original', slug: `fence-a-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }),
      context.observer.getRepository(Tenant).save({ nome: 'Fence B original', slug: `fence-b-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }),
    ]);
    tenantIds.push(tenantA.id, tenantB.id);
    const coordinator = await createMaintenanceCoordinator(context.dataSourceA);
    const operationId = randomUUID();
    const priorWrite = context.dataSourceA.createQueryRunner();
    const waitingWrite = context.dataSourceB.createQueryRunner();
    let fence: Awaited<ReturnType<TenantRecoveryMaintenanceCoordinator['acquire']>> | undefined;
    let fencePromise: Promise<Awaited<ReturnType<TenantRecoveryMaintenanceCoordinator['acquire']>>> | undefined;
    let priorConnected = false;
    let waitingConnected = false;
    let waitingUpdate: Promise<unknown> | undefined;

    const waitForBlockedAdvisoryQuery = async (minimum: number): Promise<void> => {
      for (let attempt = 0; attempt < 100; attempt++) {
        const rows = await context.observer.query(
          `SELECT COUNT(*)::int AS count FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'
              AND (query ILIKE '%pg_advisory%' OR query ILIKE '%UPDATE tenants%')
              AND pid <> pg_backend_pid()`,
        ) as Array<{ count: number }>;
        if (Number(rows[0]?.count ?? 0) >= minimum) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error('Synthetic PG17 fence query did not reach its expected advisory-lock wait.');
    };

    try {
      await priorWrite.connect();
      priorConnected = true;
      await priorWrite.startTransaction('READ COMMITTED');
      await priorWrite.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA.id]);
      await priorWrite.query('UPDATE tenants SET nome = $2 WHERE id = $1::uuid', [tenantA.id, 'Fence A prior uncommitted']);

      fencePromise = coordinator.acquire(tenantA.id, operationId);
      await waitForBlockedAdvisoryQuery(1);

      await waitingWrite.connect();
      waitingConnected = true;
      await waitingWrite.startTransaction('READ COMMITTED');
      await waitingWrite.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA.id]);
      await waitingWrite.query("SELECT set_config('lock_timeout', '5000ms', true)");
      let waitingSettled = false;
      waitingUpdate = waitingWrite.query('UPDATE tenants SET nome = $2 WHERE id = $1::uuid', [tenantA.id, 'Fence A concurrent write'])
        .then((value) => { waitingSettled = true; return value; });
      await waitForBlockedAdvisoryQuery(2);
      expect(waitingSettled).toBe(false);

      await context.observer.query('UPDATE tenants SET nome = $2 WHERE id = $1::uuid', [tenantB.id, 'Fence B remains writable']);
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantB.id }))
        .resolves.toMatchObject({ nome: 'Fence B remains writable' });

      await priorWrite.commitTransaction();
      const acquiredFence = await fencePromise;
      fence = acquiredFence;
      await expect(waitingSettled).toBe(false);

      const fencedRunner = await coordinator.beginFencedTransaction(acquiredFence);
      const maintenanceSessions = (coordinator as unknown as {
        maintenanceSessions: Map<string, { runner: QueryRunner }>;
      }).maintenanceSessions;
      const maintenanceSession = maintenanceSessions.get(`${tenantA.id}:${operationId}`);
      if (!maintenanceSession) throw new Error('Synthetic test could not locate the active fence session.');
      expect(fencedRunner).toBe(maintenanceSession.runner);
      await fencedRunner.query('UPDATE tenants SET nome = $2 WHERE id = $1::uuid', [tenantA.id, 'Fence A rolled back']);
      await fencedRunner.rollbackTransaction();

      await coordinator.release(acquiredFence);
      fence = undefined;
      await waitingUpdate;
      await waitingWrite.commitTransaction();
      expect(waitingSettled).toBe(true);
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantA.id }))
        .resolves.toMatchObject({ nome: 'Fence A concurrent write' });
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantB.id }))
        .resolves.toMatchObject({ nome: 'Fence B remains writable' });
    } finally {
      if (priorWrite.isTransactionActive) await priorWrite.rollbackTransaction();
      if (waitingWrite.isTransactionActive) await waitingWrite.rollbackTransaction();
      if (fencePromise && !fence) fence = await fencePromise.catch(() => undefined);
      if (fence) await coordinator.release(fence).catch(() => undefined);
      if (waitingUpdate) await waitingUpdate.catch(() => undefined);
      if (priorConnected && !priorWrite.isReleased) await priorWrite.release();
      if (waitingConnected && !waitingWrite.isReleased) await waitingWrite.release();
    }
  });

  it('denies app maintenance writes and allows ordinary A writes after coordinator session loss', async () => {
    const tenant = await context.observer.getRepository(Tenant).save({ nome: 'Fence recovery target', slug: `fence-restart-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE });
    tenantIds.push(tenant.id);
    const coordinator = await createMaintenanceCoordinator(context.dataSourceA);
    const operationId = randomUUID();
    const fence = await coordinator.acquire(tenant.id, operationId);
    const sessions = (coordinator as unknown as { maintenanceSessions: Map<string, { runner: QueryRunner }> }).maintenanceSessions;
    const coordinatorSession = sessions.get(`${tenant.id}:${operationId}`);
    if (!coordinatorSession) throw new Error('Synthetic test could not locate the active restore identity.');

    const permissionRunner = context.dataSourceA.createQueryRunner();
    await permissionRunner.connect();
    try {
      await permissionRunner.startTransaction('READ COMMITTED');
      await permissionRunner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenant.id]);
      await expect(permissionRunner.query(
        `INSERT INTO tenant_recovery_maintenance (tenant_id, operation_id, fencing_token, state)
         VALUES ($1::uuid, $2::uuid, 2, 'MAINTENANCE')`,
        [tenant.id, randomUUID()],
      )).rejects.toMatchObject({ driverError: { code: '42501' } });
      await permissionRunner.rollbackTransaction();
    } finally {
      if (permissionRunner.isTransactionActive) await permissionRunner.rollbackTransaction();
      if (!permissionRunner.isReleased) await permissionRunner.release();
    }

    const appRunner = context.dataSourceA.createQueryRunner();
    let connected = false;
    let transactionStarted = false;
    let fakeLockAcquired = false;
    const lockMaterial = deriveTenantRecoveryAdvisoryLockKey(tenant.id);
    try {
      await appRunner.connect();
      connected = true;
      await appRunner.startTransaction('READ COMMITTED');
      transactionStarted = true;
      await appRunner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenant.id]);
      const pid = (await coordinatorSession.runner.query('SELECT pg_backend_pid() AS pid'))[0].pid;
      await context.observer.query('SELECT pg_terminate_backend($1::int)', [pid]);
      await appRunner.query('SELECT pg_advisory_lock(hashtextextended($1::text, 0))', [lockMaterial]);
      fakeLockAcquired = true;
      await appRunner.query('UPDATE tenants SET nome = $2 WHERE id = $1::uuid', [tenant.id, 'Fence recovery write after owner loss']);
      await appRunner.commitTransaction();
      transactionStarted = false;
      await appRunner.query('SELECT pg_advisory_unlock(hashtextextended($1::text, 0))', [lockMaterial]);
      fakeLockAcquired = false;
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenant.id }))
        .resolves.toMatchObject({ nome: 'Fence recovery write after owner loss' });
      await expect(context.observer.query(
        'SELECT state, operation_id::text FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid', [tenant.id],
      )).resolves.toEqual([{ state: 'MAINTENANCE', operation_id: operationId }]);
      await expect(coordinator.release(fence)).resolves.toBeUndefined();
    } finally {
      if (transactionStarted && appRunner.isTransactionActive) await appRunner.rollbackTransaction();
      if (fakeLockAcquired && !appRunner.isReleased) {
        await appRunner.query('SELECT pg_advisory_unlock(hashtextextended($1::text, 0))', [lockMaterial]).catch(() => undefined);
      }
      if (connected && !appRunner.isReleased) await appRunner.release();
      if (!appRunner.isReleased) await coordinator.release(fence).catch(() => undefined);
    }
  });

  it('rolls back a failed production restore without changing tenant B or immutable finance', async () => {
    const [tenantA, tenantB] = await Promise.all([
      context.observer.getRepository(Tenant).save({ nome: 'Rollback A snapshot', slug: `rollback-a-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }),
      context.observer.getRepository(Tenant).save({ nome: 'Rollback B preserved', slug: `rollback-b-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }),
    ]);
    tenantIds.push(tenantA.id, tenantB.id);
    const customerA = await context.observer.getRepository(Cliente).save({ tenantId: tenantA.id, cpf: `A${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: 'Rollback A customer snapshot' } as any);
    const customerB = await context.observer.getRepository(Cliente).save({ tenantId: tenantB.id, cpf: `B${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: 'Rollback B customer preserved' } as any);
    const subscription = await context.observer.getRepository(Subscription).save({ tenantId: tenantA.id, plano: TenantPlano.BASIC, status: SubscriptionStatus.ACTIVE, billingCycle: BillingCycle.MONTHLY, gateway: PaymentGateway.PICPAY, price: 59 } as any);
    const payment = await context.observer.getRepository(PaymentTransaction).save({ tenantId: tenantA.id, subscriptionId: subscription.id, gateway: PaymentGateway.PICPAY, type: TransactionType.SUBSCRIPTION, status: TransactionStatus.APPROVED, amount: 59 } as any);
    const integrity = new TenantRecoveryIntegrityVerifier();
    const points = new TenantRecoveryPointService(context.dataSourceA, pointStorage, integrity);
    const schemaVersion = await points.getCurrentSchemaVersion();
    const capture = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({
      sourceTenantId: tenantA.id,
      packageId: `restore-rollback-${randomUUID()}`,
      schemaVersion,
      applicationVersion: 'synthetic-app-1',
      migrationVersion: 'schema-sync-plus-recovery-migrations',
    });
    const point = await points.createPreRestorePoint({
      tenantId: tenantA.id,
      operationId: randomUUID(),
      handle: capture.handle,
      expectedManifestSha256: capture.manifestChecksumSha256,
      expectedSchemaVersion: schemaVersion,
    });
    const pointsAsTenantB = new TenantRecoveryPointService(context.dataSourceB, pointStorage, integrity);
    await expect(pointsAsTenantB.verifyReadyPoint(tenantB.id, point.id, schemaVersion))
      .rejects.toMatchObject({ code: 'POINT_NOT_FOUND' });
    const constraintName = `ck_restore_rollback_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    await context.observer.getRepository(Tenant).update(tenantA.id, { nome: 'Rollback A mutated', status: TenantStatus.SUSPENSO });
    await context.observer.getRepository(Cliente).update(customerA.id, { nome: 'Rollback A customer mutated' });
    const paymentBefore = await context.observer.getRepository(PaymentTransaction).findOneByOrFail({ id: payment.id });
    const coordinator = await createMaintenanceCoordinator(context.dataSourceA);
    const executor = new TenantRecoveryRestoreExecutor(context.dataSourceA, coordinator, points, integrity);
    await context.observer.query(`ALTER TABLE audit_logs ADD CONSTRAINT "${constraintName}" CHECK ("entityName" <> 'TenantRecoveryRestore') NOT VALID`);
    try {
      await expect(executor.execute({
        tenantId: tenantA.id,
        recoveryPointId: point.id,
        expectedSchemaVersion: schemaVersion,
        confirmation: `RESTORE ${tenantA.id} ${point.id}`,
        reason: 'Synthetic audit constraint forces transaction rollback',
        actor: { id: randomUUID(), email: 'synthetic-superadmin@example.invalid', cargo: 'SUPER_ADMIN' },
      })).rejects.toMatchObject({ code: 'RESTORE_TRANSACTION_FAILED' } satisfies Partial<TenantRecoveryRestoreError>);
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantA.id }))
        .resolves.toMatchObject({ nome: 'Rollback A mutated', status: TenantStatus.SUSPENSO });
      await expect(context.observer.getRepository(Cliente).findOneByOrFail({ id: customerA.id }))
        .resolves.toMatchObject({ nome: 'Rollback A customer mutated' });
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantB.id }))
        .resolves.toMatchObject({ nome: 'Rollback B preserved', status: TenantStatus.ATIVO });
      await expect(context.observer.getRepository(Cliente).findOneByOrFail({ id: customerB.id }))
        .resolves.toMatchObject({ nome: 'Rollback B customer preserved' });
      await expect(context.observer.getRepository(PaymentTransaction).findOneByOrFail({ id: payment.id }))
        .resolves.toMatchObject({ status: paymentBefore.status, amount: paymentBefore.amount, tenantId: tenantA.id });
      await expect(context.observer.query(
        'SELECT state FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid', [tenantA.id],
      )).resolves.toEqual([{ state: 'OPEN' }]);
    } finally {
      await context.observer.query(`ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS "${constraintName}"`);
      await capture.handle.dispose();
    }
  });

  it('invokes the production restore executor for its explicitly supported subset and keeps B and immutable finance unchanged', async () => {
    const [tenantA, tenantB] = await Promise.all([
      context.observer.getRepository(Tenant).save({ nome: 'Executor A snapshot', slug: `exec-a-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }),
      context.observer.getRepository(Tenant).save({ nome: 'Executor B preserved', slug: `exec-b-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }),
    ]);
    tenantIds.push(tenantA.id, tenantB.id);
    const customerA = await context.observer.getRepository(Cliente).save({ tenantId: tenantA.id, cpf: `X${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: 'Executor customer snapshot' } as any);
    const customerB = await context.observer.getRepository(Cliente).save({ tenantId: tenantB.id, cpf: `Y${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: 'Executor B customer preserved' } as any);
    const environmentA = await context.observer.getRepository(Ambiente).save({ tenantId: tenantA.id, nome: 'Executor A kitchen' } as any);
    const environmentB = await context.observer.getRepository(Ambiente).save({ tenantId: tenantB.id, nome: 'Executor B dining room' } as any);
    const companyA = await context.observer.getRepository(Empresa).save({ tenantId: tenantA.id, nomeFantasia: 'Executor A company snapshot', razaoSocial: 'Executor A LTDA' } as any);
    const companyB = await context.observer.getRepository(Empresa).save({ tenantId: tenantB.id, nomeFantasia: 'Executor B company preserved', razaoSocial: 'Executor B LTDA' } as any);
    const employeeA = await context.observer.getRepository(Funcionario).save({
      tenantId: tenantA.id, nome: 'Executor A employee snapshot', email: 'executor-a-snapshot@example.invalid',
      senha: 'synthetic-hash-snapshot-a', cargo: Cargo.GARCOM, status: FuncionarioStatus.ATIVO,
      empresaId: companyA.id, ambienteId: environmentA.id, terminalOnline: false,
    } as any);
    const employeeB = await context.observer.getRepository(Funcionario).save({
      tenantId: tenantB.id, nome: 'Executor B employee preserved', email: 'executor-b@example.invalid',
      senha: 'synthetic-hash-b', cargo: Cargo.GARCOM, status: FuncionarioStatus.ATIVO,
      empresaId: companyB.id, ambienteId: environmentB.id, terminalOnline: false,
    } as any);
    const tableA = await context.observer.getRepository(Mesa).save({ tenantId: tenantA.id, numero: 9101, status: 'LIVRE', ambienteId: environmentA.id } as any);
    const tableB = await context.observer.getRepository(Mesa).save({ tenantId: tenantB.id, numero: 9102, status: 'LIVRE', ambienteId: environmentB.id } as any);
    const pickupA = await context.observer.getRepository(PontoEntrega).save({ tenantId: tenantA.id, nome: 'Executor A pickup snapshot', ambientePreparoId: environmentA.id, empresaId: companyA.id, mesaProximaId: tableA.id } as any);
    const pickupB = await context.observer.getRepository(PontoEntrega).save({ tenantId: tenantB.id, nome: 'Executor B pickup preserved', ambientePreparoId: environmentB.id, empresaId: companyB.id, mesaProximaId: tableB.id } as any);
    const pageA = await context.observer.getRepository(PaginaEvento).save({ tenantId: tenantA.id, titulo: 'Executor A event page snapshot', ativa: true, corPrimaria: '#123456' } as any);
    const pageB = await context.observer.getRepository(PaginaEvento).save({ tenantId: tenantB.id, titulo: 'Executor B event page preserved', ativa: true, corPrimaria: '#654321' } as any);
    const eventA = await context.observer.getRepository(Evento).save({ tenantId: tenantA.id, titulo: 'Executor A event snapshot', dataEvento: new Date('2026-12-20T18:00:00.000Z'), valor: 35, paginaEvento: pageA } as any);
    const eventB = await context.observer.getRepository(Evento).save({ tenantId: tenantB.id, titulo: 'Executor B event preserved', dataEvento: new Date('2026-12-21T18:00:00.000Z'), valor: 45, paginaEvento: pageB } as any);
    const shiftA = await context.observer.getRepository(TurnoFuncionario).save({
      tenantId: tenantA.id, funcionarioId: employeeA.id, checkIn: new Date('2026-12-01T18:00:00.000Z'),
      checkOut: new Date('2026-12-01T23:00:00.000Z'), horasTrabalhadas: 300, ativo: false, eventoId: eventA.id,
    } as any);
    const shiftB = await context.observer.getRepository(TurnoFuncionario).save({
      tenantId: tenantB.id, funcionarioId: employeeB.id, checkIn: new Date('2026-12-02T18:00:00.000Z'),
      checkOut: new Date('2026-12-02T23:00:00.000Z'), horasTrabalhadas: 300, ativo: false, eventoId: eventB.id,
    } as any);
    const productA = await context.observer.getRepository(Produto).save({ tenantId: tenantA.id, nome: 'Executor A product snapshot', descricao: 'original', preco: 17.5, categoria: 'Bebidas', ativo: true, ambiente: environmentA } as any);
    const productB = await context.observer.getRepository(Produto).save({ tenantId: tenantB.id, nome: 'Executor B product preserved', preco: 27.5, categoria: 'Alimentos', ativo: true, ambiente: environmentB } as any);
    const subscription = await context.observer.getRepository(Subscription).save({ tenantId: tenantA.id, plano: TenantPlano.BASIC, status: SubscriptionStatus.ACTIVE, billingCycle: BillingCycle.MONTHLY, gateway: PaymentGateway.PICPAY, price: 59 } as any);
    const payment = await context.observer.getRepository(PaymentTransaction).save({ tenantId: tenantA.id, subscriptionId: subscription.id, gateway: PaymentGateway.PICPAY, type: TransactionType.SUBSCRIPTION, status: TransactionStatus.APPROVED, amount: 59 } as any);
    const integrity = new TenantRecoveryIntegrityVerifier();
    const points = new TenantRecoveryPointService(context.dataSourceA, pointStorage, integrity);
    const schemaVersion = await points.getCurrentSchemaVersion();
    const capture = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({
      sourceTenantId: tenantA.id,
      packageId: `executor-${randomUUID()}`,
      schemaVersion,
      applicationVersion: 'op34-synthetic-app-1',
      migrationVersion: 'schema-sync-plus-recovery-migrations',
    });
    const sourcePoint = await points.createPreRestorePoint({
      tenantId: tenantA.id,
      operationId: randomUUID(),
      handle: capture.handle,
      expectedManifestSha256: capture.manifestChecksumSha256,
      expectedSchemaVersion: schemaVersion,
    });
    const orderA = await context.observer.getRepository(Pedido).save({ tenantId: tenantA.id, status: 'FEITO', total: 17.5 } as any);
    const itemA = await context.observer.getRepository(ItemPedido).save({ tenantId: tenantA.id, pedido: orderA, produto: productA, quantidade: 1, precoUnitario: 17.5, status: 'FEITO', ambienteRetiradaId: environmentA.id } as any);
    const employeeSnapshotText = gunzipSync(await capture.handle.read('database/funcionarios.jsonl.gz')).toString('utf8');
    expect(employeeSnapshotText).not.toContain('synthetic-hash-snapshot-a');
    const opening = await context.observer.getRepository(AberturaCaixa).save({
      tenantId: tenantA.id, funcionarioId: employeeA.id, turnoFuncionarioId: shiftA.id,
      dataAbertura: new Date('2026-12-01T00:00:00.000Z'), horaAbertura: '18:00:00',
      valorInicial: 42, status: StatusCaixa.ABERTO,
    } as any);
    await expect(points.verifyReadyPoint(tenantA.id, sourcePoint.id, 'caller-supplied-schema-label'))
      .rejects.toMatchObject({ code: 'SCHEMA_VERSION_MISMATCH' });
    const accessState = {
      status: TenantStatus.SUSPENSO,
      plano: TenantPlano.PRO,
      billingEnabled: false,
      lifecycleType: LifecycleType.DEMO_INTERNAL,
      onboardingStep: 'COMPLETED',
      emailStatus: 'SENT',
      emailSentAt: new Date('2026-11-30T22:00:00.000Z'),
      trialEndsAt: new Date('2026-12-01T00:00:00.000Z'),
      suspendedAt: new Date('2026-12-01T01:00:00.000Z'),
      suspensionReason: 'Synthetic current suspension state',
      deletionNoticeSentAt: new Date('2026-12-01T22:00:00.000Z'),
      scheduledDeletionAt: new Date('2026-12-15T00:00:00.000Z'),
      deletedAt: new Date('2026-12-02T00:00:00.000Z'),
      autoSuspendEnabled: false,
      autoDeleteEnabled: true,
    };
    await context.observer.getRepository(Tenant).update(tenantA.id, { nome: 'Executor A mutated', ...accessState });
    await context.observer.getRepository(Cliente).update(customerA.id, { nome: 'Executor customer mutated' });
    const employeeCurrentLoginAt = new Date('2026-12-03T12:00:00.000Z');
    await context.observer.getRepository(Funcionario).update(employeeA.id, {
      nome: 'Executor A employee mutated', email: 'executor-a-current@example.invalid',
      senha: 'synthetic-hash-current-a', cargo: Cargo.GERENTE, status: FuncionarioStatus.INATIVO,
      terminalOnline: true, ultimoLoginAt: employeeCurrentLoginAt, ultimoTerminal: 'synthetic-current-terminal',
    } as any);
    await context.observer.getRepository(TurnoFuncionario).update(shiftA.id, {
      checkIn: new Date('2026-12-04T19:00:00.000Z'), horasTrabalhadas: 480, ativo: true,
    } as any);
      await context.observer.getRepository(Produto).update(productA.id, { nome: 'Executor A product mutated' } as any);
      await context.observer.getRepository(Empresa).update(companyA.id, { nomeFantasia: 'Executor A company mutated' });
      await context.observer.getRepository(PontoEntrega).update(pickupA.id, { nome: 'Executor A pickup mutated' });
      await context.observer.getRepository(PaginaEvento).update(pageA.id, { titulo: 'Executor A event page mutated' });
      await context.observer.getRepository(Evento).update(eventA.id, { titulo: 'Executor A event mutated', valor: 99 });
      await context.observer.getRepository(Mesa).delete(tableA.id);
      await context.observer.getRepository(PontoEntrega).delete(pickupA.id);
      await context.observer.getRepository(Empresa).delete(companyA.id);
      // Keep current orders and their foreign keys while restoring old catalog rows.
    const originalPayment = await context.observer.getRepository(PaymentTransaction).findOneByOrFail({ id: payment.id });
    const coordinator = await createMaintenanceCoordinator(context.dataSourceA);
    const executor = new TenantRecoveryRestoreExecutor(context.dataSourceA, coordinator, points, integrity);
    await expect(executor.execute({
      tenantId: tenantA.id,
      recoveryPointId: sourcePoint.id,
      expectedSchemaVersion: 'caller-supplied-schema-label',
      confirmation: `RESTORE ${tenantA.id} ${sourcePoint.id}`,
      reason: 'Caller schema label must not override live migration history',
      actor: { id: randomUUID(), email: 'synthetic-superadmin@example.invalid', cargo: 'SUPER_ADMIN' },
    })).rejects.toMatchObject({ code: 'SCHEMA_VERSION_MISMATCH' });

    try {
      await expect(executor.execute({
        tenantId: tenantB.id,
        recoveryPointId: sourcePoint.id,
        expectedSchemaVersion: schemaVersion,
        confirmation: `RESTORE ${tenantB.id} ${sourcePoint.id}`,
        reason: 'Wrong tenant must fail closed',
        actor: { id: randomUUID(), email: 'synthetic-superadmin@example.invalid', cargo: 'SUPER_ADMIN' },
      })).rejects.toMatchObject({ code: 'PACKAGE_INVALID' });

      const customerArtifactKey = `${sourcePoint.objectPrefix}database/clientes.jsonl.gz`;
      const originalCustomerArtifact = await pointStorage.readObject(customerArtifactKey);
      await pointStorage.overwriteObjectForTamperProof(customerArtifactKey, Buffer.concat([originalCustomerArtifact, Buffer.from('tampered')]));
      try {
        await expect(executor.execute({
          tenantId: tenantA.id,
          recoveryPointId: sourcePoint.id,
          expectedSchemaVersion: schemaVersion,
          confirmation: `RESTORE ${tenantA.id} ${sourcePoint.id}`,
          reason: 'Tampered package must fail closed',
          actor: { id: randomUUID(), email: 'synthetic-superadmin@example.invalid', cargo: 'SUPER_ADMIN' },
        })).rejects.toMatchObject({ code: 'PACKAGE_INVALID' });
      } finally {
        await pointStorage.overwriteObjectForTamperProof(customerArtifactKey, originalCustomerArtifact);
      }
      const preview = await executor.preview(tenantA.id, sourcePoint.id, schemaVersion);
      expect(preview).toMatchObject({
        tenantId: tenantA.id,
        recoveryPointId: sourcePoint.id,
        schemaVersion,
        confirmation: `RESTORE ${tenantA.id} ${sourcePoint.id}`,
        restorableEntities: { Tenant: 1, Empresa: 1, Ambiente: 1, PaginaEvento: 1, Funcionario: 1, Mesa: 1, Produto: 1, PontoEntrega: 1, Evento: 1, TurnoFuncionario: 1, Cliente: 1 },
      });
      await expect(points.verifyReadyPoint(tenantA.id, sourcePoint.id, schemaVersion))
        .resolves.toMatchObject({ id: sourcePoint.id, tenantId: tenantA.id });
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantA.id }))
        .resolves.toMatchObject({ nome: 'Executor A mutated', status: TenantStatus.SUSPENSO });
      await expect(context.observer.getRepository(Mesa).findOneBy({ id: tableA.id })).resolves.toBeNull();

      const tenantBSnapshot = await snapshotTenantRows(context.observer, tenantB.id);
      const originalCreateQueryRunner = context.dataSourceA.createQueryRunner.bind(context.dataSourceA);
      const observedRunners: Array<{ events: string[]; releaseSpy: jest.SpyInstance }> = [];
      const createQueryRunnerSpy = jest.spyOn(context.dataSourceA, 'createQueryRunner').mockImplementation((mode) => {
        const runner = originalCreateQueryRunner(mode);
        const events: string[] = [];
        const originalCommit = runner.commitTransaction.bind(runner);
        jest.spyOn(runner, 'commitTransaction').mockImplementation(async () => {
          await originalCommit();
          events.push('commit');
        });
        const originalRelease = runner.release.bind(runner);
        const releaseSpy = jest.spyOn(runner, 'release').mockImplementation(async () => {
          events.push('release');
          await originalRelease();
        });
        observedRunners.push({ events, releaseSpy });
        return runner;
      });
      let result: Awaited<ReturnType<TenantRecoveryRestoreExecutor['execute']>>;
      try {
        result = await executor.execute({
          tenantId: tenantA.id,
          recoveryPointId: sourcePoint.id,
          expectedSchemaVersion: schemaVersion,
          confirmation: `RESTORE ${tenantA.id} ${sourcePoint.id}`,
          reason: 'Synthetic restore executor verification',
          actor: { id: randomUUID(), email: 'synthetic-superadmin@example.invalid', cargo: 'SUPER_ADMIN' },
          applicationVersion: 'op34-synthetic-app-1',
          migrationVersion: 'schema-sync-plus-recovery-migrations',
        });
      } finally {
        createQueryRunnerSpy.mockRestore();
      }
      const successfulTransactions = observedRunners.filter(({ events }) => events.includes('commit'));
      expect(successfulTransactions.length).toBeGreaterThan(0);
      for (const { events, releaseSpy } of successfulTransactions) {
        expect(releaseSpy).toHaveBeenCalledTimes(1);
        expect(events.indexOf('release')).toBeGreaterThan(events.indexOf('commit'));
      }
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantA.id }))
        .resolves.toMatchObject({ nome: 'Executor A snapshot', ...accessState });
      await expect(context.observer.getRepository(Cliente).findOneByOrFail({ id: customerA.id }))
        .resolves.toMatchObject({ tenantId: tenantA.id, nome: 'Executor customer snapshot' });
      await expect(context.observer.getRepository(Funcionario).findOneByOrFail({ id: employeeA.id }))
        .resolves.toMatchObject({
          tenantId: tenantA.id, nome: 'Executor A employee snapshot',
          email: 'executor-a-current@example.invalid', senha: 'synthetic-hash-current-a',
          cargo: Cargo.GERENTE, status: FuncionarioStatus.INATIVO,
          terminalOnline: true, ultimoLoginAt: employeeCurrentLoginAt, ultimoTerminal: 'synthetic-current-terminal',
          empresaId: companyA.id, ambienteId: environmentA.id,
        });
      await expect(context.observer.getRepository(TurnoFuncionario).findOneByOrFail({ id: shiftA.id }))
        .resolves.toMatchObject({
          tenantId: tenantA.id, funcionarioId: employeeA.id, eventoId: eventA.id,
          checkIn: new Date('2026-12-01T18:00:00.000Z'), checkOut: new Date('2026-12-01T23:00:00.000Z'),
          horasTrabalhadas: 300, ativo: false,
        });
      await expect(context.observer.getRepository(AberturaCaixa).findOneByOrFail({ id: opening.id }))
        .resolves.toMatchObject({ tenantId: tenantA.id, funcionarioId: employeeA.id, turnoFuncionarioId: shiftA.id, valorInicial: '42.00' });
      await expect(context.observer.getRepository(Ambiente).findOneByOrFail({ id: environmentA.id }))
        .resolves.toMatchObject({ id: environmentA.id, tenantId: tenantA.id, nome: 'Executor A kitchen' });
      await expect(context.observer.getRepository(Mesa).findOneByOrFail({ id: tableA.id }))
        .resolves.toMatchObject({ id: tableA.id, tenantId: tenantA.id, ambienteId: environmentA.id });
      await expect(context.observer.getRepository(Produto).findOneByOrFail({ id: productA.id }))
        .resolves.toMatchObject({ id: productA.id, tenantId: tenantA.id, nome: 'Executor A product snapshot' });
      await expect(context.observer.getRepository(Empresa).findOneByOrFail({ id: companyA.id }))
        .resolves.toMatchObject({ id: companyA.id, tenantId: tenantA.id, nomeFantasia: 'Executor A company snapshot' });
      await expect(context.observer.getRepository(PontoEntrega).findOneByOrFail({ id: pickupA.id }))
        .resolves.toMatchObject({ id: pickupA.id, tenantId: tenantA.id, nome: 'Executor A pickup snapshot', ambientePreparoId: environmentA.id, empresaId: companyA.id, mesaProximaId: tableA.id });
      await expect(context.observer.getRepository(PaginaEvento).findOneByOrFail({ id: pageA.id }))
        .resolves.toMatchObject({ id: pageA.id, tenantId: tenantA.id, titulo: 'Executor A event page snapshot', corPrimaria: '#123456' });
      await expect(context.observer.getRepository(Evento).findOneByOrFail({ id: eventA.id }))
        .resolves.toMatchObject({ id: eventA.id, tenantId: tenantA.id, titulo: 'Executor A event snapshot', valor: '35.00' });
      await expect(context.observer.query('SELECT "paginaEventoId" FROM eventos WHERE id = $1::uuid', [eventA.id]))
        .resolves.toEqual([{ paginaEventoId: pageA.id }]);
      await expect(context.observer.query('SELECT "ambienteId" FROM produtos WHERE id = $1::uuid', [productA.id]))
        .resolves.toEqual([{ ambienteId: environmentA.id }]);
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantB.id }))
        .resolves.toMatchObject({ nome: 'Executor B preserved', status: TenantStatus.ATIVO });
      await expect(context.observer.getRepository(Cliente).findOneByOrFail({ id: customerB.id }))
        .resolves.toMatchObject({ tenantId: tenantB.id, nome: 'Executor B customer preserved' });
      await expect(context.observer.getRepository(Funcionario).findOneByOrFail({ id: employeeB.id }))
        .resolves.toMatchObject({ tenantId: tenantB.id, nome: 'Executor B employee preserved', senha: 'synthetic-hash-b' });
      await expect(context.observer.getRepository(TurnoFuncionario).findOneByOrFail({ id: shiftB.id }))
        .resolves.toMatchObject({ tenantId: tenantB.id, funcionarioId: employeeB.id, eventoId: eventB.id, horasTrabalhadas: 300 });
      await expect(context.observer.getRepository(Ambiente).findOneByOrFail({ id: environmentB.id }))
        .resolves.toMatchObject({ tenantId: tenantB.id, nome: 'Executor B dining room' });
      await expect(context.observer.getRepository(Mesa).findOneByOrFail({ id: tableB.id }))
        .resolves.toMatchObject({ tenantId: tenantB.id, ambienteId: environmentB.id });
      await expect(context.observer.getRepository(Produto).findOneByOrFail({ id: productB.id }))
        .resolves.toMatchObject({ tenantId: tenantB.id, nome: 'Executor B product preserved' });
      await expect(context.observer.getRepository(Empresa).findOneByOrFail({ id: companyB.id }))
        .resolves.toMatchObject({ tenantId: tenantB.id, nomeFantasia: 'Executor B company preserved' });
      await expect(context.observer.getRepository(PontoEntrega).findOneByOrFail({ id: pickupB.id }))
        .resolves.toMatchObject({ tenantId: tenantB.id, nome: 'Executor B pickup preserved', ambientePreparoId: environmentB.id, empresaId: companyB.id, mesaProximaId: tableB.id });
      await expect(context.observer.getRepository(PaginaEvento).findOneByOrFail({ id: pageB.id }))
        .resolves.toMatchObject({ tenantId: tenantB.id, titulo: 'Executor B event page preserved' });
      await expect(context.observer.getRepository(Evento).findOneByOrFail({ id: eventB.id }))
        .resolves.toMatchObject({ tenantId: tenantB.id, titulo: 'Executor B event preserved', valor: '45.00' });
      await expect(context.observer.query('SELECT "paginaEventoId" FROM eventos WHERE id = $1::uuid', [eventB.id]))
        .resolves.toEqual([{ paginaEventoId: pageB.id }]);
      await expect(context.observer.query('SELECT "ambienteId" FROM produtos WHERE id = $1::uuid', [productB.id]))
        .resolves.toEqual([{ ambienteId: environmentB.id }]);
      await expect(snapshotTenantRows(context.observer, tenantB.id)).resolves.toEqual(tenantBSnapshot);
      await expect(context.observer.getRepository(PaymentTransaction).findOneByOrFail({ id: payment.id }))
        .resolves.toMatchObject({ status: originalPayment.status, amount: originalPayment.amount, tenantId: tenantA.id });
      const restoredItem = await context.observer.query(
        'SELECT "produtoId", ambiente_retirada_id FROM itens_pedido WHERE id = $1::uuid', [itemA.id],
      );
      expect(restoredItem[0].produtoId).toBe(productA.id);
      expect(restoredItem[0].ambiente_retirada_id).toBe(environmentA.id);
      await expect(points.verifyReadyPoint(tenantA.id, result.preRestorePointId, schemaVersion))
        .resolves.toMatchObject({ id: result.preRestorePointId, operationId: result.operationId });
      const audit = await context.observer.query(
        'SELECT id FROM audit_logs WHERE "tenant_id" = $1::uuid AND "entityName" = \'TenantRecoveryRestore\' AND "entityId" = $2::uuid',
        [tenantA.id, sourcePoint.id],
      );
      expect(audit).toHaveLength(1);
      expect(result.restoredEntities).toMatchObject({ Tenant: 1, Cliente: 1, Empresa: 1, Ambiente: 1, PaginaEvento: 1, Funcionario: 1, Mesa: 1, Produto: 1, PontoEntrega: 1, Evento: 1, TurnoFuncionario: 1 });
      expect(result.preservedImmutableEntities).toEqual(expect.arrayContaining(['Subscription', 'PaymentTransaction']));
      expect(result.preservedTenantFields).toEqual([
        'plano', 'billingEnabled', 'status', 'onboardingStep', 'emailStatus', 'emailSentAt',
        'trialEndsAt', 'suspendedAt', 'suspensionReason', 'deletionNoticeSentAt', 'scheduledDeletionAt',
        'deletedAt', 'autoSuspendEnabled', 'autoDeleteEnabled', 'lifecycleType',
      ]);
      const restartedCoordinator = await createMaintenanceCoordinator(context.dataSourceA);
      const reconciliation = await new TenantRecoveryRestoreExecutor(context.dataSourceA, restartedCoordinator, points, integrity)
        .reconcileRestartedRestore(tenantA.id, result.operationId);
      expect(reconciliation).toMatchObject({ status: 'COMMITTED', maintenanceState: 'OPEN', preRestorePointId: result.preRestorePointId });
    } finally {
      await capture.handle.dispose();
    }
  });

  it('reconciles a durable MAINTENANCE row after coordinator restart without releasing or retrying it', async () => {
    const tenantActive = await context.observer.getRepository(Tenant).save({ nome: 'Active restore inspection', slug: `inspect-active-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE });
    const tenantStale = await context.observer.getRepository(Tenant).save({ nome: 'Restarted restore inspection', slug: `inspect-restart-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE });
    tenantIds.push(tenantActive.id, tenantStale.id);
    const activeOperationId = randomUUID();
    const activeCoordinator = await createMaintenanceCoordinator(context.dataSourceA);
    const activeFence = await activeCoordinator.acquire(tenantActive.id, activeOperationId);
    try {
      const restartedActiveCoordinator = await createMaintenanceCoordinator(context.dataSourceA);
      const activeResult = await restartedActiveCoordinator.inspectRestartedRestore(tenantActive.id, activeOperationId);
      expect(activeResult).toMatchObject({ status: 'ACTIVE_OR_UNKNOWN', maintenanceState: 'MAINTENANCE' });
    } finally {
      await activeCoordinator.release(activeFence);
    }

    const staleOperationId = randomUUID();
    const integrity = new TenantRecoveryIntegrityVerifier();
    const points = new TenantRecoveryPointService(context.dataSourceA, pointStorage, integrity);
    const capture = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({
      sourceTenantId: tenantStale.id,
      packageId: `restart-inspection-${randomUUID()}`,
      schemaVersion: await points.getCurrentSchemaVersion(),
      applicationVersion: 'synthetic',
      migrationVersion: 'schema-sync-plus-recovery-migrations',
    });
    try {
      const point = await points.createPreRestorePoint({
        tenantId: tenantStale.id,
        operationId: staleOperationId,
        handle: capture.handle,
        expectedManifestSha256: capture.manifestChecksumSha256,
        expectedSchemaVersion: await points.getCurrentSchemaVersion(),
      });
      await context.observer.query(
        `INSERT INTO tenant_recovery_maintenance (tenant_id, operation_id, fencing_token, state)
         VALUES ($1::uuid, $2::uuid, 7, 'MAINTENANCE')`,
        [tenantStale.id, staleOperationId],
      );
      const restartedCoordinator = await createMaintenanceCoordinator(context.dataSourceA);
      const result = await new TenantRecoveryRestoreExecutor(context.dataSourceA, restartedCoordinator, points, integrity)
        .reconcileRestartedRestore(tenantStale.id, staleOperationId);
      expect(result).toMatchObject({ status: 'NOT_COMMITTED', maintenanceState: 'MAINTENANCE', preRestorePointId: point.id });
      await expect(context.observer.query(
        'SELECT state, operation_id::text, fencing_token::text FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid',
        [tenantStale.id],
      )).resolves.toEqual([{ state: 'MAINTENANCE', operation_id: staleOperationId, fencing_token: '7' }]);
      await expect(context.observer.query(
        `SELECT id FROM audit_logs WHERE tenant_id = $1::uuid AND "entityName" = 'TenantRecoveryRestore' AND "newData"->>'operationId' = $2`,
        [tenantStale.id, staleOperationId],
      )).resolves.toHaveLength(0);
    } finally {
      await capture.handle.dispose();
    }
  });

  it('reopens a stale fence only with READY-point rollback evidence before a new operation', async () => {
    const [tenantA, tenantB] = await Promise.all([
      context.observer.getRepository(Tenant).save({ nome: 'Stale A before rollback', slug: `stale-a-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }),
      context.observer.getRepository(Tenant).save({ nome: 'Stale B stays writable', slug: `stale-b-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }),
    ]);
    tenantIds.push(tenantA.id, tenantB.id);
    const oldOperationId = randomUUID();
    const coordinator = await createMaintenanceCoordinator(context.dataSourceA);
    const oldFence = await coordinator.acquire(tenantA.id, oldOperationId);
    const integrity = new TenantRecoveryIntegrityVerifier();
    const points = new TenantRecoveryPointService(context.dataSourceA, pointStorage, integrity);
    const capture = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({
      sourceTenantId: tenantA.id,
      packageId: `stale-fence-${randomUUID()}`,
      schemaVersion: await points.getCurrentSchemaVersion(),
      applicationVersion: 'synthetic',
      migrationVersion: 'schema-sync-plus-recovery-migrations',
    });
    let newCoordinator: TenantRecoveryMaintenanceCoordinator | undefined;
    let newFence: Awaited<ReturnType<TenantRecoveryMaintenanceCoordinator['acquire']>> | undefined;
    try {
      const point = await points.createPreRestorePoint({
        tenantId: tenantA.id,
        operationId: oldOperationId,
        handle: capture.handle,
        expectedManifestSha256: capture.manifestChecksumSha256,
        expectedSchemaVersion: await points.getCurrentSchemaVersion(),
      });
      const restoreRunner = await coordinator.beginFencedTransaction(oldFence);
      await coordinator.assertCurrentWithinTransaction(restoreRunner, oldFence);
      await restoreRunner.query('UPDATE tenants SET nome = $2 WHERE id = $1::uuid', [tenantA.id, 'rolled back restore mutation']);
      await restoreRunner.rollbackTransaction();
      const beforeRestart = await context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantA.id });
      expect(beforeRestart.nome).toBe('Stale A before rollback');

      const sessions = (coordinator as unknown as { maintenanceSessions: Map<string, { runner: QueryRunner }> }).maintenanceSessions;
      const oldSession = sessions.get(`${tenantA.id}:${oldOperationId}`);
      if (!oldSession) throw new Error('Synthetic test could not locate the old restore session.');
      const oldPid = (await oldSession.runner.query('SELECT pg_backend_pid() AS pid'))[0].pid;
      await context.observer.query('SELECT pg_terminate_backend($1::int)', [oldPid]);

      const applicationRunner = context.dataSourceA.createQueryRunner();
      try {
        await applicationRunner.connect();
        await applicationRunner.startTransaction('READ COMMITTED');
        await applicationRunner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA.id]);
        await applicationRunner.query('UPDATE tenants SET nome = $2 WHERE id = $1::uuid', [tenantA.id, 'A resumes after lost owner']);
        await applicationRunner.commitTransaction();
      } finally {
        if (applicationRunner.isTransactionActive) await applicationRunner.rollbackTransaction();
        if (!applicationRunner.isReleased) await applicationRunner.release();
      }

      newCoordinator = await createMaintenanceCoordinator(context.dataSourceB);
      const newOperationId = randomUUID();
      newFence = await newCoordinator.acquire(tenantA.id, newOperationId);
      expect(BigInt(newFence.fencingToken)).toBe(BigInt(oldFence.fencingToken) + 1n);
      const tenantBRunner = context.dataSourceB.createQueryRunner();
      try {
        await tenantBRunner.connect();
        await tenantBRunner.startTransaction('READ COMMITTED');
        await tenantBRunner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantB.id]);
        await tenantBRunner.query('UPDATE tenants SET nome = $2 WHERE id = $1::uuid', [tenantB.id, 'B remains writable during new A fence']);
        await tenantBRunner.commitTransaction();
      } finally {
        if (tenantBRunner.isTransactionActive) await tenantBRunner.rollbackTransaction();
        if (!tenantBRunner.isReleased) await tenantBRunner.release();
      }
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantB.id }))
        .resolves.toMatchObject({ nome: 'B remains writable during new A fence' });
      const durable = await context.observer.query(
        'SELECT state, operation_id::text, fencing_token::text FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid',
        [tenantA.id],
      );
      expect(durable).toEqual([{ state: 'MAINTENANCE', operation_id: newOperationId, fencing_token: newFence.fencingToken }]);
      await expect(points.verifyReadyPoint(tenantA.id, point.id, point.schemaVersion))
        .resolves.toMatchObject({ id: point.id, tenantId: tenantA.id });
      await newCoordinator.release(newFence);
      newFence = undefined;
    } finally {
      if (newFence && newCoordinator) await newCoordinator.release(newFence).catch(() => undefined);
      await coordinator.release(oldFence).catch(() => undefined);
      await capture.handle.dispose();
    }
  });

  it('does not clear an unknown stale maintenance row without recovery-point evidence', async () => {
    const tenant = await context.observer.getRepository(Tenant).save({ nome: 'Unknown stale fence', slug: `stale-unknown-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE });
    tenantIds.push(tenant.id);
    const oldOperationId = randomUUID();
    const nextOperationId = randomUUID();
    await context.observer.query(
      `INSERT INTO tenant_recovery_maintenance (tenant_id, operation_id, fencing_token, state)
       VALUES ($1::uuid, $2::uuid, 19, 'MAINTENANCE')`,
      [tenant.id, oldOperationId],
    );
    const coordinator = await createMaintenanceCoordinator(context.dataSourceA);
    await expect(coordinator.acquire(tenant.id, nextOperationId))
      .rejects.toMatchObject({ code: 'TENANT_RECOVERY_MAINTENANCE_ALREADY_ACTIVE' });
    await expect(context.observer.query(
      'SELECT state, operation_id::text, fencing_token::text FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid',
      [tenant.id],
    )).resolves.toEqual([{ state: 'MAINTENANCE', operation_id: oldOperationId, fencing_token: '19' }]);
  });

  it('rejects unsupported tenant records before maintenance and rolls back a failed executor transaction', async () => {
    const [tenantUnsupported, tenantRollback] = await Promise.all([
      context.observer.getRepository(Tenant).save({ nome: 'Unsupported record tenant', slug: `unsupported-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }),
      context.observer.getRepository(Tenant).save({ nome: 'Rollback executor original', slug: `rollback-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }),
    ]);
    tenantIds.push(tenantUnsupported.id, tenantRollback.id);
    await context.observer.getRepository(Pedido).save({ tenantId: tenantUnsupported.id, total: 88, status: 'FEITO' } as any);
    const integrity = new TenantRecoveryIntegrityVerifier();
    const points = new TenantRecoveryPointService(context.dataSourceA, pointStorage, integrity);
    const schemaVersion = await points.getCurrentSchemaVersion();
    const coordinator = await createMaintenanceCoordinator(context.dataSourceA);
    const executor = new TenantRecoveryRestoreExecutor(context.dataSourceA, coordinator, points, integrity);
    const captureAndPoint = async (tenantId: string) => {
      const capture = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({
        sourceTenantId: tenantId,
        packageId: `executor-reject-${randomUUID()}`,
        schemaVersion,
        applicationVersion: 'op34-synthetic-app-1',
        migrationVersion: 'schema-sync-plus-recovery-migrations',
      });
      const point = await points.createPreRestorePoint({ tenantId, operationId: randomUUID(), handle: capture.handle, expectedManifestSha256: capture.manifestChecksumSha256, expectedSchemaVersion: schemaVersion });
      return { capture, point };
    };
    const unsupported = await captureAndPoint(tenantUnsupported.id);
    const unsupportedPointCount = await context.observer.query('SELECT count(*)::int AS count FROM tenant_recovery_points WHERE tenant_id = $1::uuid', [tenantUnsupported.id]);
    await expect(executor.execute({
      tenantId: tenantUnsupported.id,
      recoveryPointId: unsupported.point.id,
      expectedSchemaVersion: schemaVersion,
      confirmation: `RESTORE ${tenantUnsupported.id} ${unsupported.point.id}`,
      reason: 'Unsupported record must fail closed',
      actor: { id: randomUUID(), email: 'synthetic-superadmin@example.invalid', cargo: 'SUPER_ADMIN' },
    })).rejects.toMatchObject({ code: 'UNSUPPORTED_RESTORE_COVERAGE' });
    const unsupportedPointCountAfter = await context.observer.query('SELECT count(*)::int AS count FROM tenant_recovery_points WHERE tenant_id = $1::uuid', [tenantUnsupported.id]);
    expect(unsupportedPointCountAfter[0].count).toBe(unsupportedPointCount[0].count);
    await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantUnsupported.id }))
      .resolves.toMatchObject({ nome: 'Unsupported record tenant' });
    await unsupported.capture.handle.dispose();

    const tenantMissingEmployee = await context.observer.getRepository(Tenant).save({
      nome: 'Missing employee identity tenant', slug: `missing-employee-${randomUUID().slice(0, 8)}`,
      status: TenantStatus.ATIVO, plano: TenantPlano.FREE,
    });
    tenantIds.push(tenantMissingEmployee.id);
    const missingEmployee = await context.observer.getRepository(Funcionario).save({
      tenantId: tenantMissingEmployee.id, nome: 'Snapshot-only employee',
      email: 'snapshot-only@example.invalid', senha: 'synthetic-hash-missing',
      cargo: Cargo.GARCOM, status: FuncionarioStatus.ATIVO,
    } as any);
    const missingEmployeePoint = await captureAndPoint(tenantMissingEmployee.id);
    await context.observer.getRepository(Funcionario).delete(missingEmployee.id);
    const missingMaintenanceBefore = await context.observer.query(
      'SELECT count(*)::int AS count FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid',
      [tenantMissingEmployee.id],
    );
    try {
      await expect(executor.execute({
        tenantId: tenantMissingEmployee.id,
        recoveryPointId: missingEmployeePoint.point.id,
        expectedSchemaVersion: schemaVersion,
        confirmation: `RESTORE ${tenantMissingEmployee.id} ${missingEmployeePoint.point.id}`,
        reason: 'Missing employee identity must fail closed',
        actor: { id: randomUUID(), email: 'synthetic-superadmin@example.invalid', cargo: 'SUPER_ADMIN' },
      })).rejects.toMatchObject({ code: 'UNSUPPORTED_REFERENCE' });
      const missingMaintenanceAfter = await context.observer.query(
        'SELECT count(*)::int AS count FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid',
        [tenantMissingEmployee.id],
      );
      expect(missingMaintenanceAfter[0].count).toBe(missingMaintenanceBefore[0].count);
    } finally {
      await missingEmployeePoint.capture.handle.dispose();
    }

    const rollbackEmployee = await context.observer.getRepository(Funcionario).save({
      tenantId: tenantRollback.id, nome: 'Rollback employee snapshot',
      email: 'rollback-employee@example.invalid', senha: 'synthetic-hash-rollback-snapshot',
      cargo: Cargo.GARCOM, status: FuncionarioStatus.ATIVO,
    } as any);
    const rollbackShift = await context.observer.getRepository(TurnoFuncionario).save({
      tenantId: tenantRollback.id, funcionarioId: rollbackEmployee.id,
      checkIn: new Date('2026-12-01T16:00:00.000Z'), horasTrabalhadas: 180, ativo: false,
    } as any);

    const rollbackCapture = await captureAndPoint(tenantRollback.id);
    await context.observer.getRepository(Tenant).update(tenantRollback.id, { nome: 'Rollback executor mutated', status: TenantStatus.SUSPENSO });
    await context.observer.getRepository(Funcionario).update(rollbackEmployee.id, {
      nome: 'Rollback employee mutated', email: 'rollback-current@example.invalid',
      senha: 'synthetic-hash-rollback-current', cargo: Cargo.GERENTE, status: FuncionarioStatus.INATIVO,
    } as any);
    await context.observer.getRepository(TurnoFuncionario).update(rollbackShift.id, {
      checkIn: new Date('2026-12-02T16:00:00.000Z'), horasTrabalhadas: 240, ativo: true,
    } as any);
    const constraintName = `ck_restore_reject_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    await context.observer.query(`ALTER TABLE audit_logs ADD CONSTRAINT "${constraintName}" CHECK ("entityName" <> 'TenantRecoveryRestore') NOT VALID`);
    try {
      await expect(executor.execute({
        tenantId: tenantRollback.id,
        recoveryPointId: rollbackCapture.point.id,
        expectedSchemaVersion: schemaVersion,
        confirmation: `RESTORE ${tenantRollback.id} ${rollbackCapture.point.id}`,
        reason: 'Synthetic audit constraint forces rollback',
        actor: { id: randomUUID(), email: 'synthetic-superadmin@example.invalid', cargo: 'SUPER_ADMIN' },
      })).rejects.toMatchObject({ code: 'RESTORE_TRANSACTION_FAILED' } satisfies Partial<TenantRecoveryRestoreError>);
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantRollback.id }))
        .resolves.toMatchObject({ nome: 'Rollback executor mutated', status: TenantStatus.SUSPENSO });
      await expect(context.observer.getRepository(Funcionario).findOneByOrFail({ id: rollbackEmployee.id }))
        .resolves.toMatchObject({
          nome: 'Rollback employee mutated', email: 'rollback-current@example.invalid',
          senha: 'synthetic-hash-rollback-current', cargo: Cargo.GERENTE, status: FuncionarioStatus.INATIVO,
        });
      await expect(context.observer.getRepository(TurnoFuncionario).findOneByOrFail({ id: rollbackShift.id }))
        .resolves.toMatchObject({ checkIn: new Date('2026-12-02T16:00:00.000Z'), horasTrabalhadas: 240, ativo: true });
      const maintenance = await context.observer.query('SELECT state FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid', [tenantRollback.id]);
      expect(maintenance[0]?.state).toBe('OPEN');
    } finally {
      await context.observer.query(`ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS "${constraintName}"`);
      await rollbackCapture.capture.handle.dispose();
    }
  });

  it('derives restore compatibility from the configured recovery migrations and rejects partial or unknown history', async () => {
    const points = new TenantRecoveryPointService(context.dataSourceA, pointStorage, new TenantRecoveryIntegrityVerifier());
    const version = await points.getCurrentSchemaVersion();
    expect(version).toMatch(/^typeorm:1:[a-f0-9]{64}$/);

    const incompleteHistoryRunner = context.observer.createQueryRunner();
    await incompleteHistoryRunner.connect();
    await incompleteHistoryRunner.startTransaction();
    try {
      await incompleteHistoryRunner.query('DELETE FROM public."migrations" WHERE id = (SELECT MAX(id) FROM public."migrations")');
      await expect(points.getCurrentSchemaVersion(incompleteHistoryRunner))
        .rejects.toMatchObject({ code: 'SCHEMA_VERSION_MISMATCH' });
    } finally {
      await incompleteHistoryRunner.rollbackTransaction();
      await incompleteHistoryRunner.release();
    }

    const unknownHistoryRunner = context.observer.createQueryRunner();
    await unknownHistoryRunner.connect();
    await unknownHistoryRunner.startTransaction();
    try {
      await unknownHistoryRunner.query(
        'INSERT INTO public."migrations" (timestamp, name) VALUES ($1, $2)',
        [9999999999999, 'UnregisteredRestoreSchemaMigration9999999999999'],
      );
      await expect(points.getCurrentSchemaVersion(unknownHistoryRunner))
        .rejects.toMatchObject({ code: 'SCHEMA_VERSION_MISMATCH' });
    } finally {
      await unknownHistoryRunner.rollbackTransaction();
      await unknownHistoryRunner.release();
    }
  });

  it('prevents a stale transaction from committing after coordinator lock loss while a newer fence waits', async () => {
    const tenant = await context.observer.getRepository(Tenant).save({ nome: 'Fencing race original', slug: `fence-race-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE });
    tenantIds.push(tenant.id);
    const coordinator = await createMaintenanceCoordinator(context.dataSourceA);
    const nextCoordinator = await createMaintenanceCoordinator(context.dataSourceB);
    const operationId = randomUUID();
    const writeRunner = context.dataSourceA.createQueryRunner();
    let writeRunnerConnected = false;
    let fencePromise: ReturnType<TenantRecoveryMaintenanceCoordinator['acquire']> | undefined;
    let fence: Awaited<ReturnType<TenantRecoveryMaintenanceCoordinator['acquire']>> | undefined;
    const admissionDataSource = (coordinator as unknown as { admissionDataSource(): DataSource }).admissionDataSource();
    const runner = admissionDataSource.createQueryRunner();
    let runnerConnected = false;
    let recoveryUpdate: Promise<unknown> | undefined;
    let nextFencePromise: Promise<{ value: Awaited<ReturnType<TenantRecoveryMaintenanceCoordinator['acquire']>> } | { error: unknown }> | undefined;
    let nextFence: Awaited<ReturnType<TenantRecoveryMaintenanceCoordinator['acquire']>> | undefined;
    try {
      // A normal A write acquires the shared DB fence before the exclusive maintenance fence.
      await writeRunner.connect();
      writeRunnerConnected = true;
      await writeRunner.startTransaction('READ COMMITTED');
      await writeRunner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenant.id]);
      await writeRunner.manager.getRepository(Tenant).update(tenant.id, { nome: 'Fencing race drained write' });
      fencePromise = coordinator.acquire(tenant.id, operationId);
      let fenceSettled = false;
      void fencePromise.then(() => { fenceSettled = true; });
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(fenceSettled).toBe(false);
      await writeRunner.commitTransaction();
      fence = await fencePromise;
      if (!fence) throw new Error('Synthetic test could not acquire maintenance fence after draining A write');

      await runner.connect();
      runnerConnected = true;
      await runner.startTransaction('READ COMMITTED');
      await coordinator.assertCurrentWithinTransaction(runner, fence);

      const sessions = (coordinator as unknown as { maintenanceSessions: Map<string, { runner: { query(sql: string): Promise<Array<{ pid: number | string }>> } }> }).maintenanceSessions;
      const lockSession = sessions.get(`${tenant.id}:${operationId}`);
      if (!lockSession) throw new Error('Synthetic test could not locate the coordinator lock session');
      const pidRow = (await lockSession.runner.query('SELECT pg_backend_pid() AS pid'))[0];
      await context.observer.query('SELECT pg_terminate_backend($1::int)', [pidRow.pid]);

      let recoveryUpdateSettled = false;
      recoveryUpdate = context.observer.query(
        "UPDATE tenant_recovery_maintenance SET state = 'OPEN', updated_at = CURRENT_TIMESTAMP WHERE tenant_id = $1::uuid",
        [tenant.id],
      ).then((result) => { recoveryUpdateSettled = true; return result; });
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(recoveryUpdateSettled).toBe(false);

      let nextFenceSettled = false;
      nextFencePromise = nextCoordinator.acquire(tenant.id, randomUUID()).then((value) => {
        nextFenceSettled = true;
        return { value };
      }, (error: unknown) => {
        nextFenceSettled = true;
        return { error };
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(nextFenceSettled).toBe(false);

      await expect(coordinator.assertCurrentWithinTransaction(runner, fence))
        .rejects.toMatchObject({ code: 'TENANT_RECOVERY_MAINTENANCE_STALE_FENCE' });
      await runner.rollbackTransaction();
      expect(runner.isTransactionActive).toBe(false);
      const previousFencingToken = BigInt(fence.fencingToken);
      await expect(coordinator.release(fence))
        .rejects.toMatchObject({ code: 'TENANT_RECOVERY_MAINTENANCE_STALE_FENCE' });
      fence = undefined;
      await recoveryUpdate;
      const nextResult = await nextFencePromise;
      if ('error' in nextResult) throw nextResult.error;
      nextFence = nextResult.value;
      expect(BigInt(nextFence.fencingToken)).toBeGreaterThan(previousFencingToken);
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenant.id }))
        .resolves.toMatchObject({ nome: 'Fencing race drained write' });
      const durable = await context.observer.query(
        'SELECT operation_id::text, fencing_token::text, state FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid',
        [tenant.id],
      );
      expect(durable[0]).toMatchObject({ operation_id: nextFence.operationId, fencing_token: nextFence.fencingToken, state: 'MAINTENANCE' });
    } finally {
      if (writeRunner.isTransactionActive) await writeRunner.rollbackTransaction();
      if (writeRunnerConnected && !writeRunner.isReleased) await writeRunner.release();
      if (!fence && fencePromise) fence = await fencePromise.catch(() => undefined);
      if (fence) await coordinator.release(fence);
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      if (runnerConnected && !runner.isReleased) await runner.release();
      if (recoveryUpdate) await recoveryUpdate.catch(() => undefined);
      if (nextFencePromise && !nextFence) {
        const pending = await nextFencePromise;
        if ('value' in pending) nextFence = pending.value;
      }
      if (nextFence) await nextCoordinator.release(nextFence);
    }
  });
});
