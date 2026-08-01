import * as fs from 'fs';
import * as path from 'path';
import { getMetadataArgsStorage } from 'typeorm';
import { TenantRecoveryPackage } from '../entities/tenant-recovery-package.entity';
import { TENANT_RECOVERY_ENTITY_REGISTRY, TENANT_RECOVERY_INCLUDED_REFERENCES } from '../tenant-recovery-entity.registry';

const sourceRoot = path.resolve(__dirname, '../../..');
const entityFiles = (directory: string): string[] => fs.readdirSync(directory, { withFileTypes: true })
  .flatMap((item) => item.isDirectory() ? entityFiles(path.join(directory, item.name)) : item.name.endsWith('.entity.ts') ? [path.join(directory, item.name)] : [])
  .sort();

for (const file of entityFiles(sourceRoot)) require(file);

type EntityConstructor = abstract new (...args: never[]) => unknown;

const propertyNames = (target: EntityConstructor): Set<string> => {
  const result = new Set<string>();
  let current: any = target;
  const storage = getMetadataArgsStorage();
  while (current && current !== Function.prototype) {
    storage.columns.filter((column) => column.target === current).forEach((column) => result.add(column.propertyName));
    storage.relations.filter((relation) => relation.target === current).forEach((relation) => result.add(relation.propertyName));
    current = Object.getPrototypeOf(current);
  }
  return result;
};

describe('TenantRecoveryEntityRegistry', () => {
  const storage = getMetadataArgsStorage();
  const concreteTables = storage.tables.filter((table) => table.type === 'regular');

  it('classifies every concrete TypeORM entity exactly once', () => {
    const registered = TENANT_RECOVERY_ENTITY_REGISTRY.map((item) => item.entityClass);
    expect(new Set(registered).size).toBe(registered.length);
    expect(new Set(registered)).toEqual(new Set(concreteTables.map((table) => table.target)));
  });

  it('keeps table names, dependencies, scopes and excluded fields valid', () => {
    const byName = new Map(TENANT_RECOVERY_ENTITY_REGISTRY.map((item) => [item.entityName, item]));
    for (const item of TENANT_RECOVERY_ENTITY_REGISTRY) {
      const table = concreteTables.find((candidate) => candidate.target === item.entityClass);
      expect(table?.name).toBe(item.tableName);
      expect(item.justification).not.toEqual('');
      expect(['INCLUDE', 'REFERENCE_SNAPSHOT', 'EXCLUDE']).toContain(item.includePolicy);
      item.dependencies.forEach((dependency) => expect(byName.has(dependency)).toBe(true));
      item.excludedFields.forEach((field) => expect(propertyNames(item.entityClass).has(field)).toBe(true));
      if (item.classification === 'TENANT_DIRECT') expect(propertyNames(item.entityClass).has(item.tenantColumn!)).toBe(true);
      if (item.classification === 'TENANT_INDIRECT') expect(propertyNames(item.entityClass).has(item.relationPath!.split('.')[0])).toBe(true);
    }
  });

  it('declares the financial internal reference and excludes non-restorable sessions', () => {
    expect(TENANT_RECOVERY_INCLUDED_REFERENCES).toContainEqual(expect.objectContaining({ originEntity: 'Subscription', field: 'tenantId', targetEntity: 'Tenant', policy: 'PRESERVAR_REFERÊNCIA' }));
    expect(TENANT_RECOVERY_INCLUDED_REFERENCES).toContainEqual(expect.objectContaining({ originEntity: 'PaymentTransaction', targetEntity: 'Subscription', policy: 'PRESERVAR_REFERÊNCIA' }));
    expect(TENANT_RECOVERY_ENTITY_REGISTRY.find((item) => item.entityName === 'RefreshToken')?.includePolicy).toBe('EXCLUDE');
    expect(TENANT_RECOVERY_ENTITY_REGISTRY.find((item) => item.entityName === 'PasswordReset')?.includePolicy).toBe('EXCLUDE');
  });

  it('keeps recovery evidence independent from tenant deletion', () => {
    const relation = storage.relations.find((candidate) => candidate.target === TenantRecoveryPackage && candidate.propertyName === 'tenantRelation');
    expect(relation?.options.onDelete).toBe('SET NULL');
    expect(propertyNames(TenantRecoveryPackage).has('sourceTenantId')).toBe(true);
    expect(propertyNames(TenantRecoveryPackage).has('createdById')).toBe(true);
  });

  it('does not encode plan names or alter the existing export contract', () => {
    expect(JSON.stringify(TENANT_RECOVERY_ENTITY_REGISTRY)).not.toMatch(/PRO|ENTERPRISE/);
    const controller = fs.readFileSync(path.resolve(sourceRoot, 'modulos/tenant-settings/tenant-settings.controller.ts'), 'utf8');
    expect(controller).toContain("@Get('export')");
    expect(controller).toContain('Feature.BACKUP_EXPORT');
  });
});
