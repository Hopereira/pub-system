import { BadRequestException } from '@nestjs/common';
import { TenantNotificationRecipientRole } from '../entities/tenant-lifecycle-notification-recipient.entity';
import { TenantLifecycleNotificationRecipientObservabilityService } from './tenant-lifecycle-notification-recipient-observability.service';

const TENANT_ID = '550e8400-e29b-41d4-a716-446655440001';
describe('TenantLifecycleNotificationRecipientObservabilityService', () => {
  const tenants = { find: jest.fn() };
  const resolver = { resolveMany: jest.fn() };
  const service = new TenantLifecycleNotificationRecipientObservabilityService(tenants as any, resolver as any);
  beforeEach(() => jest.clearAllMocks());

  it('classifica tenant sem configuração como NOT_CONFIGURED sem PII', async () => {
    tenants.find.mockResolvedValue([{ id: TENANT_ID }]);
    resolver.resolveMany.mockResolvedValue([
      { tenantId: TENANT_ID, policy: TenantNotificationRecipientRole.PRIMARY_OWNER, resolved: false, recipients: [], blockers: ['PRIMARY_OWNER_NOT_DEFINED'], warnings: [], readiness: 'NOT_CONFIGURED' },
      { tenantId: TENANT_ID, policy: TenantNotificationRecipientRole.BILLING_CONTACT, resolved: false, recipients: [], blockers: ['BILLING_CONTACT_NOT_DEFINED'], warnings: [], readiness: 'NOT_CONFIGURED' },
      { tenantId: TENANT_ID, policy: TenantNotificationRecipientRole.SECURITY_CONTACT, resolved: false, recipients: [], blockers: ['SECURITY_CONTACT_NOT_DEFINED'], warnings: [], readiness: 'NOT_CONFIGURED' },
      { tenantId: TENANT_ID, policy: 'ALL_ACTIVE_ADMINS', resolved: false, recipients: [], blockers: ['NO_ACTIVE_ADMIN_RECIPIENTS'], warnings: [], readiness: 'NOT_CONFIGURED' },
    ]);
    const result = await service.preview();
    expect(result.summary).toMatchObject({ tenantCount: 1, tenantsWithoutPrimaryOwner: 1, tenantsUsingLegacyResolution: 1 });
    expect(result.items[0]).toMatchObject({ readiness: 'NOT_CONFIGURED', migrationStatus: 'LEGACY_ONLY', legacyResolutionActive: true });
    expect(JSON.stringify(result)).not.toMatch(/emailNormalized|"nome"|"telefone"/i);
    expect(resolver.resolveMany).toHaveBeenCalledTimes(1);
  });

  it('valida filtros sem alterar tenants', async () => {
    await expect(service.preview({ policy: 'INVALID' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.preview({ resolved: 'yes' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.preview({ blocker: 'x'.repeat(81) })).rejects.toBeInstanceOf(BadRequestException);
    expect(tenants.find).not.toHaveBeenCalled();
  });
});
