import { randomUUID } from 'crypto';
import { QueryRunner } from 'typeorm';
import {
  assertTenantBackfillOwnershipSafe,
} from '../../src/database/bootstrap';
import {
  MultiTenantFKsAndConstraints1709766000000,
} from '../../src/database/migrations/1709766000000-MultiTenantFKsAndConstraints';
import { createIsolatedPostgresTestDatabase } from '../helpers/isolated-postgres-test-database';

const EXISTING_TABLES = [
  'ambientes', 'mesas', 'produtos', 'comandas', 'comanda_agregados', 'pedidos',
  'itens_pedido', 'retiradas_itens', 'empresas', 'funcionarios', 'clientes',
  'eventos', 'paginas_evento', 'pontos_entrega', 'aberturas_caixa',
  'fechamentos_caixa', 'sangrias', 'movimentacoes_caixa', 'avaliacoes',
  'turnos_funcionario', 'medalhas', 'medalhas_garcons', 'layouts_estabelecimento',
  'audit_logs', 'refresh_tokens',
] as const;

const REQUIRED_INDEX_COLUMNS: Record<string, string> = {
  mesas: ', numero integer, ambiente_id uuid',
  clientes: ', cpf varchar(32)',
  comandas: ', status varchar(32)',
  pedidos: ', status varchar(32)',
  itens_pedido: ', status varchar(32)',
  funcionarios: ', email varchar(255)',
  aberturas_caixa: ', status varchar(32)',
  turnos_funcionario: ', funcionario_id uuid, ativo boolean',
};

describe('MultiTenantFKsAndConstraints on a populated legacy volume (PostgreSQL)', () => {
  it('preserves owned rows, rejects unowned rows, and rolls back a failed conversion', async () => {
    const isolated = await createIsolatedPostgresTestDatabase('op49_tenant_volume');
    const dataSource = isolated.dataSource;
    const tenantA = randomUUID();
    const tenantB = randomUUID();
    const clientA1 = randomUUID();
    const clientA2 = randomUUID();
    const clientB = randomUUID();
    const clientUnowned = randomUUID();

    try {
      await dataSource.query(`
        CREATE TABLE public.tenants (
          id uuid PRIMARY KEY,
          nome varchar(120) NOT NULL,
          slug varchar(120) NOT NULL UNIQUE,
          status varchar(32) NOT NULL,
          plano varchar(32) NOT NULL,
          config jsonb NOT NULL DEFAULT '{}'::jsonb
        )
      `);
      for (const table of EXISTING_TABLES) {
        await dataSource.query(`
          CREATE TABLE public."${table}" (
            id uuid PRIMARY KEY,
            tenant_id uuid${REQUIRED_INDEX_COLUMNS[table] ?? ''}
          )
        `);
      }
      await dataSource.query(
        `INSERT INTO public.tenants (id, nome, slug, status, plano) VALUES
           ($1, 'Synthetic A', 'op49-volume-a', 'ATIVO', 'BASIC'),
           ($2, 'Synthetic B', 'op49-volume-b', 'ATIVO', 'BASIC')`,
        [tenantA, tenantB],
      );
      await dataSource.query(
        `INSERT INTO public.clientes (id, tenant_id, cpf) VALUES
           ($1, $2, 'duplicate-within-a'),
           ($3, $2, 'duplicate-within-a'),
           ($4, $5, 'owned-by-b'),
           ($6, NULL, 'unowned')`,
        [clientA1, tenantA, clientA2, clientB, tenantB, clientUnowned],
      );

      await expect(assertTenantBackfillOwnershipSafe(dataSource))
        .rejects.toThrow(/registro\(s\) sem tenant entre 2 tenant\(s\)/);
      const [unownedBeforeMigration] = await dataSource.query(
        'SELECT tenant_id FROM public.clientes WHERE id = $1',
        [clientUnowned],
      );
      expect(unownedBeforeMigration.tenant_id).toBeNull();
      await dataSource.query('DELETE FROM public.clientes WHERE id = $1', [clientUnowned]);
      await expect(assertTenantBackfillOwnershipSafe(dataSource)).resolves.toBeUndefined();

      const migration = new MultiTenantFKsAndConstraints1709766000000();
      const runner: QueryRunner = dataSource.createQueryRunner();
      await runner.connect();
      try {
        await runner.startTransaction();
        await expect(migration.up(runner)).rejects.toThrow(/could not create unique index "idx_cliente_cpf_tenant"/i);
        await runner.rollbackTransaction();
      } finally {
        if (runner.isTransactionActive) await runner.rollbackTransaction();
        await runner.release();
      }

      const [rolledBackColumn] = await dataSource.query(`
        SELECT is_nullable FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'clientes' AND column_name = 'tenant_id'
      `);
      const [rolledBackIndex] = await dataSource.query(`
        SELECT to_regclass('public.idx_cliente_cpf_tenant') AS index_name
      `);
      const [rolledBackRows] = await dataSource.query(
        'SELECT COUNT(*)::int AS count FROM public.clientes',
      );
      expect(rolledBackColumn.is_nullable).toBe('YES');
      expect(rolledBackIndex.index_name).toBeNull();
      expect(rolledBackRows.count).toBe(3);

      await dataSource.query('DELETE FROM public.clientes WHERE id = $1', [clientA2]);
      const successfulRunner = dataSource.createQueryRunner();
      await successfulRunner.connect();
      try {
        await successfulRunner.startTransaction();
        await migration.up(successfulRunner);
        await successfulRunner.commitTransaction();
      } finally {
        if (successfulRunner.isTransactionActive) await successfulRunner.rollbackTransaction();
        await successfulRunner.release();
      }

      const [convertedRows] = await dataSource.query(`
        SELECT COUNT(*)::int AS count,
               COUNT(*) FILTER (WHERE tenant_id = $1)::int AS tenant_a,
               COUNT(*) FILTER (WHERE tenant_id = $2)::int AS tenant_b
          FROM public.clientes
      `, [tenantA, tenantB]);
      const [convertedColumn] = await dataSource.query(`
        SELECT is_nullable FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'clientes' AND column_name = 'tenant_id'
      `);
      const [convertedIndex] = await dataSource.query(`
        SELECT to_regclass('public.idx_cliente_cpf_tenant') AS index_name
      `);
      expect(convertedRows).toEqual({ count: 2, tenant_a: 1, tenant_b: 1 });
      expect(convertedColumn.is_nullable).toBe('NO');
      expect(convertedIndex.index_name).toBe('idx_cliente_cpf_tenant');
    } finally {
      await isolated.cleanup();
    }
  });
});
