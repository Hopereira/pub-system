import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from '../entities/tenant.entity';
import { TenantTimelineEvent } from '../../../modulos/tenant-timeline/entities/tenant-timeline-event.entity';
import { TenantLifecycleNotificationDecision, TenantLifecycleNotificationDomain, evaluateTenantLifecycleNotification } from './tenant-lifecycle-notification-policy.util';

export interface LifecycleNotificationPreviewQuery { domain?: TenantLifecycleNotificationDomain; type?: string; eligible?: string | boolean; communicationExists?: string | boolean; deliveryMode?: string; recipientPolicy?: string; blocked?: string | boolean; }
const domains = ['TRIAL','SUBSCRIPTION','PAYMENT','TENANT_STATUS','DELETION','SECURITY_ACCESS'];
const booleans = (value: unknown) => value === undefined ? undefined : value === true || value === 'true' ? true : value === false || value === 'false' ? false : (() => { throw new BadRequestException('Boolean filter invalid'); })();
@Injectable()
export class TenantLifecycleNotificationObservabilityService {
  constructor(@InjectRepository(Tenant) private readonly tenants: Repository<Tenant>, @InjectRepository(TenantTimelineEvent) private readonly timeline: Repository<TenantTimelineEvent>) {}
  async preview(query: LifecycleNotificationPreviewQuery = {}) {
    if (query.domain && !domains.includes(query.domain)) throw new BadRequestException('domain invalid');
    const [eligible, communicationExists, blocked] = [booleans(query.eligible), booleans(query.communicationExists), booleans(query.blocked)];
    const now = new Date(); const tenants = await this.tenants.find({ order: { id: 'ASC' } });
    const events = tenants.length ? await this.timeline.find({ where: tenants.map((tenant) => ({ tenantId: tenant.id })) }) : [];
    const items: Array<TenantLifecycleNotificationDecision & { tenantSlug: string }> = [];
    for (const tenant of tenants) {
      const trial = evaluateTenantLifecycleNotification({ tenantId: tenant.id, domain: 'TRIAL', type: 'TRIAL_WINDOW', trial: { tenantId: tenant.id, lifecycleType: tenant.lifecycleType, status: tenant.status, trialEndsAt: tenant.trialEndsAt, now } }, now);
      if (trial.type !== 'TRIAL_WINDOW') items.push({ ...trial, tenantSlug: tenant.slug });
      for (const event of events.filter((row) => row.tenantId === tenant.id && ['paid_subscription_activated','trial_expired_to_free','tenant_suspended','tenant_reactivated','tenant_soft_deleted'].includes(row.type))) {
        const map: Record<string, [TenantLifecycleNotificationDomain, string]> = { paid_subscription_activated: ['SUBSCRIPTION','TRIAL_CONVERTED_TO_PAID'], trial_expired_to_free: ['TRIAL','TRIAL_EXPIRED_TO_FREE'], tenant_suspended: ['TENANT_STATUS','TENANT_SUSPENDED'], tenant_reactivated: ['TENANT_STATUS','TENANT_REACTIVATED'], tenant_soft_deleted: ['TENANT_STATUS','TENANT_DEACTIVATED'] };
        const [domain, type] = map[event.type]; items.push({ ...evaluateTenantLifecycleNotification({ tenantId: tenant.id, domain, type, sourceEventType: event.type, sourceEventId: event.id, occurredAt: event.createdAt }, now), tenantSlug: tenant.slug });
      }
    }
    const allowedDelivery = ['NONE', 'DIRECT_LEGACY', 'OBSERVE_ONLY', 'FUTURE_OUTBOX'];
    const allowedRecipients = ['PRIMARY_OWNER', 'ALL_ACTIVE_ADMINS', 'BILLING_CONTACT', 'SECURITY_CONTACT', 'RECIPIENT_POLICY_NOT_DEFINED', 'ADMIN_LOOKUP_LEGACY'];
    if (query.deliveryMode && !allowedDelivery.includes(query.deliveryMode)) throw new BadRequestException('deliveryMode invalid');
    if (query.recipientPolicy && !allowedRecipients.includes(query.recipientPolicy)) throw new BadRequestException('recipientPolicy invalid');
    if (query.type && query.type.length > 100) throw new BadRequestException('type invalid');
    const seen = new Set<string>();
    const unique = items.filter((item) => { const key = item.sourceEventId ? `${item.tenantId}:${item.domain}:${item.type}:${item.sourceEventId}` : `${item.tenantId}:${item.domain}:${item.type}:${item.idempotencyKey}`; if (seen.has(key)) return false; seen.add(key); return true; });
    const filtered = unique.filter((item) => (!query.domain || item.domain === query.domain) && (!query.type || item.type === query.type) && (eligible === undefined || item.eligible === eligible) && (communicationExists === undefined || item.communicationExists === communicationExists) && (!query.deliveryMode || item.deliveryMode === query.deliveryMode) && (!query.recipientPolicy || item.recipientPolicy === query.recipientPolicy) && (blocked === undefined || (item.blockers.length > 0) === blocked));
    const byDomain = Object.fromEntries(domains.map((domain) => [domain, filtered.filter((item) => item.domain === domain).length])); const byType = filtered.reduce((a,i) => ({...a,[i.type]:(a[i.type]??0)+1}), {} as Record<string,number>);
    return { mode: 'observe' as const, shouldSend: false as const, generatedAt: now, summaryScope: 'PAGE' as const, summary: { byDomain, byType, existingCommunicationCount: filtered.filter(i=>i.communicationExists).length, missingCommunicationCount: filtered.filter(i=>!i.communicationExists).length, directLegacyCount: filtered.filter(i=>i.deliveryMode==='DIRECT_LEGACY').length, observeOnlyCount: filtered.filter(i=>i.deliveryMode==='OBSERVE_ONLY').length, futureOutboxCount: filtered.filter(i=>i.deliveryMode==='FUTURE_OUTBOX').length, missingRecipientPolicyCount: filtered.filter(i=>i.recipientPolicy==='RECIPIENT_POLICY_NOT_DEFINED').length, missingIdempotencyCount: filtered.filter(i=>!i.idempotencyPersisted).length, blockedCount: filtered.filter(i=>i.blockers.length).length, eligibleCount: filtered.filter(i=>i.eligible).length }, items: filtered.map(({ idempotencyKey, ...item }) => ({ ...item, idempotencyKeyHash: idempotencyKey ? createHash('sha256').update(idempotencyKey).digest('hex').slice(0,16) : null })) };
  }
}
