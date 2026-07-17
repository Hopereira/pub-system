import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from '../entities/tenant.entity';
import { TenantNotificationRecipientRole } from '../entities/tenant-lifecycle-notification-recipient.entity';
import { OfficialRecipientPolicy, RecipientPolicyReadiness, snapshotRecipient, TenantLifecycleNotificationRecipientResolver } from './tenant-lifecycle-notification-recipient-resolver.service';

export interface RecipientPreviewQuery { tenantId?: string; policy?: string; resolved?: string; blocker?: string; }
const policies: OfficialRecipientPolicy[] = [TenantNotificationRecipientRole.PRIMARY_OWNER, TenantNotificationRecipientRole.BILLING_CONTACT, TenantNotificationRecipientRole.SECURITY_CONTACT, 'ALL_ACTIVE_ADMINS'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class TenantLifecycleNotificationRecipientObservabilityService {
  private readonly logger = new Logger(TenantLifecycleNotificationRecipientObservabilityService.name);
  constructor(
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
    private readonly resolver: TenantLifecycleNotificationRecipientResolver,
  ) {}

  async preview(query: RecipientPreviewQuery = {}) {
    this.validate(query);
    const requestedPolicies = query.policy ? [query.policy as OfficialRecipientPolicy] : policies;
    const tenants = await this.tenants.find({ where: query.tenantId ? { id: query.tenantId } : {}, order: { id: 'ASC' } });
    const all = await this.resolver.resolveMany(tenants.flatMap((tenant) => requestedPolicies.map((recipientPolicy) => ({ tenantId: tenant.id, recipientPolicy }))));
    const resolved = query.resolved === undefined ? undefined : query.resolved === 'true';
    const items = all.filter((item) => (resolved === undefined || item.resolved === resolved) && (!query.blocker || item.blockers.includes(query.blocker))).map((item) => ({
      tenantId: item.tenantId,
      policy: item.policy,
      resolved: item.resolved,
      recipientCount: item.recipients.length,
      source: item.recipients[0]?.source ?? null,
      blockers: item.blockers,
      warnings: item.warnings,
      readiness: item.readiness,
      migrationStatus: item.readiness === 'NOT_CONFIGURED' ? 'LEGACY_ONLY' : item.readiness as RecipientPolicyReadiness,
      legacyResolutionActive: item.readiness === 'NOT_CONFIGURED',
      recipientReferenceHashes: item.recipients.map(snapshotRecipient).map((snapshot) => snapshot.emailHash),
    }));
    const byPolicy = (policy: OfficialRecipientPolicy) => all.filter((item) => item.policy === policy);
    const missing = (policy: OfficialRecipientPolicy) => byPolicy(policy).filter((item) => !item.resolved).length;
    const summary = {
      tenantCount: tenants.length,
      tenantsWithPrimaryOwner: byPolicy(TenantNotificationRecipientRole.PRIMARY_OWNER).filter((item) => item.resolved).length,
      tenantsWithoutPrimaryOwner: missing(TenantNotificationRecipientRole.PRIMARY_OWNER),
      tenantsWithBillingContact: byPolicy(TenantNotificationRecipientRole.BILLING_CONTACT).filter((item) => item.resolved).length,
      tenantsWithoutBillingContact: missing(TenantNotificationRecipientRole.BILLING_CONTACT),
      tenantsWithSecurityContact: byPolicy(TenantNotificationRecipientRole.SECURITY_CONTACT).filter((item) => item.resolved).length,
      tenantsWithoutSecurityContact: missing(TenantNotificationRecipientRole.SECURITY_CONTACT),
      tenantsWithoutActiveAdminsCount: missing('ALL_ACTIVE_ADMINS'),
      tenantsUsingLegacyResolution: new Set(
        all
          .filter((item) => item.readiness === 'NOT_CONFIGURED')
          .map((item) => item.tenantId),
      ).size,
      configuredInvalidCount: all.filter((item) => item.readiness === 'CONFIGURED_INVALID').length,
      inactiveRecipientCount: all.filter((item) => item.blockers.includes('RECIPIENT_INACTIVE')).length,
      missingEmailCount: all.filter((item) => item.blockers.includes('RECIPIENT_EMAIL_MISSING')).length,
      ambiguousRecipientCount: all.filter((item) => item.blockers.includes('MULTIPLE_PRIMARY_OWNERS')).length,
    };
    this.logger.log(JSON.stringify({ event: 'tenant_notification_recipient_observation_completed', tenantCount: summary.tenantCount, resolvedCount: all.filter((item) => item.resolved).length, unresolvedCount: all.filter((item) => !item.resolved).length, missingPrimaryOwnerCount: summary.tenantsWithoutPrimaryOwner, missingBillingContactCount: summary.tenantsWithoutBillingContact, missingSecurityContactCount: summary.tenantsWithoutSecurityContact, missingActiveAdminCount: summary.tenantsWithoutActiveAdminsCount, ambiguousCount: summary.ambiguousRecipientCount, inactiveCount: summary.inactiveRecipientCount, missingEmailCount: summary.missingEmailCount }));
    return { summaryScope: 'PAGE' as const, summary, items };
  }

  private validate(query: RecipientPreviewQuery): void {
    if (query.tenantId && !uuid.test(query.tenantId)) throw new BadRequestException('tenantId invalid');
    if (query.policy && !policies.includes(query.policy as OfficialRecipientPolicy)) throw new BadRequestException('policy invalid');
    if (query.resolved !== undefined && query.resolved !== 'true' && query.resolved !== 'false') throw new BadRequestException('resolved invalid');
    if (query.blocker && query.blocker.length > 80) throw new BadRequestException('blocker invalid');
  }
}
