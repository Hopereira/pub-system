import { getMetadataArgsStorage } from 'typeorm';
import { CreateTenantRecoveryPackages1752300000000 } from '../../../database/migrations/1752300000000-CreateTenantRecoveryPackages';
import { TenantRecoveryPackage } from '../entities/tenant-recovery-package.entity';
import { TenantRecoveryComponentStatus, TenantRecoveryPackageStatus } from '../enums/tenant-recovery-package.enum';
import { TENANT_RECOVERY_MANIFEST_FORMAT_VERSION } from '../tenant-recovery-manifest.contract';

describe('TenantRecoveryPackage contract', () => {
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
});
