import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { In, QueryRunner } from 'typeorm';
import { Cliente } from '../../src/modulos/cliente/entities/cliente.entity';
import { Comanda } from '../../src/modulos/comanda/entities/comanda.entity';
import { ComandaAgregado } from '../../src/modulos/comanda/entities/comanda-agregado.entity';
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
import { TurnoFuncionario } from '../../src/modulos/turno/entities/turno-funcionario.entity';
import { AberturaCaixa, StatusCaixa } from '../../src/modulos/caixa/entities/abertura-caixa.entity';
import { PaginaEvento } from '../../src/modulos/pagina-evento/entities/pagina-evento.entity';
import { PaymentTransaction, TransactionStatus, TransactionType } from '../../src/modulos/payment/entities/payment-transaction.entity';
import { PaymentGateway } from '../../src/modulos/payment/entities/payment-config.entity';
import { BillingCycle, Subscription, SubscriptionStatus } from '../../src/modulos/payment/entities/subscription.entity';
import { Plan } from '../../src/modulos/plan/entities/plan.entity';
import { RetiradaItem } from '../../src/modulos/pedido/entities/retirada-item.entity';
import { RetiradaItemRepository } from '../../src/modulos/pedido/retirada-item.repository';
import { TenantRecoveryCaptureService } from '../../src/modulos/tenant-recovery/tenant-recovery-capture.service';
import { LocalTenantRecoveryArtifactStore, RecoveryPackageHandle } from '../../src/modulos/tenant-recovery/tenant-recovery-artifact-store';
import { TenantRecoveryIntegrityVerifier } from '../../src/modulos/tenant-recovery/tenant-recovery-integrity-verifier';
import { TenantRecoveryMaintenanceCoordinator } from '../../src/modulos/tenant-recovery/tenant-recovery-maintenance-coordinator';
import { TenantRecoveryPointService } from '../../src/modulos/tenant-recovery/tenant-recovery-point.service';
import { TENANT_RECOVERY_ENTITY_REGISTRY } from '../../src/modulos/tenant-recovery/tenant-recovery-entity.registry';
import { getTenantRecoveryRestoreCoverage } from '../../src/modulos/tenant-recovery/tenant-recovery-restore-coverage';
import { TenantRecoveryRestoreError, TenantRecoveryRestoreExecutor } from '../../src/modulos/tenant-recovery/tenant-recovery-restore-executor.service';
import { TenantRecoveryPointObjectStorage } from '../../src/modulos/tenant-recovery/tenant-recovery-point-storage';
import { TrialExpirationTransitionService } from '../../src/common/tenant/services/trial-expiration-transition.service';
import { SubscriptionRlsContextService } from '../../src/common/tenant/subscription-rls-context.service';
import { createPostgresIntegrationContext, PostgresIntegrationContext } from '../helpers/postgres-integration-context';

const hash = (contents: Buffer): string => createHash('sha256').update(contents).digest('hex');

async function withTenantRlsContext<T>(
  dataSource: PostgresIntegrationContext['observer'],
  tenantId: string,
  operation: (runner: QueryRunner) => Promise<T>,
  commitOnSuccess = false,
): Promise<T> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
    await runner.query("SELECT set_config('app.subscription_scope', 'tenant', true)");
    const result = await operation(runner);
    if (commitOnSuccess) await runner.commitTransaction();
    else await runner.rollbackTransaction();
    return result;
  } catch (error) {
    if (runner.isTransactionActive) await runner.rollbackTransaction();
    throw error;
  } finally {
    await runner.release();
  }
}

async function snapshotTenantRows(dataSource: PostgresIntegrationContext['observer'], tenantId: string): Promise<Record<string, unknown>> {
  return withTenantRlsContext(dataSource, tenantId, async (runner) => {
    const tenantTables = new Map<string, string>();
    for (const entry of TENANT_RECOVERY_ENTITY_REGISTRY.filter((item) => item.tenantColumn && item.includePolicy !== 'EXCLUDE')) {
      const databaseColumn = dataSource.getMetadata(entry.entityClass).findColumnWithPropertyName(entry.tenantColumn!)?.databaseName;
      if (!databaseColumn) throw new Error(`Tenant column metadata is missing for recovery snapshot entity ${entry.entityName}`);
      tenantTables.set(entry.tableName, databaseColumn);
    }
    tenantTables.set('tenant_recovery_points', 'tenant_id');
    tenantTables.set('tenant_recovery_maintenance', 'tenant_id');
    const snapshot: Record<string, unknown> = {};
    for (const [tableName, tenantColumn] of tenantTables) {
      if (!/^[A-Za-z_][A-Za-z0-9_$]*$/.test(tableName)) throw new Error('Unexpected synthetic schema table name');
      const quotedTable = `"${tableName}"`;
      if (!/^[A-Za-z_][A-Za-z0-9_$]*$/.test(tenantColumn)) {
        throw new Error(`Tenant column metadata is missing for recovery snapshot table ${tableName}`);
      }
      const quotedTenantColumn = `"${tenantColumn}"`;
      const rows = await runner.query(
        `SELECT COALESCE(jsonb_agg(row_json ORDER BY row_json::text), '[]'::jsonb) AS rows FROM (SELECT to_jsonb(t) AS row_json FROM public.${quotedTable} t WHERE t.${quotedTenantColumn} = $1::uuid) scoped`,
        [tenantId],
      );
      snapshot[tableName] = rows[0].rows;
    }
    return snapshot;
  });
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

/**
 * Deliberately test-only restore slice. It restores the tenant root and Cliente
 * rows from a verified captured package; it is not the application restore executor.
 */
async function restoreTenantAndCustomersForSyntheticProof(input: {
  dataSource: PostgresIntegrationContext['dataSourceA'];
  coordinator: TenantRecoveryMaintenanceCoordinator;
  fence: Awaited<ReturnType<TenantRecoveryMaintenanceCoordinator['acquire']>>;
  handle: RecoveryPackageHandle;
  targetTenantId: string;
  expectedManifestSha256: string;
  failAfterRoot?: boolean;
}): Promise<void> {
  const verifier = new TenantRecoveryIntegrityVerifier();
  const verification = await verifier.verifyHandle(input.handle, input.expectedManifestSha256);
  if (!verification.valid) throw new Error('PACKAGE_INTEGRITY_INVALID');
  const manifest = verification.manifest;
  if (manifest.sourceTenantId.toLowerCase() !== input.targetTenantId.toLowerCase()) {
    throw new Error('PACKAGE_TENANT_MISMATCH');
  }

  const lines = async (path: string): Promise<Array<Record<string, unknown>>> => {
    const text = gunzipSync(await input.handle.read(path)).toString('utf8');
    return text.split('\n').filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
  };
  const rootRows = await lines('database/tenants.jsonl.gz');
  const customers = await lines('database/clientes.jsonl.gz');
  if (rootRows.length !== 1 || rootRows[0].id !== input.targetTenantId) throw new Error('PACKAGE_TENANT_MISMATCH');
  if (customers.some((row) => row.tenantId !== input.targetTenantId)) throw new Error('PACKAGE_TENANT_MISMATCH');

  await input.coordinator.assertCurrent(input.fence);
  await input.dataSource.transaction(async (manager) => {
    await input.coordinator.assertCurrent(input.fence);
    await manager.getRepository(Tenant).save(rootRows[0] as never);
    if (input.failAfterRoot) throw new Error('SYNTHETIC_RESTORE_FAILURE');
    if (customers.length) await manager.getRepository(Cliente).save(customers as never);
    await input.coordinator.assertCurrent(input.fence);
  });
}

describe('Synthetic tenant restore path (PostgreSQL + local protected recovery storage)', () => {
  let context: PostgresIntegrationContext;
  let pointStorage: SyntheticLocalRecoveryPointStorage;
  const tenantIds: string[] = [];
  const planIds: string[] = [];

  beforeAll(async () => {
    context = await createPostgresIntegrationContext();
    pointStorage = await SyntheticLocalRecoveryPointStorage.create();
    const rows = await context.observer.query("SELECT to_regclass('public.tenant_recovery_points') AS table_name");
    if (!rows[0]?.table_name) throw new Error('Canonical db:install schema with tenant recovery points is required');
  });

  afterAll(async () => {
    if (context?.observer?.isInitialized && tenantIds.length) {
      for (const tenantId of tenantIds) {
        await withTenantRlsContext(context.observer, tenantId, async (runner) => {
          await runner.query('DELETE FROM tenant_recovery_points WHERE tenant_id = $1::uuid', [tenantId]);
          await runner.query('DELETE FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid', [tenantId]);
          await runner.query('DELETE FROM tenant_timeline_events WHERE tenant_id = $1::uuid', [tenantId]);
          await runner.manager.getRepository(PaymentTransaction).delete({ tenantId });
          await runner.manager.getRepository(Subscription).delete({ tenantId });
        }, true);
      }
      await context.observer.getRepository(AberturaCaixa).delete({ tenantId: In(tenantIds) });
      await context.observer.getRepository(TurnoFuncionario).delete({ tenantId: In(tenantIds) });
      await context.observer.getRepository(Funcionario).delete({ tenantId: In(tenantIds) });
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
    if (context?.observer?.isInitialized && planIds.length) {
      await context.observer.getRepository(Plan).delete(planIds);
    }
    if (context?.observer?.isInitialized) await context.cleanup();
    await pointStorage?.dispose();
  });

  it('fences scheduler and SUPER_ADMIN trial writes per tenant and exercises new FORCE RLS policies', async () => {
    const planRepository = context.observer.getRepository(Plan);
    let freePlan = await planRepository.findOne({ where: { code: TenantPlano.FREE } });
    if (!freePlan) {
      freePlan = await planRepository.save({ code: TenantPlano.FREE, name: 'Synthetic FREE', isActive: true } as Plan);
      planIds.push(freePlan.id);
    } else if (!freePlan.isActive) {
      throw new Error('Synthetic FREE plan exists but is inactive; refusing to change baseline plan state.');
    }

    const [tenantA, tenantB, tenantC] = await Promise.all(['A', 'B', 'C'].map((suffix) =>
      context.observer.getRepository(Tenant).save({
        nome: `Trial admission ${suffix}`,
        slug: `trial-admission-${suffix.toLowerCase()}-${randomUUID().slice(0, 8)}`,
        status: TenantStatus.TRIAL,
        plano: TenantPlano.PRO,
        trialEndsAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
      }),
    ));
    tenantIds.push(tenantA.id, tenantB.id, tenantC.id);

    const coordinator = new TenantRecoveryMaintenanceCoordinator(context.dataSourceA);
    const service = new TrialExpirationTransitionService(
      context.observer.getRepository(Tenant),
      context.dataSourceA,
      new SubscriptionRlsContextService(context.dataSourceA),
      coordinator,
    );
    const fence = await coordinator.acquire(tenantA.id, randomUUID());
    try {
      await expect(service.expireEligibleTrialToFreeInternally({ tenantId: tenantA.id, source: 'TRIAL_LIFECYCLE_JOB' }))
        .rejects.toMatchObject({ code: 'TENANT_RECOVERY_MAINTENANCE_ALREADY_ACTIVE' });

      await expect(service.expireEligibleTrialToFreeInternally({ tenantId: tenantB.id, source: 'TRIAL_LIFECYCLE_JOB' }))
        .resolves.toMatchObject({ updated: true });
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantA.id }))
        .resolves.toMatchObject({ status: TenantStatus.TRIAL, plano: TenantPlano.PRO });
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantB.id }))
        .resolves.toMatchObject({ status: TenantStatus.ATIVO, plano: TenantPlano.FREE });

      await expect(service.execute({ confirmation: 'EXPIRE_TRIALS_TO_ACTIVE_FREE', expectedCandidateCount: 2 }, { id: '00000000-0000-4000-8000-000000000099' }))
        .rejects.toMatchObject({ code: 'TENANT_RECOVERY_MAINTENANCE_ALREADY_ACTIVE' });
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantC.id }))
        .resolves.toMatchObject({ status: TenantStatus.TRIAL, plano: TenantPlano.PRO });
    } finally {
      await coordinator.release(fence);
    }

    await expect(service.execute({ confirmation: 'EXPIRE_TRIALS_TO_ACTIVE_FREE', expectedCandidateCount: 2 }, { id: '00000000-0000-4000-8000-000000000099' }))
      .resolves.toMatchObject({ updatedCount: 2, alreadyClean: false });
    for (const tenantId of [tenantA.id, tenantC.id]) {
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantId }))
        .resolves.toMatchObject({ status: TenantStatus.ATIVO, plano: TenantPlano.FREE });
    }

    const rlsStates = await context.observer.query(`
      SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      WHERE c.oid IN ('public.medalhas'::regclass, 'public.medalhas_garcons'::regclass, 'public.retiradas_itens'::regclass)
      ORDER BY c.relname
    `);
    expect(rlsStates).toEqual([
      { relname: 'medalhas', relrowsecurity: true, relforcerowsecurity: true },
      { relname: 'medalhas_garcons', relrowsecurity: true, relforcerowsecurity: true },
      { relname: 'retiradas_itens', relrowsecurity: true, relforcerowsecurity: true },
    ]);
    await expect(context.dataSourceA.query('SELECT id FROM public.retiradas_itens'))
      .resolves.toHaveLength(0);
    await expect(context.dataSourceA.transaction(async (manager) => {
      await manager.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA.id]);
      return manager.query('SELECT id FROM public.retiradas_itens WHERE tenant_id = $1::uuid', [tenantB.id]);
    })).resolves.toHaveLength(0);
    const retiradaRepository = new RetiradaItemRepository(
      context.dataSourceA.getRepository(RetiradaItem),
      context.dataSourceA,
      coordinator,
      { hasTenant: () => true, getTenantId: () => tenantA.id } as any,
      undefined,
    );
    await expect(retiradaRepository.save({
      tenantId: tenantA.id,
      itemPedidoId: randomUUID(),
      garcomId: randomUUID(),
      ambienteId: randomUUID(),
    } as any)).rejects.toMatchObject({ driverError: { code: '23503' } });

    const medalhaId = randomUUID();
    await expect(withTenantRlsContext(context.dataSourceA, tenantA.id, (runner) => runner.query(`
      INSERT INTO public.medalhas (id, tenant_id, tipo, nome, descricao, icone, nivel, requisitos, ativo)
      VALUES ($1::uuid, $2::uuid, 'ROOKIE', 'Synthetic medal', 'RLS test', 'star', 'bronze', '{}'::jsonb, true)
    `, [medalhaId, tenantA.id]), true)).resolves.toBeDefined();
    await expect(withTenantRlsContext(context.dataSourceB, tenantB.id, (runner) => runner.query(
      'SELECT id FROM public.medalhas WHERE id = $1::uuid', [medalhaId],
    ))).resolves.toHaveLength(0);
    await expect(withTenantRlsContext(context.dataSourceA, tenantA.id, (runner) => runner.query(
      'SELECT id FROM public.medalhas WHERE id = $1::uuid', [medalhaId],
    ))).resolves.toHaveLength(1);
    await expect(withTenantRlsContext(context.dataSourceA, tenantA.id, (runner) => runner.query(`
      INSERT INTO public.medalhas (id, tenant_id, tipo, nome, descricao, icone, nivel, requisitos, ativo)
      VALUES ($1::uuid, $2::uuid, 'ROOKIE', 'Wrong tenant medal', 'RLS test', 'star', 'bronze', '{}'::jsonb, true)
    `, [randomUUID(), tenantB.id]), true)).rejects.toMatchObject({ code: '42501' });
    await expect(withTenantRlsContext(context.dataSourceA, tenantA.id, (runner) => runner.query(`
      INSERT INTO public.retiradas_itens (id, tenant_id, item_pedido_id, garcom_id, ambiente_id)
      VALUES ($1::uuid, $2::uuid, $3::uuid, $3::uuid, $3::uuid)
    `, [randomUUID(), tenantB.id, randomUUID()]), true)).rejects.toMatchObject({ code: '42501' });
  });

  it('captures A, stores a verified recovery point, rolls back a failed attempt, then restores A while B and finance stay intact', async () => {
    const [tenantA, tenantB] = await Promise.all([
      context.observer.getRepository(Tenant).save({ nome: 'Restore A original', slug: `restore-a-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }),
      context.observer.getRepository(Tenant).save({ nome: 'Restore B unchanged', slug: `restore-b-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }),
    ]);
    tenantIds.push(tenantA.id, tenantB.id);
    const customerA = await context.observer.getRepository(Cliente).save({ tenantId: tenantA.id, cpf: `A${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: 'Customer A original' } as any);
    const customerB = await context.observer.getRepository(Cliente).save({ tenantId: tenantB.id, cpf: `B${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: 'Customer B unchanged' } as any);
    const { subscription, payment } = await withTenantRlsContext(context.observer, tenantA.id, async (runner) => {
      const subscription = await runner.manager.getRepository(Subscription).save({ tenantId: tenantA.id, plano: TenantPlano.BASIC, status: SubscriptionStatus.ACTIVE, billingCycle: BillingCycle.MONTHLY, gateway: PaymentGateway.PICPAY, price: 59 } as any);
      const payment = await runner.manager.getRepository(PaymentTransaction).save({ tenantId: tenantA.id, subscriptionId: subscription.id, gateway: PaymentGateway.PICPAY, type: TransactionType.SUBSCRIPTION, status: TransactionStatus.APPROVED, amount: 59 } as any);
      return { subscription, payment };
    }, true);
    const pointService = new TenantRecoveryPointService(context.observer, pointStorage, new TenantRecoveryIntegrityVerifier());
    const schemaVersion = await pointService.getCurrentSchemaVersion();
    const capture = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({
      sourceTenantId: tenantA.id,
      packageId: `restore-proof-${randomUUID()}`,
      schemaVersion,
      applicationVersion: 'op34-synthetic-app-1',
      migrationVersion: 'canonical-db-install',
    });
    const receipt = await pointService.createPreRestorePoint({
      tenantId: tenantA.id,
      operationId: randomUUID(),
      handle: capture.handle,
      expectedManifestSha256: capture.manifestChecksumSha256,
      expectedSchemaVersion: schemaVersion,
    });

    const restartedPointService = new TenantRecoveryPointService(context.observer, pointStorage, new TenantRecoveryIntegrityVerifier());
    const verifiedReceipt = await restartedPointService.verifyReadyPoint(tenantA.id, receipt.id, schemaVersion);
    const metadataBytes = await pointStorage.readObject(`${verifiedReceipt.objectPrefix}recovery-point.json`);
    const metadata = JSON.parse(metadataBytes.toString('utf8')) as { artifacts: Array<{ path: string }> };
    const restoredHandle: RecoveryPackageHandle = {
      packageId: capture.handle.packageId,
      read: (path) => pointStorage.readObject(`${verifiedReceipt.objectPrefix}${path}`),
      list: async () => metadata.artifacts.map((artifact) => artifact.path).sort(),
      dispose: async () => undefined,
    };

    const checksumTamperedHandle: RecoveryPackageHandle = {
      ...restoredHandle,
      read: async (path) => path === 'database/clientes.jsonl.gz'
        ? Buffer.concat([await restoredHandle.read(path), Buffer.from('tampered')])
        : restoredHandle.read(path),
    };
    const coordinator = new TenantRecoveryMaintenanceCoordinator(context.dataSourceA);
    const fence = await coordinator.acquire(tenantA.id, randomUUID());
    const capturedRoot = JSON.parse(gunzipSync(await restoredHandle.read('database/tenants.jsonl.gz')).toString('utf8').trim());
    const capturedCustomer = JSON.parse(gunzipSync(await restoredHandle.read('database/clientes.jsonl.gz')).toString('utf8').trim());
    const beforeRejectedInputs = {
      tenant: await context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantA.id }),
      customer: await context.observer.getRepository(Cliente).findOneByOrFail({ id: customerA.id }),
    };

    try {
      await expect(restoreTenantAndCustomersForSyntheticProof({
        dataSource: context.dataSourceA, coordinator, fence, handle: checksumTamperedHandle,
        targetTenantId: tenantA.id, expectedManifestSha256: receipt.manifestSha256,
      })).rejects.toThrow('PACKAGE_INTEGRITY_');
      await expect(restoreTenantAndCustomersForSyntheticProof({
        dataSource: context.dataSourceA, coordinator, fence, handle: restoredHandle,
        targetTenantId: tenantB.id, expectedManifestSha256: receipt.manifestSha256,
      })).rejects.toThrow('PACKAGE_TENANT_MISMATCH');
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantA.id }))
        .resolves.toMatchObject({ nome: beforeRejectedInputs.tenant.nome, status: beforeRejectedInputs.tenant.status });
      await expect(context.observer.getRepository(Cliente).findOneByOrFail({ id: customerA.id }))
        .resolves.toMatchObject({ nome: beforeRejectedInputs.customer.nome });

      await context.observer.getRepository(Tenant).update(tenantA.id, { nome: 'Restore A mutated', status: TenantStatus.SUSPENSO });
      await context.observer.getRepository(Cliente).update(customerA.id, { nome: 'Customer A mutated' });
      const originalFinancial = await context.observer.getRepository(PaymentTransaction).findOneByOrFail({ id: payment.id });

      await expect(restoreTenantAndCustomersForSyntheticProof({
        dataSource: context.dataSourceA, coordinator, fence, handle: restoredHandle,
        targetTenantId: tenantA.id, expectedManifestSha256: receipt.manifestSha256, failAfterRoot: true,
      })).rejects.toThrow('SYNTHETIC_RESTORE_FAILURE');
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantA.id }))
        .resolves.toMatchObject({ nome: 'Restore A mutated', status: TenantStatus.SUSPENSO });

      await restoreTenantAndCustomersForSyntheticProof({
        dataSource: context.dataSourceA, coordinator, fence, handle: restoredHandle,
        targetTenantId: tenantA.id, expectedManifestSha256: receipt.manifestSha256,
      });

      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantA.id }))
        .resolves.toMatchObject({ nome: capturedRoot.nome, status: capturedRoot.status, plano: capturedRoot.plano });
      await expect(context.observer.getRepository(Cliente).findOneByOrFail({ id: customerA.id }))
        .resolves.toMatchObject({ tenantId: tenantA.id, nome: capturedCustomer.nome });
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantB.id }))
        .resolves.toMatchObject({ nome: 'Restore B unchanged', status: TenantStatus.ATIVO });
      await expect(context.observer.getRepository(Cliente).findOneByOrFail({ id: customerB.id }))
        .resolves.toMatchObject({ tenantId: tenantB.id, nome: 'Customer B unchanged' });
      await expect(context.observer.getRepository(PaymentTransaction).findOneByOrFail({ id: payment.id }))
        .resolves.toMatchObject({ status: originalFinancial.status, amount: originalFinancial.amount, tenantId: tenantA.id });
    } finally {
      await coordinator.release(fence);
      await capture.handle.dispose();
    }
  });

  it('upserts the supported restore subset without deleting rows absent from the snapshot', async () => {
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
    const { subscription, payment } = await withTenantRlsContext(context.observer, tenantA.id, async (runner) => {
      const subscription = await runner.manager.getRepository(Subscription).save({ tenantId: tenantA.id, plano: TenantPlano.BASIC, status: SubscriptionStatus.ACTIVE, billingCycle: BillingCycle.MONTHLY, gateway: PaymentGateway.PICPAY, price: 59 } as any);
      const payment = await runner.manager.getRepository(PaymentTransaction).save({ tenantId: tenantA.id, subscriptionId: subscription.id, gateway: PaymentGateway.PICPAY, type: TransactionType.SUBSCRIPTION, status: TransactionStatus.APPROVED, amount: 59 } as any);
      return { subscription, payment };
    }, true);
    const integrity = new TenantRecoveryIntegrityVerifier();
    const points = new TenantRecoveryPointService(context.observer, pointStorage, integrity);
    const schemaVersion = await points.getCurrentSchemaVersion();
    const capture = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({
      sourceTenantId: tenantA.id,
      packageId: `executor-${randomUUID()}`,
      schemaVersion,
      applicationVersion: 'op34-synthetic-app-1',
      migrationVersion: 'canonical-db-install',
    });
    const sourcePoint = await points.createPreRestorePoint({
      tenantId: tenantA.id,
      operationId: randomUUID(),
      handle: capture.handle,
      expectedManifestSha256: capture.manifestChecksumSha256,
      expectedSchemaVersion: schemaVersion,
    });
    const extraCustomer = await context.observer.getRepository(Cliente).save({
      tenantId: tenantA.id, cpf: `Z${randomUUID().replaceAll('-', '').slice(0, 10)}`, nome: 'Executor A extra customer preserved',
    } as any);
    const extraEnvironment = await context.observer.getRepository(Ambiente).save({ tenantId: tenantA.id, nome: 'Executor A extra kitchen preserved' } as any);
    const extraCompany = await context.observer.getRepository(Empresa).save({
      tenantId: tenantA.id, nomeFantasia: `Executor A extra company ${randomUUID().slice(0, 8)}`, razaoSocial: 'Executor A extra LTDA',
    } as any);
    const extraTable = await context.observer.getRepository(Mesa).save({
      tenantId: tenantA.id, numero: 9201, status: 'LIVRE', ambienteId: extraEnvironment.id,
    } as any);
    const extraPickup = await context.observer.getRepository(PontoEntrega).save({
      tenantId: tenantA.id, nome: 'Executor A extra pickup preserved', ambientePreparoId: extraEnvironment.id,
      empresaId: extraCompany.id, mesaProximaId: extraTable.id,
    } as any);
    const extraPage = await context.observer.getRepository(PaginaEvento).save({
      tenantId: tenantA.id, titulo: 'Executor A extra page preserved', ativa: true, corPrimaria: '#abcdef',
    } as any);
    const extraEvent = await context.observer.getRepository(Evento).save({
      tenantId: tenantA.id, titulo: 'Executor A extra event preserved', dataEvento: new Date('2026-12-22T18:00:00.000Z'),
      valor: 55, paginaEvento: extraPage,
    } as any);
    const extraProduct = await context.observer.getRepository(Produto).save({
      tenantId: tenantA.id, nome: 'Executor A extra product preserved', preco: 37.5, categoria: 'Extras', ativo: true, ambiente: extraEnvironment,
    } as any);
    const extraShift = await context.observer.getRepository(TurnoFuncionario).save({
      tenantId: tenantA.id, funcionarioId: employeeA.id, checkIn: new Date('2026-12-05T18:00:00.000Z'),
      checkOut: new Date('2026-12-05T23:00:00.000Z'), horasTrabalhadas: 300, ativo: false, eventoId: extraEvent.id,
    } as any);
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
      await context.observer.getRepository(Produto).delete(productA.id);
      await context.observer.getRepository(Ambiente).delete(environmentA.id);
    const originalPayment = await context.observer.getRepository(PaymentTransaction).findOneByOrFail({ id: payment.id });
    const coordinator = new TenantRecoveryMaintenanceCoordinator(context.dataSourceA);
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
        restorationMode: 'UPSERT_ONLY_PRESERVE_UNSNAPSHOTTED_ROWS',
        confirmation: `RESTORE ${tenantA.id} ${sourcePoint.id}`,
        restorableEntities: { Tenant: 1, Empresa: 1, Ambiente: 1, PaginaEvento: 1, Funcionario: 1, Mesa: 1, Produto: 1, PontoEntrega: 1, Evento: 1, TurnoFuncionario: 1, Cliente: 1 },
      });
      expect(preview.entityCoverage.map(({ entityName, tableName, status, disposition, dependencies }) => ({ entityName, tableName, status, disposition, dependencies })))
        .toEqual(getTenantRecoveryRestoreCoverage().map(({ entityName, tableName, status, disposition, dependencies }) => ({ entityName, tableName, status, disposition, dependencies })));
      expect(preview.entityCoverage).toHaveLength(TENANT_RECOVERY_ENTITY_REGISTRY.length);
      expect(preview.entityCoverage).toEqual(expect.arrayContaining([
        expect.objectContaining({ entityName: 'Cliente', snapshotRows: 1, currentRows: 2, minimumUnmatchedRowsPreserved: 1 }),
        expect.objectContaining({ entityName: 'Tenant', disposition: 'RESTORE', snapshotRows: 1 }),
        expect.objectContaining({ entityName: 'Subscription', disposition: 'PRESERVE_CURRENT' }),
        expect.objectContaining({ entityName: 'PaymentTransaction', disposition: 'PRESERVE_CURRENT' }),
        expect.objectContaining({ entityName: 'AberturaCaixa', disposition: 'PRESERVE_CURRENT' }),
        expect.objectContaining({ entityName: 'RefreshToken', disposition: 'REJECT_SNAPSHOT' }),
        expect.objectContaining({ entityName: 'SupportTicket', disposition: 'REJECT_SNAPSHOT' }),
      ]));
      await expect(points.verifyReadyPoint(tenantA.id, sourcePoint.id, schemaVersion))
        .resolves.toMatchObject({ id: sourcePoint.id, tenantId: tenantA.id });
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantA.id }))
        .resolves.toMatchObject({ nome: 'Executor A mutated', status: TenantStatus.SUSPENSO });
      await expect(context.observer.getRepository(Mesa).findOneBy({ id: tableA.id })).resolves.toBeNull();

      const tenantBSnapshot = await snapshotTenantRows(context.observer, tenantB.id);
      const result = await executor.execute({
        tenantId: tenantA.id,
        recoveryPointId: sourcePoint.id,
        expectedSchemaVersion: schemaVersion,
        confirmation: `RESTORE ${tenantA.id} ${sourcePoint.id}`,
        reason: 'Synthetic restore executor verification',
        actor: { id: randomUUID(), email: 'synthetic-superadmin@example.invalid', cargo: 'SUPER_ADMIN' },
        applicationVersion: 'op34-synthetic-app-1',
        migrationVersion: 'canonical-db-install',
      });
      expect(result.restorationMode).toBe('UPSERT_ONLY_PRESERVE_UNSNAPSHOTTED_ROWS');
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantA.id }))
        .resolves.toMatchObject({ nome: 'Executor A snapshot', ...accessState });
      await expect(context.observer.getRepository(Cliente).findOneByOrFail({ id: customerA.id }))
        .resolves.toMatchObject({ tenantId: tenantA.id, nome: 'Executor customer snapshot' });
      await expect(context.observer.getRepository(Cliente).findOneByOrFail({ id: extraCustomer.id }))
        .resolves.toMatchObject({ tenantId: tenantA.id, nome: 'Executor A extra customer preserved' });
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
      await expect(context.observer.getRepository(TurnoFuncionario).findOneByOrFail({ id: extraShift.id }))
        .resolves.toMatchObject({ tenantId: tenantA.id, funcionarioId: employeeA.id, eventoId: extraEvent.id, horasTrabalhadas: 300 });
      await expect(context.observer.getRepository(AberturaCaixa).findOneByOrFail({ id: opening.id }))
        .resolves.toMatchObject({ tenantId: tenantA.id, funcionarioId: employeeA.id, turnoFuncionarioId: shiftA.id, valorInicial: '42.00' });
      await expect(context.observer.getRepository(Ambiente).findOneByOrFail({ id: environmentA.id }))
        .resolves.toMatchObject({ id: environmentA.id, tenantId: tenantA.id, nome: 'Executor A kitchen' });
      await expect(context.observer.getRepository(Ambiente).findOneByOrFail({ id: extraEnvironment.id }))
        .resolves.toMatchObject({ tenantId: tenantA.id, nome: 'Executor A extra kitchen preserved' });
      await expect(context.observer.getRepository(Mesa).findOneByOrFail({ id: tableA.id }))
        .resolves.toMatchObject({ id: tableA.id, tenantId: tenantA.id, ambienteId: environmentA.id });
      await expect(context.observer.getRepository(Mesa).findOneByOrFail({ id: extraTable.id }))
        .resolves.toMatchObject({ tenantId: tenantA.id, ambienteId: extraEnvironment.id });
      await expect(context.observer.getRepository(Produto).findOneByOrFail({ id: productA.id }))
        .resolves.toMatchObject({ id: productA.id, tenantId: tenantA.id, nome: 'Executor A product snapshot' });
      await expect(context.observer.getRepository(Produto).findOneByOrFail({ id: extraProduct.id }))
        .resolves.toMatchObject({ tenantId: tenantA.id, nome: 'Executor A extra product preserved' });
      await expect(context.observer.getRepository(Empresa).findOneByOrFail({ id: companyA.id }))
        .resolves.toMatchObject({ id: companyA.id, tenantId: tenantA.id, nomeFantasia: 'Executor A company snapshot' });
      await expect(context.observer.getRepository(Empresa).findOneByOrFail({ id: extraCompany.id }))
        .resolves.toMatchObject({ tenantId: tenantA.id, nomeFantasia: expect.stringContaining('Executor A extra company') });
      await expect(context.observer.getRepository(PontoEntrega).findOneByOrFail({ id: pickupA.id }))
        .resolves.toMatchObject({ id: pickupA.id, tenantId: tenantA.id, nome: 'Executor A pickup snapshot', ambientePreparoId: environmentA.id, empresaId: companyA.id, mesaProximaId: tableA.id });
      await expect(context.observer.getRepository(PontoEntrega).findOneByOrFail({ id: extraPickup.id }))
        .resolves.toMatchObject({ tenantId: tenantA.id, nome: 'Executor A extra pickup preserved', ambientePreparoId: extraEnvironment.id, empresaId: extraCompany.id, mesaProximaId: extraTable.id });
      await expect(context.observer.getRepository(PaginaEvento).findOneByOrFail({ id: pageA.id }))
        .resolves.toMatchObject({ id: pageA.id, tenantId: tenantA.id, titulo: 'Executor A event page snapshot', corPrimaria: '#123456' });
      await expect(context.observer.getRepository(PaginaEvento).findOneByOrFail({ id: extraPage.id }))
        .resolves.toMatchObject({ tenantId: tenantA.id, titulo: 'Executor A extra page preserved' });
      await expect(context.observer.getRepository(Evento).findOneByOrFail({ id: eventA.id }))
        .resolves.toMatchObject({ id: eventA.id, tenantId: tenantA.id, titulo: 'Executor A event snapshot', valor: '35.00' });
      await expect(context.observer.getRepository(Evento).findOneByOrFail({ id: extraEvent.id }))
        .resolves.toMatchObject({ tenantId: tenantA.id, titulo: 'Executor A extra event preserved', valor: '55.00' });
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
      const restartedCoordinator = new TenantRecoveryMaintenanceCoordinator(context.dataSourceA);
      const reconciliation = await new TenantRecoveryRestoreExecutor(context.dataSourceA, restartedCoordinator, points, integrity)
        .reconcileRestartedRestore(tenantA.id, result.operationId);
      expect(reconciliation).toMatchObject({ status: 'COMMITTED', maintenanceState: 'OPEN', preRestorePointId: result.preRestorePointId });
    } finally {
      await capture.handle.dispose();
    }
  });

  it('reports an ambiguous commit, keeps the tenant fenced, then reconciles the committed audit after restart', async () => {
    const tenant = await context.observer.getRepository(Tenant).save({
      nome: 'Ambiguous commit snapshot', slug: `ambiguous-${randomUUID().slice(0, 8)}`,
      status: TenantStatus.ATIVO, plano: TenantPlano.FREE,
    });
    tenantIds.push(tenant.id);
    const integrity = new TenantRecoveryIntegrityVerifier();
    const points = new TenantRecoveryPointService(context.observer, pointStorage, integrity);
    const schemaVersion = await points.getCurrentSchemaVersion();
    const capture = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({
      sourceTenantId: tenant.id,
      packageId: `ambiguous-commit-${randomUUID()}`,
      schemaVersion,
      applicationVersion: 'synthetic',
      migrationVersion: 'canonical-db-install',
    });
    const sourcePoint = await points.createPreRestorePoint({
      tenantId: tenant.id,
      operationId: randomUUID(),
      handle: capture.handle,
      expectedManifestSha256: capture.manifestChecksumSha256,
      expectedSchemaVersion: schemaVersion,
    });
    await context.observer.getRepository(Tenant).update(tenant.id, { nome: 'Ambiguous commit current' });

    const coordinator = new TenantRecoveryMaintenanceCoordinator(context.dataSourceA);
    const executor = new TenantRecoveryRestoreExecutor(context.dataSourceA, coordinator, points, integrity);
    const originalCreateQueryRunner = context.dataSourceA.createQueryRunner;
    const sessionMap = (coordinator as unknown as {
      maintenanceSessions: Map<string, { runner: QueryRunner; fence: { tenantId: string; operationId: string; fencingToken: string } }>;
    }).maintenanceSessions;
    let operationId: string | undefined;
    let session: { runner: QueryRunner; fence: { tenantId: string; operationId: string; fencingToken: string } } | undefined;
    try {
      context.dataSourceA.createQueryRunner = ((...args: Parameters<typeof originalCreateQueryRunner>) => {
        const runner = originalCreateQueryRunner.apply(context.dataSourceA, args);
        let restoreAuditWritten = false;
        const originalQuery = runner.query.bind(runner);
        const originalCommit = runner.commitTransaction.bind(runner);
        (runner as unknown as { query: (...queryArgs: unknown[]) => Promise<unknown> }).query = async (...queryArgs: unknown[]) => {
          const sql = queryArgs[0];
          if (typeof sql === 'string' && /insert\s+into\s+"?audit_logs"?/i.test(sql)) restoreAuditWritten = true;
          return originalQuery(...queryArgs as [string, unknown[]?]);
        };
        (runner as unknown as { commitTransaction: () => Promise<void> }).commitTransaction = async () => {
          await originalCommit();
          if (restoreAuditWritten) throw new Error('Synthetic lost commit acknowledgement');
        };
        return runner;
      }) as typeof originalCreateQueryRunner;

      await expect(executor.execute({
        tenantId: tenant.id,
        recoveryPointId: sourcePoint.id,
        expectedSchemaVersion: schemaVersion,
        confirmation: `RESTORE ${tenant.id} ${sourcePoint.id}`,
        reason: 'Synthetic post-commit acknowledgement loss',
        actor: { id: randomUUID(), email: 'synthetic-superadmin@example.invalid', cargo: 'SUPER_ADMIN' },
      })).rejects.toMatchObject({ code: 'RESTORE_OUTCOME_UNKNOWN' } satisfies Partial<TenantRecoveryRestoreError>);
    } finally {
      context.dataSourceA.createQueryRunner = originalCreateQueryRunner;
    }

    const auditRows = await context.observer.query(
      `SELECT "newData"->>'operationId' AS operation_id, "newData"->>'preRestorePointId' AS pre_restore_point_id
         FROM audit_logs WHERE "tenant_id" = $1::uuid AND "entityName" = 'TenantRecoveryRestore' AND "entityId" = $2::uuid`,
      [tenant.id, sourcePoint.id],
    ) as Array<{ operation_id: string; pre_restore_point_id: string }>;
    expect(auditRows).toHaveLength(1);
    operationId = auditRows[0].operation_id;
    const preRestorePointId = auditRows[0].pre_restore_point_id;
    await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenant.id }))
      .resolves.toMatchObject({ nome: 'Ambiguous commit snapshot' });
    const maintenance = await withTenantRlsContext(context.observer, tenant.id, (runner) => runner.query(
      'SELECT operation_id::text, state FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid', [tenant.id],
    ));
    expect(maintenance).toEqual([{ operation_id: operationId, state: 'MAINTENANCE' }]);
    await expect(points.verifyReadyPoint(tenant.id, preRestorePointId, schemaVersion))
      .resolves.toMatchObject({ id: preRestorePointId, operationId });

    session = sessionMap.get(`${tenant.id}:${operationId}`);
    expect(session).toBeDefined();
    const pid = (await session!.runner.query('SELECT pg_backend_pid() AS pid'))[0].pid;
    await context.observer.query('SELECT pg_terminate_backend($1::int)', [pid]);
    try { await session!.runner.release(); } catch { /* Simulated process loss may invalidate the connection. */ }
    sessionMap.delete(`${tenant.id}:${operationId}`);

    const restarted = new TenantRecoveryRestoreExecutor(
      context.dataSourceB,
      new TenantRecoveryMaintenanceCoordinator(context.dataSourceB),
      points,
      integrity,
    );
    await expect(restarted.reconcileRestartedRestore(tenant.id, operationId))
      .resolves.toMatchObject({ status: 'COMMITTED', maintenanceState: 'MAINTENANCE', preRestorePointId });
    await capture.handle.dispose();
  });

  it('rejects a captured cross-tenant foreign key before admitting restore or changing either tenant', async () => {
    const [tenantA, tenantB] = await Promise.all([
      context.observer.getRepository(Tenant).save({ nome: 'FK source tenant', slug: `fk-source-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }),
      context.observer.getRepository(Tenant).save({ nome: 'FK target tenant', slug: `fk-target-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }),
    ]);
    tenantIds.push(tenantA.id, tenantB.id);
    const foreignEnvironment = await context.observer.getRepository(Ambiente).save({ tenantId: tenantB.id, nome: 'B-only environment' } as any);
    const sourceProduct = await context.observer.getRepository(Produto).save({
      tenantId: tenantA.id, nome: 'A product with B reference', preco: 12, categoria: 'Synthetic', ativo: true,
      ambiente: foreignEnvironment,
    } as any);
    const integrity = new TenantRecoveryIntegrityVerifier();
    const points = new TenantRecoveryPointService(context.observer, pointStorage, integrity);
    const schemaVersion = await points.getCurrentSchemaVersion();
    const capture = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({
      sourceTenantId: tenantA.id,
      packageId: `cross-tenant-fk-${randomUUID()}`,
      schemaVersion,
      applicationVersion: 'synthetic',
      migrationVersion: 'canonical-db-install',
    });
    try {
      const point = await points.createPreRestorePoint({
        tenantId: tenantA.id, operationId: randomUUID(), handle: capture.handle,
        expectedManifestSha256: capture.manifestChecksumSha256, expectedSchemaVersion: schemaVersion,
      });
      const coordinator = new TenantRecoveryMaintenanceCoordinator(context.dataSourceA);
      const executor = new TenantRecoveryRestoreExecutor(context.dataSourceA, coordinator, points, integrity);
      await expect(executor.execute({
        tenantId: tenantA.id,
        recoveryPointId: point.id,
        expectedSchemaVersion: schemaVersion,
        confirmation: `RESTORE ${tenantA.id} ${point.id}`,
        reason: 'Reject cross-tenant foreign key snapshot',
        actor: { id: randomUUID(), email: 'synthetic-superadmin@example.invalid', cargo: 'SUPER_ADMIN' },
      })).rejects.toMatchObject({ code: 'UNSUPPORTED_REFERENCE' } satisfies Partial<TenantRecoveryRestoreError>);
      const productReference = await withTenantRlsContext(context.observer, tenantA.id, (runner) => runner.query(
        'SELECT "ambienteId" AS ambiente_id FROM produtos WHERE id = $1::uuid AND tenant_id = $2::uuid',
        [sourceProduct.id, tenantA.id],
      )) as Array<{ ambiente_id: string }>;
      expect(productReference).toEqual([{ ambiente_id: foreignEnvironment.id }]);
      await expect(context.observer.getRepository(Ambiente).findOneByOrFail({ id: foreignEnvironment.id }))
        .resolves.toMatchObject({ tenantId: tenantB.id, nome: 'B-only environment' });
      const maintenance = await withTenantRlsContext(context.observer, tenantA.id, (runner) => runner.query(
        'SELECT count(*)::int AS count FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid', [tenantA.id],
      ));
      expect(maintenance[0].count).toBe(0);
      const audit = await context.observer.query(
        `SELECT count(*)::int AS count FROM audit_logs WHERE "tenant_id" = $1::uuid AND "entityName" = 'TenantRecoveryRestore' AND "entityId" = $2::uuid`,
        [tenantA.id, point.id],
      );
      expect(audit[0].count).toBe(0);
    } finally {
      await capture.handle.dispose();
    }
  });

  it('reconciles a durable MAINTENANCE row after coordinator restart without releasing or retrying it', async () => {
    const tenantActive = await context.observer.getRepository(Tenant).save({ nome: 'Active restore inspection', slug: `inspect-active-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE });
    const tenantStale = await context.observer.getRepository(Tenant).save({ nome: 'Restarted restore inspection', slug: `inspect-restart-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE });
    tenantIds.push(tenantActive.id, tenantStale.id);
    const activeOperationId = randomUUID();
    const activeCoordinator = new TenantRecoveryMaintenanceCoordinator(context.dataSourceA);
    const activeFence = await activeCoordinator.acquire(tenantActive.id, activeOperationId);
    try {
      const activeResult = await new TenantRecoveryMaintenanceCoordinator(context.dataSourceA)
        .inspectRestartedRestore(tenantActive.id, activeOperationId);
      expect(activeResult).toMatchObject({ status: 'ACTIVE_OR_UNKNOWN', maintenanceState: 'MAINTENANCE' });
    } finally {
      await activeCoordinator.release(activeFence);
    }

    const staleOperationId = randomUUID();
    const integrity = new TenantRecoveryIntegrityVerifier();
    const points = new TenantRecoveryPointService(context.observer, pointStorage, integrity);
    const capture = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({
      sourceTenantId: tenantStale.id,
      packageId: `restart-inspection-${randomUUID()}`,
      schemaVersion: await points.getCurrentSchemaVersion(),
      applicationVersion: 'synthetic',
      migrationVersion: 'canonical-db-install',
    });
    try {
      const point = await points.createPreRestorePoint({
        tenantId: tenantStale.id,
        operationId: staleOperationId,
        handle: capture.handle,
        expectedManifestSha256: capture.manifestChecksumSha256,
        expectedSchemaVersion: await points.getCurrentSchemaVersion(),
      });
      await withTenantRlsContext(context.observer, tenantStale.id, (runner) => runner.query(
        `INSERT INTO tenant_recovery_maintenance (tenant_id, operation_id, fencing_token, state)
         VALUES ($1::uuid, $2::uuid, 7, 'MAINTENANCE')`,
        [tenantStale.id, staleOperationId],
      ), true);
      const restartedCoordinator = new TenantRecoveryMaintenanceCoordinator(context.dataSourceA);
      const result = await new TenantRecoveryRestoreExecutor(context.dataSourceA, restartedCoordinator, points, integrity)
        .reconcileRestartedRestore(tenantStale.id, staleOperationId);
      expect(result).toMatchObject({ status: 'NOT_COMMITTED', maintenanceState: 'MAINTENANCE', preRestorePointId: point.id });
      const maintenance = await withTenantRlsContext(context.observer, tenantStale.id, (runner) => runner.query(
        'SELECT state, operation_id::text, fencing_token::text FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid',
        [tenantStale.id],
      ));
      expect(maintenance).toEqual([{ state: 'MAINTENANCE', operation_id: staleOperationId, fencing_token: '7' }]);
      await expect(context.observer.query(
        `SELECT id FROM audit_logs WHERE tenant_id = $1::uuid AND "entityName" = 'TenantRecoveryRestore' AND "newData"->>'operationId' = $2`,
        [tenantStale.id, staleOperationId],
      )).resolves.toHaveLength(0);
    } finally {
      await capture.handle.dispose();
    }
  });

  it('preserves immutable ledger rows, rejects unsupported PII, and rolls back a failed executor transaction', async () => {
    const [tenantUnsupported, tenantRollback] = await Promise.all([
      context.observer.getRepository(Tenant).save({ nome: 'Unsupported record tenant', slug: `unsupported-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }),
      context.observer.getRepository(Tenant).save({ nome: 'Rollback executor original', slug: `rollback-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE }),
    ]);
    tenantIds.push(tenantUnsupported.id, tenantRollback.id);
    const unsupportedOrder = await context.observer.getRepository(Comanda).save({ tenantId: tenantUnsupported.id } as any);
    await context.observer.getRepository(ComandaAgregado).save({
      tenantId: tenantUnsupported.id, comandaId: unsupportedOrder.id, nome: 'Synthetic guest', ordem: 1,
    } as any);
    const integrity = new TenantRecoveryIntegrityVerifier();
    const points = new TenantRecoveryPointService(context.observer, pointStorage, integrity);
    const schemaVersion = await points.getCurrentSchemaVersion();
    const coordinator = new TenantRecoveryMaintenanceCoordinator(context.dataSourceA);
    const executor = new TenantRecoveryRestoreExecutor(context.dataSourceA, coordinator, points, integrity);
    const captureAndPoint = async (tenantId: string) => {
      const capture = await new TenantRecoveryCaptureService(context.dataSourceA, new LocalTenantRecoveryArtifactStore()).capture({
        sourceTenantId: tenantId,
        packageId: `executor-reject-${randomUUID()}`,
        schemaVersion,
        applicationVersion: 'op34-synthetic-app-1',
        migrationVersion: 'canonical-db-install',
      });
      const point = await points.createPreRestorePoint({ tenantId, operationId: randomUUID(), handle: capture.handle, expectedManifestSha256: capture.manifestChecksumSha256, expectedSchemaVersion: schemaVersion });
      return { capture, point };
    };
    const unsupported = await captureAndPoint(tenantUnsupported.id);
    const unsupportedPointCount = await withTenantRlsContext(context.observer, tenantUnsupported.id, (runner) =>
      runner.query('SELECT count(*)::int AS count FROM tenant_recovery_points WHERE tenant_id = $1::uuid', [tenantUnsupported.id]));
    const unsupportedPreview = await executor.preview(tenantUnsupported.id, unsupported.point.id, schemaVersion);
    expect(unsupportedPreview.entityCoverage).toEqual(expect.arrayContaining([
      expect.objectContaining({ entityName: 'ComandaAgregado', disposition: 'REJECT_SNAPSHOT', snapshotRows: 1 }),
    ]));
    await expect(executor.execute({
      tenantId: tenantUnsupported.id,
      recoveryPointId: unsupported.point.id,
      expectedSchemaVersion: schemaVersion,
      confirmation: `RESTORE ${tenantUnsupported.id} ${unsupported.point.id}`,
      reason: 'Unsupported PII snapshot must fail closed',
      actor: { id: randomUUID(), email: 'synthetic-superadmin@example.invalid', cargo: 'SUPER_ADMIN' },
    })).rejects.toMatchObject({ code: 'UNSUPPORTED_RESTORE_COVERAGE' });
    const unsupportedPointCountAfter = await withTenantRlsContext(context.observer, tenantUnsupported.id, (runner) =>
      runner.query('SELECT count(*)::int AS count FROM tenant_recovery_points WHERE tenant_id = $1::uuid', [tenantUnsupported.id]));
    expect(unsupportedPointCountAfter[0].count).toBe(unsupportedPointCount[0].count);
    await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenantUnsupported.id }))
      .resolves.toMatchObject({ nome: 'Unsupported record tenant' });
    await unsupported.capture.handle.dispose();

    const tenantLedger = await context.observer.getRepository(Tenant).save({
      nome: 'Immutable ledger tenant', slug: `ledger-${randomUUID().slice(0, 8)}`, status: TenantStatus.ATIVO, plano: TenantPlano.FREE,
    });
    tenantIds.push(tenantLedger.id);
    const orderSnapshot = await context.observer.getRepository(Pedido).save({ tenantId: tenantLedger.id, total: 88, status: 'FEITO' } as any);
    const ledgerPoint = await captureAndPoint(tenantLedger.id);
    const ledgerPreview = await executor.preview(tenantLedger.id, ledgerPoint.point.id, schemaVersion);
    expect(ledgerPreview.entityCoverage).toEqual(expect.arrayContaining([
      expect.objectContaining({ entityName: 'Pedido', disposition: 'PRESERVE_CURRENT', snapshotRows: 1 }),
    ]));
    await context.observer.getRepository(Pedido).update(orderSnapshot.id, { total: 101 } as any);
    try {
      const ledgerResult = await executor.execute({
        tenantId: tenantLedger.id,
        recoveryPointId: ledgerPoint.point.id,
        expectedSchemaVersion: schemaVersion,
        confirmation: `RESTORE ${tenantLedger.id} ${ledgerPoint.point.id}`,
        reason: 'Immutable order totals remain current',
        actor: { id: randomUUID(), email: 'synthetic-superadmin@example.invalid', cargo: 'SUPER_ADMIN' },
      });
      expect(ledgerResult.preservedImmutableEntities).toContain('Pedido');
      await expect(context.observer.getRepository(Pedido).findOneByOrFail({ id: orderSnapshot.id }))
        .resolves.toMatchObject({ total: '101.00', status: 'FEITO' });
    } finally {
      await ledgerPoint.capture.handle.dispose();
    }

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
    const missingMaintenanceBefore = await withTenantRlsContext(context.observer, tenantMissingEmployee.id, (runner) =>
      runner.query('SELECT count(*)::int AS count FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid', [tenantMissingEmployee.id]));
    try {
      await expect(executor.execute({
        tenantId: tenantMissingEmployee.id,
        recoveryPointId: missingEmployeePoint.point.id,
        expectedSchemaVersion: schemaVersion,
        confirmation: `RESTORE ${tenantMissingEmployee.id} ${missingEmployeePoint.point.id}`,
        reason: 'Missing employee identity must fail closed',
        actor: { id: randomUUID(), email: 'synthetic-superadmin@example.invalid', cargo: 'SUPER_ADMIN' },
      })).rejects.toMatchObject({ code: 'UNSUPPORTED_REFERENCE' });
      const missingMaintenanceAfter = await withTenantRlsContext(context.observer, tenantMissingEmployee.id, (runner) =>
        runner.query('SELECT count(*)::int AS count FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid', [tenantMissingEmployee.id]));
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
      const maintenanceRunner = context.observer.createQueryRunner();
      let maintenance: Array<{ state: string }>;
      await maintenanceRunner.connect();
      await maintenanceRunner.startTransaction();
      try {
        await maintenanceRunner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantRollback.id]);
        maintenance = await maintenanceRunner.query('SELECT state FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid', [tenantRollback.id]);
      } finally {
        if (maintenanceRunner.isTransactionActive) await maintenanceRunner.rollbackTransaction();
        await maintenanceRunner.release();
      }
      expect(maintenance[0]?.state).toBe('OPEN');
    } finally {
      await context.observer.query(`ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS "${constraintName}"`);
      await rollbackCapture.capture.handle.dispose();
    }
  });

  it('derives restore schema compatibility from complete canonical migration history and rejects partial or unknown history', async () => {
    const points = new TenantRecoveryPointService(context.observer, pointStorage, new TenantRecoveryIntegrityVerifier());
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
    const coordinator = new TenantRecoveryMaintenanceCoordinator(context.dataSourceA);
    const nextCoordinator = new TenantRecoveryMaintenanceCoordinator(context.dataSourceB);
    const operationId = randomUUID();
    const fence = await coordinator.acquire(tenant.id, operationId);
    const runner = context.dataSourceA.createQueryRunner();
    let runnerConnected = false;
    let recoveryUpdate: Promise<unknown> | undefined;
    let recoveryUpdateRunner: ReturnType<typeof context.observer.createQueryRunner> | undefined;
    let nextFencePromise: Promise<{ value: Awaited<ReturnType<TenantRecoveryMaintenanceCoordinator['acquire']>> } | { error: unknown }> | undefined;
    let nextFence: Awaited<ReturnType<TenantRecoveryMaintenanceCoordinator['acquire']>> | undefined;
    try {
      await runner.connect();
      runnerConnected = true;
      await runner.startTransaction('READ COMMITTED');
      await coordinator.assertCurrentWithinTransaction(runner, fence);
      await runner.manager.getRepository(Tenant).update(tenant.id, { nome: 'Fencing race uncommitted write' });

      const sessions = (coordinator as unknown as { maintenanceSessions: Map<string, { runner: { query(sql: string): Promise<Array<{ pid: number | string }>> } }> }).maintenanceSessions;
      const lockSession = sessions.get(`${tenant.id}:${operationId}`);
      if (!lockSession) throw new Error('Synthetic test could not locate the coordinator lock session');
      const pidRow = (await lockSession.runner.query('SELECT pg_backend_pid() AS pid'))[0];
      await context.observer.query('SELECT pg_terminate_backend($1::int)', [pidRow.pid]);

      let recoveryUpdateSettled = false;
      recoveryUpdateRunner = context.observer.createQueryRunner();
      await recoveryUpdateRunner.connect();
      await recoveryUpdateRunner.startTransaction();
      await recoveryUpdateRunner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenant.id]);
      recoveryUpdate = recoveryUpdateRunner.query(
        "UPDATE tenant_recovery_maintenance SET state = 'OPEN', updated_at = CURRENT_TIMESTAMP WHERE tenant_id = $1::uuid",
        [tenant.id],
      ).then(async (result) => {
        if (recoveryUpdateRunner?.isTransactionActive) await recoveryUpdateRunner.commitTransaction();
        recoveryUpdateSettled = true;
        return result;
      });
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
      await recoveryUpdate;
      const nextResult = await nextFencePromise;
      if ('error' in nextResult) throw nextResult.error;
      nextFence = nextResult.value;
      expect(BigInt(nextFence.fencingToken)).toBeGreaterThan(BigInt(fence.fencingToken));
      await expect(context.observer.getRepository(Tenant).findOneByOrFail({ id: tenant.id }))
        .resolves.toMatchObject({ nome: 'Fencing race original' });
      const durable = await withTenantRlsContext(context.observer, tenant.id, (queryRunner) => queryRunner.query(
        'SELECT operation_id::text, fencing_token::text, state FROM tenant_recovery_maintenance WHERE tenant_id = $1::uuid',
        [tenant.id],
      ));
      expect(durable[0]).toMatchObject({ operation_id: nextFence.operationId, fencing_token: nextFence.fencingToken, state: 'MAINTENANCE' });
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      if (runnerConnected && !runner.isReleased) await runner.release();
      if (recoveryUpdate) await recoveryUpdate.catch(() => undefined);
      if (recoveryUpdateRunner?.isTransactionActive) await recoveryUpdateRunner.rollbackTransaction();
      if (recoveryUpdateRunner && !recoveryUpdateRunner.isReleased) await recoveryUpdateRunner.release();
      if (nextFencePromise && !nextFence) {
        const pending = await nextFencePromise;
        if ('value' in pending) nextFence = pending.value;
      }
      if (nextFence) await nextCoordinator.release(nextFence);
    }
  });
});
