import { DataSource, QueryRunner } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import {
  assertTenantBackfillOwnershipSafe,
  BASELINE_METADATA_TABLE,
  BASELINE_SHA256,
  BASELINE_VERSION,
  prepareDatabaseBaseline,
} from './bootstrap';

function mockDataSource(
  query: (sql: string, parameters?: unknown[]) => Promise<unknown[]>,
  database = 'synthetic-legacy',
  migrations: Array<{ name: string }> = [],
): DataSource {
  const runner = {
    connect: jest.fn(),
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    rollbackTransaction: jest.fn(),
    release: jest.fn(),
    query: jest.fn(query),
    isTransactionActive: true,
  } as unknown as QueryRunner;

  return {
    options: { host: '127.0.0.1', port: 26435, database },
    migrations,
    createQueryRunner: () => runner,
  } as unknown as DataSource;
}

describe('database bootstrap safety', () => {
  it('applies the canonical SQL, writes its marker, and skips reapplication on repeat boot', async () => {
    const issuedQueries: string[] = [];
    let baselineApplications = 0;
    let markerTableExists = false;
    let marker: { version: string; sha256: string } | undefined;
    const dataSource = mockDataSource(async (sql, parameters) => {
      issuedQueries.push(sql);
      if (sql.includes('current_database')) return [{ name: 'synthetic-legacy' }];
      if (sql.includes('information_schema.tables')) {
        return parameters?.[0] === BASELINE_METADATA_TABLE && markerTableExists
          ? [{ '?column?': 1 }]
          : [];
      }
      if (sql.includes('SELECT object_name')) return [];
      if (sql.includes('SELECT version, sha256')) return marker ? [marker] : [];
      if (sql.includes('CREATE TABLE "tenants"')) baselineApplications += 1;
      if (sql.includes(`CREATE TABLE public."${BASELINE_METADATA_TABLE}"`)) {
        markerTableExists = true;
      }
      if (sql.includes(`INSERT INTO public."${BASELINE_METADATA_TABLE}"`)) {
        marker = {
          version: String(parameters?.[0]),
          sha256: String(parameters?.[1]),
        };
      }
      return [];
    });

    const confirmation = '127.0.0.1:26435/synthetic-legacy';
    await expect(prepareDatabaseBaseline(dataSource, confirmation)).resolves.toBe(
      'fresh-baseline',
    );
    await expect(prepareDatabaseBaseline(dataSource, confirmation)).resolves.toBe(
      'fresh-baseline',
    );

    const baselineSql = fs.readFileSync(
      path.join(__dirname, 'bootstrap', 'v1-entity-snapshot-08e204.sql'),
      'utf8',
    );
    expect(issuedQueries).toContain(baselineSql);
    expect(baselineApplications).toBe(1);
    expect(marker).toEqual({ version: BASELINE_VERSION, sha256: BASELINE_SHA256 });
    expect(
      issuedQueries.filter((sql) =>
        sql.includes(`INSERT INTO public."${BASELINE_METADATA_TABLE}"`),
      ),
    ).toHaveLength(1);
  });

  it('accepts the complete PostgreSQL initializer sentinel on a fresh schema', async () => {
    const issuedQueries: string[] = [];
    const dataSource = mockDataSource(async (sql) => {
      issuedQueries.push(sql);
      if (sql.includes('current_database')) return [{ name: 'synthetic-legacy' }];
      if (sql.includes('SELECT object_name')) {
        return [
          { object_name: 'relation:i:op41_runtime_privilege_state_pkey' },
          { object_name: 'relation:r:op41_runtime_privilege_state' },
          { object_name: 'type:op41_runtime_privilege_state' },
        ];
      }
      return [];
    });

    await expect(
      prepareDatabaseBaseline(dataSource, '127.0.0.1:26435/synthetic-legacy'),
    ).resolves.toBe('fresh-baseline');
    expect(issuedQueries.some((sql) => sql.includes('CREATE TABLE "tenants"'))).toBe(true);
  });

  it('rejects an incomplete PostgreSQL initializer sentinel', async () => {
    const dataSource = mockDataSource(async (sql) => {
      if (sql.includes('current_database')) return [{ name: 'synthetic-legacy' }];
      if (sql.includes('SELECT object_name')) {
        return [
          { object_name: 'relation:i:op41_runtime_privilege_state_pkey' },
          { object_name: 'relation:r:op41_runtime_privilege_state' },
        ];
      }
      return [];
    });

    await expect(
      prepareDatabaseBaseline(dataSource, '127.0.0.1:26435/synthetic-legacy'),
    ).rejects.toThrow(/op41_runtime_privilege_state/);
  });

  it.each([
    ['version', 'unknown-baseline-version', BASELINE_SHA256],
    ['hash', BASELINE_VERSION, '0'.repeat(64)],
  ])('rejects an existing baseline marker with a mismatched %s', async (_case, version, sha256) => {
    const dataSource = mockDataSource(async (sql, parameters) => {
      if (sql.includes('current_database')) return [{ name: 'synthetic-legacy' }];
      if (sql.includes('information_schema.tables')) {
        return parameters?.[0] === BASELINE_METADATA_TABLE ? [{ '?column?': 1 }] : [];
      }
      if (sql.includes('SELECT version, sha256')) return [{ version, sha256 }];
      return [];
    });

    await expect(prepareDatabaseBaseline(dataSource, undefined)).rejects.toThrow(
      /incompatível/,
    );
  });

  it('recognizes an upgrade frontier without applying the clean baseline', async () => {
    const issuedQueries: string[] = [];
    const dataSource = mockDataSource(async (sql, parameters) => {
      issuedQueries.push(sql);
      if (sql.includes('current_database')) return [{ name: 'synthetic-legacy' }];
      if (sql.includes('SELECT id, timestamp, name FROM public."migrations"')) {
        return [{ id: 1, timestamp: '1700000000000', name: 'RecordedMigration1700000000000' }];
      }
      if (sql.includes('information_schema.tables')) {
        return parameters?.[0] === 'migrations' ? [{ '?column?': 1 }] : [];
      }
      return [];
    },
    'synthetic-legacy',
        [{ name: 'RecordedMigration1700000000000' }],
  );

    await expect(prepareDatabaseBaseline(dataSource, undefined)).resolves.toBe(
      'existing-installation',
    );
    expect(issuedQueries.some((sql) => sql.includes('CREATE TABLE "tenants"'))).toBe(false);
  });

  it('blocks an unknown or contradictory TypeORM history', async () => {
    const dataSource = mockDataSource(
      async (sql, parameters) => {
        if (sql.includes('current_database')) return [{ name: 'synthetic-legacy' }];
        if (sql.includes('SELECT id, timestamp, name FROM public."migrations"')) {
          return [{ id: 1, timestamp: '1700000000000', name: 'UnknownHistoricalMigration1700000000000' }];
        }
        if (sql.includes('information_schema.tables')) {
          return parameters?.[0] === 'migrations' ? [{ '?column?': 1 }] : [];
        }
        return [];
      },
      'synthetic-legacy',
      [{ name: 'KnownMigration1700000000000' }],
    );

    await expect(prepareDatabaseBaseline(dataSource, undefined)).rejects.toThrow(
      /prefixo canônico/,
    );
  });

  it('rejects a sparse history even when its migration name is known', async () => {
    const dataSource = mockDataSource(
      async (sql, parameters) => {
        if (sql.includes('current_database')) return [{ name: 'synthetic-legacy' }];
        if (sql.includes('SELECT id, timestamp, name FROM public."migrations"')) {
          return [{ id: 1, timestamp: '1700000000001', name: 'SecondMigration1700000000001' }];
        }
        if (sql.includes('information_schema.tables')) {
          return parameters?.[0] === 'migrations' ? [{ '?column?': 1 }] : [];
        }
        return [];
      },
      'synthetic-legacy',
      [
        { name: 'FirstMigration1700000000000' },
        { name: 'SecondMigration1700000000001' },
      ],
    );

    await expect(prepareDatabaseBaseline(dataSource, undefined)).rejects.toThrow(
      /prefixo canônico/,
    );
  });

  it('requires the exact configured endpoint confirmation for a fresh database', async () => {
    const dataSource = mockDataSource(async (sql) => {
      if (sql.includes('current_database')) return [{ name: 'synthetic-legacy' }];
      if (sql.includes('information_schema.tables')) return [];
      if (sql.includes('SELECT object_name')) return [];
      return [];
    });

    await expect(prepareDatabaseBaseline(dataSource, 'synthetic-legacy')).rejects.toThrow(
      /127\.0\.0\.1:26435\/synthetic-legacy/,
    );
  });

  it('rejects a recorded migration with a contradictory timestamp', async () => {
    const dataSource = mockDataSource(
      async (sql, parameters) => {
        if (sql.includes('current_database')) return [{ name: 'synthetic-legacy' }];
        if (sql.includes('SELECT id, timestamp, name FROM public."migrations"')) {
          return [{ id: 1, timestamp: '1699999999999', name: 'KnownMigration1700000000000' }];
        }
        if (sql.includes('information_schema.tables')) {
          return parameters?.[0] === 'migrations' ? [{ '?column?': 1 }] : [];
        }
        return [];
      },
      'synthetic-legacy',
      [{ name: 'KnownMigration1700000000000' }],
    );

    await expect(prepareDatabaseBaseline(dataSource, undefined)).rejects.toThrow(
      /timestamps íntegros/,
    );
  });

  it('refuses non-table objects in a schema without migration history', async () => {
    const dataSource = mockDataSource(async (sql) => {
      if (sql.includes('current_database')) return [{ name: 'synthetic-legacy' }];
      if (sql.includes('information_schema.tables')) return [];
      if (sql.includes('SELECT object_name')) {
        return [
          { object_name: 'relation:i:op41_runtime_privilege_state_pkey' },
          { object_name: 'relation:r:op41_runtime_privilege_state' },
          { object_name: 'type:op41_runtime_privilege_state' },
          { object_name: 'relation:v:unexpected_view' },
        ];
      }
      return [];
    });

    await expect(
      prepareDatabaseBaseline(dataSource, '127.0.0.1:26435/synthetic-legacy'),
    ).rejects.toThrow(/unexpected_view/);
  });

  it('blocks a tenant backfill when ownerless rows coexist with multiple tenants', async () => {
    const dataSource = mockDataSource(async (sql, parameters) => {
      if (sql.includes('information_schema.tables')) {
        const table = parameters?.[0];
        return table === 'migrations' || table === 'tenants' || table === 'empresas'
          ? [{ '?column?': 1 }]
          : [];
      }
      if (sql.includes('SELECT name FROM public."migrations"')) return [];
      if (sql.includes('SELECT COUNT(*)::bigint AS count FROM public."tenants"')) {
        return [{ count: '2' }];
      }
      if (sql.includes('information_schema.columns')) return [{ '?column?': 1 }];
      if (sql.includes('COUNT(*) FILTER (WHERE tenant_id IS NULL)')) {
        return [{ total: '1', unowned: '1' }];
      }
      return [];
    });

    await expect(assertTenantBackfillOwnershipSafe(dataSource)).rejects.toThrow(
      /sem tenant entre 2 tenant/,
    );
  });

  it('does not infer ownership from a single remaining tenant', async () => {
    const dataSource = mockDataSource(async (sql, parameters) => {
      if (sql.includes('information_schema.tables')) {
        const table = parameters?.[0];
        return table === 'migrations' || table === 'tenants' || table === 'empresas'
          ? [{ '?column?': 1 }]
          : [];
      }
      if (sql.includes('SELECT name FROM public."migrations"')) return [];
      if (sql.includes('SELECT COUNT(*)::bigint AS count FROM public."tenants"')) {
        return [{ count: '1' }];
      }
      if (sql.includes('information_schema.columns')) return [{ '?column?': 1 }];
      if (sql.includes('COUNT(*) FILTER (WHERE tenant_id IS NULL)')) {
        return [{ total: '1', unowned: '1' }];
      }
      return [];
    });

    await expect(assertTenantBackfillOwnershipSafe(dataSource)).rejects.toThrow(
      /não há prova de propriedade/,
    );
  });
});
