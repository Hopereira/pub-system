import { getMetadataArgsStorage } from 'typeorm';
import type { ValueTransformer } from 'typeorm';
import { CreateTenantRecoveryPackages1752300000000 } from '../../../database/migrations/1752300000000-CreateTenantRecoveryPackages';
import {
  TenantRecoveryPackage,
  tenantRecoveryNonNegativeBigIntTransformer,
} from '../entities/tenant-recovery-package.entity';
import { TenantRecoveryComponentStatus, TenantRecoveryPackageStatus } from '../enums/tenant-recovery-package.enum';
import { TENANT_RECOVERY_MANIFEST_FORMAT_VERSION } from '../tenant-recovery-manifest.contract';

describe('TenantRecoveryPackage contract', () => {
  const indexFor = (name: string) => getMetadataArgsStorage().indices.find((item) => (
    item.target === TenantRecoveryPackage && item.name === name
  ));

  const columnFor = (propertyName: string) => getMetadataArgsStorage().columns.find((item) => (
    item.target === TenantRecoveryPackage && item.propertyName === propertyName
  ));

  const expectSanitizedCounterError = (operation: () => unknown, rejectedValue: unknown) => {
    try {
      operation();
      throw new Error('Expected counter transformer to reject the value');
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe('Invalid tenant recovery package counter');
      if (String(rejectedValue).length > 0) {
        expect((error as Error).message).not.toContain(String(rejectedValue));
      }
    }
  };

  it('only declares future lifecycle states and no active capability', () => {
    expect(TenantRecoveryPackageStatus.PENDING).toBe('PENDING');
    expect(TenantRecoveryComponentStatus.NOT_APPLICABLE).toBe('NOT_APPLICABLE');
    expect(TENANT_RECOVERY_MANIFEST_FORMAT_VERSION).toBe('1');
  });

  it('has an additive migration with a reversible down method', () => {
    const migration = new CreateTenantRecoveryPackages1752300000000();
    expect(migration.name).toContain('CreateTenantRecoveryPackages');
    expect(typeof migration.up).toBe('function');
    expect(typeof migration.down).toBe('function');
  });

  it('does not define a cascade relation to Tenant or a creator relation', () => {
    const relations = getMetadataArgsStorage().relations.filter((item) => item.target === TenantRecoveryPackage);
    expect(relations).toHaveLength(1);
    expect(relations[0].options.onDelete).toBe('SET NULL');
  });

  it('declares the active package partial unique index used by schema sync', () => {
    const index = indexFor('ux_trp_one_active_per_tenant');
    expect(index).toBeDefined();
    expect(index?.unique).toBe(true);
    expect(index?.columns).toEqual(['sourceTenantId']);
    expect(index?.where).toEqual(expect.stringContaining('PENDING'));
    expect(index?.where).toEqual(expect.stringContaining('RUNNING'));
    expect(index?.where).toEqual(expect.stringContaining('VERIFYING'));
  });

  it('declares the idempotency partial index used by schema sync', () => {
    const index = indexFor('idx_trp_source_tenant_idempotency');
    expect(index).toBeDefined();
    expect(index?.unique).not.toBe(true);
    expect(index?.columns).toEqual(['sourceTenantId', 'idempotencyKeyHash']);
    expect(index?.where).toBe('idempotency_key_hash IS NOT NULL');
  });

  it('uses the non-negative bigint transformer on package counters', () => {
    for (const propertyName of ['databaseRowCount', 'storageObjectCount', 'sizeBytes']) {
      expect(columnFor(propertyName)?.options.transformer).toBe(tenantRecoveryNonNegativeBigIntTransformer);
    }
  });

  it('normalizes bigint reads into safe numbers without accepting unsafe input', () => {
    const transformer = tenantRecoveryNonNegativeBigIntTransformer as ValueTransformer;
    expect(transformer.from('0')).toBe(0);
    expect(transformer.from('12')).toBe(12);
    expect(transformer.from('4096')).toBe(4096);
    expect(transformer.from(12)).toBe(12);

    for (const value of [
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      '',
      '1.5',
      '-1',
      '1e3',
      '9007199254740992',
      null,
    ]) {
      expectSanitizedCounterError(() => transformer.from(value as never), value);
    }

    expect(transformer.from(undefined)).toBeUndefined();
  });

  it('writes only safe non-negative integer counters and lets ORM defaults apply', () => {
    const transformer = tenantRecoveryNonNegativeBigIntTransformer as ValueTransformer;
    expect(transformer.to(undefined)).toBeUndefined();
    expect(transformer.to(0)).toBe(0);
    expect(transformer.to(12)).toBe(12);
    expect(transformer.to(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);

    for (const value of [
      null,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      '12',
      '1e3',
      Number.MAX_SAFE_INTEGER + 1,
      {},
      [],
      true,
    ]) {
      expectSanitizedCounterError(() => transformer.to(value as never), value);
    }
  });
});
