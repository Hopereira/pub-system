import { AddTenantRecoveryWriteFence1799000000000 } from '../migrations/1799000000000-AddTenantRecoveryWriteFence';
import { TENANT_RECOVERY_ENTITY_REGISTRY } from '../../modulos/tenant-recovery/tenant-recovery-entity.registry';

describe('tenant recovery PostgreSQL write fence migration', () => {
  it('fails closed before trigger DDL when any required registry table or tenant key is absent', async () => {
    const query = jest.fn(async (sql: string) => (
      sql.includes('SELECT current_schema()') ? [{ schema_name: 'public' }] : []
    ));

    await expect(new AddTenantRecoveryWriteFence1799000000000().up({ query } as never))
      .rejects.toThrow('Tenant recovery write fence cannot cover registry entries: tenants.id');
    expect(query.mock.calls.some(([statement]) => String(statement).includes('CREATE TRIGGER'))).toBe(false);
    expect(query.mock.calls.some(([statement]) => String(statement).includes('CREATE OR REPLACE FUNCTION'))).toBe(false);
  });

  it('resolves physical tenant columns and installs INSERT UPDATE DELETE triggers with the shared lock key', async () => {
    const query = jest.fn(async (sql: string, parameters?: unknown[]) => {
      if (sql.includes('SELECT current_schema()')) return [{ schema_name: 'public' }];
      const candidates = parameters?.[2] as string[] | undefined;
      return candidates?.length ? [{ column_name: candidates[0] }] : [];
    });

    await new AddTenantRecoveryWriteFence1799000000000().up({ query } as never);

    const statements = query.mock.calls.map(([statement]) => String(statement));
    const triggers = statements.filter((statement) => statement.includes('CREATE TRIGGER'));
    expect(triggers).toHaveLength(54);
    expect(triggers.every((statement) => statement.includes('BEFORE INSERT OR UPDATE OR DELETE'))).toBe(true);
    const rowTriggers = triggers.filter((statement) => statement.includes('FOR EACH ROW'));
    const statementTriggers = triggers.filter((statement) => statement.includes('FOR EACH STATEMENT'));
    expect(rowTriggers).toHaveLength(27);
    expect(statementTriggers).toHaveLength(27);
    const triggerTables = rowTriggers.map((statement) => statement.match(/trg_tenant_recovery_write_fence_([A-Za-z0-9_]+)/)?.[1]).sort();
    const expectedRegistryTables = TENANT_RECOVERY_ENTITY_REGISTRY
      .filter((entry) => entry.includePolicy === 'INCLUDE'
        && (entry.scopeStrategy === 'ROOT_ID' || entry.scopeStrategy === 'TENANT_COLUMN'))
      .map((entry) => entry.tableName)
      .concat('support_tickets')
      .sort();
    expect(triggerTables).toEqual(expectedRegistryTables);
    const functionSql = statements.find((statement) => statement.includes('CREATE OR REPLACE FUNCTION')
      && statement.includes('tenant_recovery_write_fence_before_write'));
    expect(functionSql).toContain('pg_advisory_xact_lock_shared');
    expect(functionSql).toContain("pubsystem:tenant-recovery-package-lifecycle:v2:' || locked_tenant_id::text");
    expect(functionSql).toContain('ORDER BY tenant_id');
    expect(functionSql).toContain('SECURITY DEFINER');
    expect(functionSql).toContain('session_user = TG_ARGV[1]');
    expect(functionSql).not.toContain("set_config('app.current_tenant_id'");
    expect(functionSql).not.toContain('RELATION_PATH');
    const statementFunctionSql = statements.find((statement) => statement.includes('CREATE OR REPLACE FUNCTION')
      && statement.includes('tenant_recovery_write_fence_before_statement'));
    expect(statementFunctionSql).toContain('pg_advisory_xact_lock_shared');
    expect(statementFunctionSql).toContain('current_setting(\'app.current_tenant_id\', true)');
    expect(statementFunctionSql).toContain('session_user = TG_ARGV[0]');
    expect(statementFunctionSql).toContain('SECURITY DEFINER');
    const helperSql = statements.find((statement) => statement.includes('CREATE OR REPLACE FUNCTION')
      && statement.includes('tenant_recovery_write_fence_is_maintenance'));
    expect(helperSql).toContain('SECURITY DEFINER');
    expect(helperSql).toContain('SET search_path = pg_catalog');
  });
});
