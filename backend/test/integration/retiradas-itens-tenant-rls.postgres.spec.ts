import { randomUUID } from 'crypto';
import { DataSource, EntitySchema } from 'typeorm';
import { RetiradaItem } from '../../src/modulos/pedido/entities/retirada-item.entity';
import { RetiradaItemRepository } from '../../src/modulos/pedido/retirada-item.repository';
import { withTenantRlsTransaction } from '../../src/common/tenant/tenant-rls-unit-of-work';
import { EnableRetiradasItensTenantRls1798500000002 } from '../../src/database/migrations/1798500000002-EnableRetiradasItensTenantRls';
import {
  createIsolatedPostgresTestDatabase,
  IsolatedPostgresTestDatabase,
} from '../helpers/isolated-postgres-test-database';

const RetiradaItemRlsSchema = new EntitySchema<RetiradaItem>({
  name: 'RetiradaItem',
  target: RetiradaItem,
  tableName: 'retiradas_itens',
  columns: {
    id: { type: 'uuid', primary: true, generated: 'uuid' },
    tenantId: { name: 'tenant_id', type: 'uuid', nullable: true },
    itemPedidoId: { name: 'item_pedido_id', type: 'uuid' },
    garcomId: { name: 'garcom_id', type: 'uuid' },
    ambienteId: { name: 'ambiente_id', type: 'uuid' },
    retiradoEm: { name: 'retirado_em', type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' },
    tempoReacaoMinutos: { name: 'tempo_reacao_minutos', type: 'integer', nullable: true },
    observacao: { type: 'text', nullable: true },
    createdAt: { name: 'created_at', type: 'timestamp', createDate: true, default: () => 'CURRENT_TIMESTAMP' },
  },
});

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

describe('retiradas_itens tenant RLS (PostgreSQL 17)', () => {
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  let isolated: IsolatedPostgresTestDatabase | undefined;
  let setup: DataSource | undefined;
  let runtime: DataSource | undefined;
  let runtimeRole = '';
  let runtimeRoleCreated = false;

  beforeAll(async () => {
    isolated = await createIsolatedPostgresTestDatabase('op71_retirada');
    setup = isolated.dataSource;

    const [version] = await setup.query(
      `SELECT current_setting('server_version_num')::integer / 10000 AS major`,
    );
    if (Number(version?.major) !== 17) {
      throw new Error('Retirada-item RLS proof requires PostgreSQL 17.');
    }

    await setup.query(`CREATE TABLE public.retiradas_itens (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid,
      item_pedido_id uuid NOT NULL,
      garcom_id uuid NOT NULL,
      ambiente_id uuid NOT NULL,
      retirado_em timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      tempo_reacao_minutos integer,
      observacao text,
      created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
    await setup.query(`CREATE TABLE public.retirada_itens (
      id uuid PRIMARY KEY,
      tenant_id uuid
    )`);
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (setup?.isInitialized && isolated && runtimeRoleCreated) {
      await setup.query(`DROP OWNED BY ${quoteIdentifier(runtimeRole)}`);
      await setup.query(`REVOKE CONNECT ON DATABASE ${quoteIdentifier(isolated.databaseName)} FROM ${quoteIdentifier(runtimeRole)}`);
      await setup.query(`DROP ROLE ${quoteIdentifier(runtimeRole)}`);
    }
    await isolated?.cleanup();
  });

  it('rejects tenantless rows before changing RLS and targets only the plural entity table', async () => {
    if (!setup) throw new Error('Disposable PostgreSQL fixture was not initialized.');
    const migration = new EnableRetiradasItensTenantRls1798500000002();
    await setup.query(
      `INSERT INTO public.retiradas_itens (tenant_id, item_pedido_id, garcom_id, ambiente_id)
       VALUES (NULL, $1, $2, $3)`,
      [randomUUID(), randomUUID(), randomUUID()],
    );

    const rejectedRunner = setup.createQueryRunner();
    try {
      await rejectedRunner.connect();
      await rejectedRunner.startTransaction();
      await expect(migration.up(rejectedRunner)).rejects.toThrow(/contains rows without a tenant/i);
    } finally {
      if (rejectedRunner.isTransactionActive) await rejectedRunner.rollbackTransaction();
      await rejectedRunner.release();
    }

    const [pluralBefore] = await setup.query(`
      SELECT c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = 'retiradas_itens'
    `);
    expect(pluralBefore).toMatchObject({ enabled: false, forced: false });

    await setup.query('DELETE FROM public.retiradas_itens WHERE tenant_id IS NULL');
    await setup.query('ALTER TABLE public.retiradas_itens ENABLE ROW LEVEL SECURITY');
    await setup.query(`CREATE POLICY "tenant_isolation_policy" ON public.retiradas_itens
      FOR ALL USING (tenant_id::text = current_setting('app.current_tenant_id', true) OR tenant_id IS NULL)
      WITH CHECK (tenant_id::text = current_setting('app.current_tenant_id', true) OR tenant_id IS NULL)`);

    const acceptedRunner = setup.createQueryRunner();
    try {
      await acceptedRunner.connect();
      await acceptedRunner.startTransaction();
      await migration.up(acceptedRunner);
      await acceptedRunner.commitTransaction();
    } finally {
      if (acceptedRunner.isTransactionActive) await acceptedRunner.rollbackTransaction();
      await acceptedRunner.release();
    }

    const [pluralAfter] = await setup.query(`
      SELECT c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
             (SELECT json_agg(p.polname ORDER BY p.polname)
                FROM pg_policy p WHERE p.polrelid = c.oid) AS policy_names
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = 'retiradas_itens'
    `);
    expect(pluralAfter).toMatchObject({
      enabled: true,
      forced: true,
      policy_names: ['retiradas_itens_tenant_isolation'],
    });
    const [singularAfter] = await setup.query(`
      SELECT c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = 'retirada_itens'
    `);
    expect(singularAfter).toMatchObject({ enabled: false, forced: false });
  });

  it('isolates A/B writes and reads through the tenant transaction repository with a restricted owner role', async () => {
    if (!setup || !isolated) throw new Error('Disposable PostgreSQL fixture was not initialized.');
    runtimeRole = `pubsystem_app_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const runtimePassword = randomUUID().replace(/-/g, '');
    await setup.query(`CREATE ROLE ${quoteIdentifier(runtimeRole)} LOGIN PASSWORD '${runtimePassword}'
      NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT`);
    runtimeRoleCreated = true;
    await setup.query(`GRANT CONNECT ON DATABASE ${quoteIdentifier(isolated.databaseName)} TO ${quoteIdentifier(runtimeRole)}`);
    await setup.query(`GRANT USAGE ON SCHEMA public TO ${quoteIdentifier(runtimeRole)}`);
    await setup.query(`GRANT SELECT, INSERT ON public.retiradas_itens TO ${quoteIdentifier(runtimeRole)}`);
    await setup.query(`ALTER TABLE public.retiradas_itens OWNER TO ${quoteIdentifier(runtimeRole)}`);

    runtime = new DataSource({
      ...(setup.options as any),
      database: isolated.databaseName,
      username: runtimeRole,
      password: runtimePassword,
      entities: [RetiradaItemRlsSchema],
      installExtensions: false,
      extra: { max: 1 },
    });
    await runtime.initialize();

    const [runtimeIdentity] = await runtime.query(`
      SELECT r.rolsuper AS is_superuser, r.rolbypassrls AS bypass_rls,
             c.relowner = r.oid AS owns_table
        FROM pg_roles r
        JOIN pg_class c ON c.relname = 'retiradas_itens'
        JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
       WHERE r.rolname = current_user
    `);
    expect(runtimeIdentity).toMatchObject({
      is_superuser: false,
      bypass_rls: false,
      owns_table: true,
    });

    const repositoryA = new RetiradaItemRepository(
      runtime.getRepository(RetiradaItem),
      undefined as any,
      { tenant: { id: tenantA } },
    );
    const repositoryB = new RetiradaItemRepository(
      runtime.getRepository(RetiradaItem),
      undefined as any,
      { tenant: { id: tenantB } },
    );
    const rowA = await repositoryA.save({
      tenantId: tenantB,
      itemPedidoId: randomUUID(),
      garcomId: randomUUID(),
      ambienteId: randomUUID(),
    });
    const rowB = await repositoryB.save({
      itemPedidoId: randomUUID(),
      garcomId: randomUUID(),
      ambienteId: randomUUID(),
    });
    expect(rowA.tenantId).toBe(tenantA);
    expect(rowB.tenantId).toBe(tenantB);

    const rowsA = await withTenantRlsTransaction(runtime, tenantA, (manager) =>
      manager.getRepository(RetiradaItem).find(),
    );
    const rowsB = await withTenantRlsTransaction(runtime, tenantB, (manager) =>
      manager.getRepository(RetiradaItem).find(),
    );
    expect(rowsA.map((row) => row.id)).toEqual([rowA.id]);
    expect(rowsB.map((row) => row.id)).toEqual([rowB.id]);

    await expect(withTenantRlsTransaction(runtime, tenantA, (manager) =>
      manager.getRepository(RetiradaItem).insert({
        tenantId: tenantB,
        itemPedidoId: randomUUID(),
        garcomId: randomUUID(),
        ambienteId: randomUUID(),
      }),
    )).rejects.toThrow();

    expect(await runtime.getRepository(RetiradaItem).count()).toBe(0);
    await expect(runtime.getRepository(RetiradaItem).insert({
      tenantId: tenantA,
      itemPedidoId: randomUUID(),
      garcomId: randomUUID(),
      ambienteId: randomUUID(),
    })).rejects.toThrow();
  });
});
