import { evaluateTenantLifecycleNotification } from './tenant-lifecycle-notification-policy.util';
describe('TenantLifecycleNotificationPolicy', () => {
  const now = new Date('2026-07-16T12:00:00Z');
  it('marks existing direct communications without delivering', () => { const d = evaluateTenantLifecycleNotification({ tenantId: 't', domain: 'TENANT_STATUS', type: 'TENANT_SUSPENDED' }, now); expect(d).toMatchObject({ shouldSend: false, communicationExists: true, deliveryMode: 'DIRECT_LEGACY', recipientPolicy: 'ADMIN_LOOKUP_LEGACY' }); });
  it('requires immutable timeline facts for paid/free trial events', () => { expect(evaluateTenantLifecycleNotification({ tenantId: 't', domain: 'TRIAL', type: 'TRIAL_EXPIRED_TO_FREE' }, now).blockers).toContain('SOURCE_EVENT_REQUIRED'); expect(evaluateTenantLifecycleNotification({ tenantId: 't', domain: 'TRIAL', type: 'TRIAL_EXPIRED_TO_FREE', sourceEventType: 'trial_expired_to_free', sourceEventId: 'event-1' }, now).timelineBacked).toBe(true); });
  it('requires a recipient snapshot for hard delete', () => expect(evaluateTenantLifecycleNotification({ tenantId: 't', domain: 'DELETION', type: 'TENANT_HARD_DELETE_COMPLETED' }, now).blockers).toContain('RECIPIENT_SNAPSHOT_REQUIRED'));
});
