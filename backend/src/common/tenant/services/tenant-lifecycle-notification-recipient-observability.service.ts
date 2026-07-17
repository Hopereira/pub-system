import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from '../entities/tenant.entity';
import { TenantLifecycleNotificationRecipient, TenantNotificationRecipientRole } from '../entities/tenant-lifecycle-notification-recipient.entity';
import { OfficialRecipientPolicy, RecipientPolicyReadiness, snapshotRecipient, TenantLifecycleNotificationRecipientResolver } from './tenant-lifecycle-notification-recipient-resolver.service';
import { Funcionario } from '../../../modulos/funcionario/entities/funcionario.entity';
import { Cargo } from '../../../modulos/funcionario/enums/cargo.enum';
import { FuncionarioStatus } from '../../../modulos/funcionario/enums/funcionario-status.enum';
import { normalizeRecipientEmail, recipientEligibilityIssue } from './tenant-lifecycle-notification-recipient-eligibility.policy';

export interface RecipientPreviewQuery { tenantId?: string; policy?: string; resolved?: string; blocker?: string; }
export interface ManageableRecipientAssignment {
  assignmentId: string;
  funcionarioId: string;
  role: TenantNotificationRecipientRole;
  assignedAt: string;
  isActive: true;
  recipientState: 'RESOLVED' | 'MISSING_FUNCIONARIO';
  display: { name: string | null; emailMasked?: string; cargo: Cargo | null; status: FuncionarioStatus | null };
}
export interface EligibleRecipientCandidate {
  funcionarioId: string;
  name: string;
  emailMasked?: string;
  cargo: string;
  status: string;
}
const policies: OfficialRecipientPolicy[] = [TenantNotificationRecipientRole.PRIMARY_OWNER, TenantNotificationRecipientRole.BILLING_CONTACT, TenantNotificationRecipientRole.SECURITY_CONTACT, 'ALL_ACTIVE_ADMINS'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class TenantLifecycleNotificationRecipientObservabilityService {
  private readonly logger = new Logger(TenantLifecycleNotificationRecipientObservabilityService.name);
  constructor(
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
    @InjectRepository(TenantLifecycleNotificationRecipient) private readonly configs: Repository<TenantLifecycleNotificationRecipient>,
    @InjectRepository(Funcionario) private readonly funcionarios: Repository<Funcionario>,
    private readonly resolver: TenantLifecycleNotificationRecipientResolver,
  ) {}

  async managementState(tenantId: string) {
    const tenant = await this.tenants.findOne({ where: { id: tenantId }, select: { id: true } });
    if (!tenant) throw new NotFoundException({ code: 'TENANT_NOT_FOUND' });
    const policies: OfficialRecipientPolicy[] = [TenantNotificationRecipientRole.PRIMARY_OWNER, TenantNotificationRecipientRole.BILLING_CONTACT, TenantNotificationRecipientRole.SECURITY_CONTACT, 'ALL_ACTIVE_ADMINS'];
    const [resolved, activeAssignments, employees] = await Promise.all([
      this.resolver.resolveMany(policies.map((recipientPolicy) => ({ tenantId, recipientPolicy }))),
      this.configs.find({ where: { tenantId, isActive: true }, select: { id: true, funcionarioId: true, role: true, assignedAt: true, isActive: true } }),
      this.funcionarios.find({ where: { tenantId }, select: { id: true, nome: true, email: true, cargo: true, status: true } }),
    ]);
    const employeesById = new Map(employees.map((employee) => [employee.id, employee]));
    const assignments = activeAssignments.map((assignment) => this.assignment(assignment, employeesById.get(assignment.funcionarioId)));
    const byRole = (role: TenantNotificationRecipientRole) => assignments.filter((item) => item.role === role).sort(this.byName);
    const candidates = (role: TenantNotificationRecipientRole) => employees
      .filter((employee) => !recipientEligibilityIssue(employee, role))
      .map((employee) => this.candidate(employee))
      .sort(this.byName);
    const readiness = Object.fromEntries(resolved.map((item) => [this.readinessKey(item.policy), {
      readiness: item.readiness, blockers: item.blockers, warnings: item.warnings, recipientCount: item.recipients.length,
      resolved: item.resolved, source: item.recipients[0]?.source ?? null, legacyResolutionActive: item.legacyResolutionActive,
    }]));
    return {
      tenantId,
      readiness,
      assignments: (() => {
        const primaryOwners = byRole(TenantNotificationRecipientRole.PRIMARY_OWNER);
        return { primaryOwners, currentPrimaryOwnerAssignmentId: primaryOwners.length === 1 ? primaryOwners[0].assignmentId : null, billingContacts: byRole(TenantNotificationRecipientRole.BILLING_CONTACT), securityContacts: byRole(TenantNotificationRecipientRole.SECURITY_CONTACT) };
      })(),
      eligibleCandidates: { primaryOwner: candidates(TenantNotificationRecipientRole.PRIMARY_OWNER), billingContact: candidates(TenantNotificationRecipientRole.BILLING_CONTACT), securityContact: candidates(TenantNotificationRecipientRole.SECURITY_CONTACT) },
    };
  }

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

  private assignment(assignment: TenantLifecycleNotificationRecipient, employee: Funcionario | undefined): ManageableRecipientAssignment {
    if (!employee) return { assignmentId: assignment.id, funcionarioId: assignment.funcionarioId, role: assignment.role, assignedAt: assignment.assignedAt.toISOString(), isActive: true, recipientState: 'MISSING_FUNCIONARIO', display: { name: null, cargo: null, status: null } };
    const emailMasked = this.maskEmail(employee.email);
    return { assignmentId: assignment.id, funcionarioId: assignment.funcionarioId, role: assignment.role, assignedAt: assignment.assignedAt.toISOString(), isActive: true, recipientState: 'RESOLVED',
      display: { name: employee.nome, ...(emailMasked ? { emailMasked } : {}), cargo: employee.cargo, status: employee.status } };
  }

  private candidate(employee: Funcionario): EligibleRecipientCandidate {
    const emailMasked = this.maskEmail(employee.email);
    return { funcionarioId: employee.id, name: employee.nome, ...(emailMasked ? { emailMasked } : {}), cargo: employee.cargo, status: employee.status };
  }

  private maskEmail(email: string | null | undefined): string | undefined {
    const normalized = normalizeRecipientEmail(email);
    const [local, domain] = normalized?.split('@') ?? [];
    return local && domain ? `${local[0]}***@${domain}` : undefined;
  }

  private byName = <T extends { recipientState?: string; display?: { name: string | null }; name?: string; funcionarioId: string; assignmentId?: string }>(a: T, b: T) =>
    (a.recipientState ?? 'RESOLVED').localeCompare(b.recipientState ?? 'RESOLVED') || (a.display?.name ?? a.name ?? '').normalize('NFKD').localeCompare((b.display?.name ?? b.name ?? '').normalize('NFKD'), 'pt-BR', { sensitivity: 'base' }) || a.funcionarioId.localeCompare(b.funcionarioId) || (a.assignmentId ?? '').localeCompare(b.assignmentId ?? '');

  private readinessKey(policy: OfficialRecipientPolicy): 'primaryOwner' | 'billingContact' | 'securityContact' | 'allActiveAdmins' {
    return ({ PRIMARY_OWNER: 'primaryOwner', BILLING_CONTACT: 'billingContact', SECURITY_CONTACT: 'securityContact', ALL_ACTIVE_ADMINS: 'allActiveAdmins' } as const)[policy];
  }
}
