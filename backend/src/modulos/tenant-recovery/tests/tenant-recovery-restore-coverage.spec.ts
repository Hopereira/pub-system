import { TENANT_RECOVERY_ENTITY_REGISTRY } from '../tenant-recovery-entity.registry';
import { getTenantRecoveryRestoreCoverage, TENANT_RECOVERY_RESTORABLE_ENTITY_NAMES } from '../tenant-recovery-restore-coverage';

describe('tenant recovery restore coverage matrix', () => {
  const coverage = getTenantRecoveryRestoreCoverage();
  const byName = new Map(coverage.map((entry) => [entry.entityName, entry]));

  it('covers every registry entity exactly once and uses the executor allow-list', () => {
    expect(coverage.map((entry) => entry.entityName)).toEqual(TENANT_RECOVERY_ENTITY_REGISTRY.map((entry) => entry.entityName));
    expect(byName.size).toBe(TENANT_RECOVERY_ENTITY_REGISTRY.length);
    expect(coverage.filter((entry) => entry.status === 'RESTORABLE').map((entry) => entry.entityName).sort())
      .toEqual([...TENANT_RECOVERY_RESTORABLE_ENTITY_NAMES].sort());
  });

  it('keeps the executable subset dependency-closed and every other disposition explicit', () => {
    for (const entry of TENANT_RECOVERY_ENTITY_REGISTRY) {
      const decision = byName.get(entry.entityName);
      expect(decision).toMatchObject({ tableName: entry.tableName, dependencies: entry.dependencies });
      if (decision?.status === 'RESTORABLE') {
        expect(entry.includePolicy).toBe('INCLUDE');
        for (const dependency of entry.dependencies) {
          expect(['RESTORABLE', 'PRESERVED_IMMUTABLE']).toContain(byName.get(dependency)?.status);
        }
      } else {
        expect(decision?.reason).toEqual(expect.any(String));
        expect(decision?.disposition).toMatch(/^(PRESERVE_CURRENT|REJECT_SNAPSHOT)$/);
      }
    }
  });

  it('records concrete credential, finance, accounting, and dependency gaps', () => {
    expect(byName.get('Funcionario')).toMatchObject({ status: 'RESTORABLE', reason: expect.stringContaining('never creates or deletes accounts') });
    expect(byName.get('TurnoFuncionario')).toMatchObject({ status: 'RESTORABLE', reason: expect.stringContaining('Non-destructive upsert') });
    expect(byName.get('Comanda')).toMatchObject({ status: 'REJECTED_UNSUPPORTED', disposition: 'REJECT_SNAPSHOT', reason: expect.stringContaining('payment state') });
    expect(byName.get('Pedido')).toMatchObject({ status: 'PRESERVED_IMMUTABLE', disposition: 'PRESERVE_CURRENT' });
    expect(byName.get('ItemPedido')).toMatchObject({ status: 'PRESERVED_IMMUTABLE', disposition: 'PRESERVE_CURRENT' });
    expect(byName.get('AberturaCaixa')).toMatchObject({ status: 'PRESERVED_IMMUTABLE', disposition: 'PRESERVE_CURRENT' });
    expect(byName.get('PaymentTransaction')).toMatchObject({ status: 'PRESERVED_IMMUTABLE' });
    expect(byName.get('Subscription')).toMatchObject({ status: 'PRESERVED_IMMUTABLE' });
    expect(byName.get('SupportTicket')).toMatchObject({ status: 'REJECTED_UNSUPPORTED', disposition: 'REJECT_SNAPSHOT', reason: expect.stringContaining('reference snapshot') });
    expect(byName.get('RefreshToken')).toMatchObject({ status: 'EXCLUDED_BY_POLICY', disposition: 'REJECT_SNAPSHOT' });
  });
});
