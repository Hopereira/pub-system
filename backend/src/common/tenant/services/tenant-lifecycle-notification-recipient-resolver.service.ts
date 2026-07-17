import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { In, Repository } from 'typeorm';
import { Funcionario } from '../../../modulos/funcionario/entities/funcionario.entity';
import { Cargo } from '../../../modulos/funcionario/enums/cargo.enum';
import { FuncionarioStatus } from '../../../modulos/funcionario/enums/funcionario-status.enum';
import { TenantLifecycleNotificationRecipient, TenantNotificationRecipientRole } from '../entities/tenant-lifecycle-notification-recipient.entity';

export type OfficialRecipientPolicy = TenantNotificationRecipientRole | 'ALL_ACTIVE_ADMINS';
export type RecipientPolicyReadiness = 'NOT_CONFIGURED' | 'CONFIGURED_VALID' | 'CONFIGURED_INVALID' | 'LEGACY_ONLY';

export interface RecipientResolutionInput { tenantId: string; recipientPolicy: OfficialRecipientPolicy; }
export interface ResolvedNotificationRecipient {
  source: 'CONFIGURED_ROLE' | 'ALL_ACTIVE_ADMINS';
  role: OfficialRecipientPolicy;
  funcionarioId: string | null;
  emailNormalized: string;
  active: boolean;
}
export interface RecipientResolutionResult {
  tenantId: string;
  policy: OfficialRecipientPolicy;
  resolved: boolean;
  recipients: ResolvedNotificationRecipient[];
  blockers: string[];
  warnings: string[];
  readiness: RecipientPolicyReadiness;
  legacyResolutionActive: boolean;
  evaluatedAt: Date;
}
export interface RecipientSnapshot {
  policy: OfficialRecipientPolicy;
  source: 'CONFIGURED_ROLE' | 'ALL_ACTIVE_ADMINS';
  recipientReferenceId: string | null;
  emailHash: string;
}

export function normalizeRecipientEmail(value: string | null | undefined): string | null {
  const normalized = value?.trim().toLowerCase() ?? '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) ? normalized : null;
}

export function snapshotRecipient(recipient: ResolvedNotificationRecipient): RecipientSnapshot {
  return {
    policy: recipient.role,
    source: recipient.source,
    recipientReferenceId: recipient.funcionarioId,
    emailHash: createHash('sha256').update(recipient.emailNormalized, 'utf8').digest('hex'),
  };
}

@Injectable()
export class TenantLifecycleNotificationRecipientResolver {
  constructor(
    @InjectRepository(TenantLifecycleNotificationRecipient)
    private readonly configs: Repository<TenantLifecycleNotificationRecipient>,
    @InjectRepository(Funcionario)
    private readonly funcionarios: Repository<Funcionario>,
  ) {}

  async resolve(input: RecipientResolutionInput): Promise<RecipientResolutionResult> {
    const [result] = await this.resolveMany([input]);
    return result;
  }

  async resolveMany(inputs: RecipientResolutionInput[]): Promise<RecipientResolutionResult[]> {
    const unique = [...new Map(inputs.map((input) => [`${input.tenantId}:${input.recipientPolicy}`, input])).values()];
    if (!unique.length) return [];
    const tenantIds = [...new Set(unique.map((input) => input.tenantId))];
    const configs = await this.configs.find({ where: { tenantId: In(tenantIds), isActive: true } });
    const configuredEmployeeIds = [...new Set(configs.map((config) => config.funcionarioId))];
    const adminEmployees = await this.funcionarios.find({ where: { tenantId: In(tenantIds), cargo: Cargo.ADMIN, status: FuncionarioStatus.ATIVO } });
    const configuredEmployees = configuredEmployeeIds.length
      ? await this.funcionarios.find({ where: { id: In(configuredEmployeeIds) } })
      : [];
    const employeesById = new Map([...adminEmployees, ...configuredEmployees].map((employee) => [employee.id, employee]));

    return unique.map((input) => this.resolveFromRows(input, configs, employeesById, adminEmployees));
  }

  private resolveFromRows(
    input: RecipientResolutionInput,
    configs: TenantLifecycleNotificationRecipient[],
    employeesById: Map<string, Funcionario>,
    admins: Funcionario[],
  ): RecipientResolutionResult {
    const evaluatedAt = new Date();
    if (input.recipientPolicy === 'ALL_ACTIVE_ADMINS') {
      const recipients = this.toRecipients(
        admins.filter((employee) =>
          employee.tenantId === input.tenantId
          && employee.cargo === Cargo.ADMIN
          && employee.status === FuncionarioStatus.ATIVO,
        ),
        'ALL_ACTIVE_ADMINS',
        'ALL_ACTIVE_ADMINS',
      );
      return { tenantId: input.tenantId, policy: input.recipientPolicy, resolved: recipients.length > 0, recipients,
        blockers: recipients.length ? [] : ['NO_ACTIVE_ADMIN_RECIPIENTS'], warnings: [],
        readiness: recipients.length ? 'CONFIGURED_VALID' : 'NOT_CONFIGURED', legacyResolutionActive: false, evaluatedAt };
    }

    const matching = configs.filter((config) => config.tenantId === input.tenantId && config.role === input.recipientPolicy);
    if (!matching.length) return this.unresolved(input, `${input.recipientPolicy}_NOT_DEFINED`, 'NOT_CONFIGURED', evaluatedAt);
    if (input.recipientPolicy === TenantNotificationRecipientRole.PRIMARY_OWNER && matching.length > 1) {
      return this.unresolved(input, 'MULTIPLE_PRIMARY_OWNERS', 'CONFIGURED_INVALID', evaluatedAt);
    }
    const invalid: string[] = [];
    const validEmployees = matching.map((config) => employeesById.get(config.funcionarioId)).filter((employee): employee is Funcionario => {
      if (!employee || employee.tenantId !== input.tenantId) { invalid.push('RECIPIENT_TENANT_MISMATCH'); return false; }
      if (employee.status !== FuncionarioStatus.ATIVO) { invalid.push('RECIPIENT_INACTIVE'); return false; }
      if (!normalizeRecipientEmail(employee.email)) { invalid.push('RECIPIENT_EMAIL_MISSING'); return false; }
      return true;
    });
    const recipients = this.toRecipients(validEmployees, input.recipientPolicy, 'CONFIGURED_ROLE');
    if (invalid.length || !recipients.length) {
      return { ...this.unresolved(input, invalid[0] ?? `${input.recipientPolicy}_NOT_DEFINED`, 'CONFIGURED_INVALID', evaluatedAt), blockers: [...new Set(invalid)] };
    }
    return { tenantId: input.tenantId, policy: input.recipientPolicy, resolved: true, recipients, blockers: [], warnings: [], readiness: 'CONFIGURED_VALID', legacyResolutionActive: false, evaluatedAt };
  }

  private unresolved(input: RecipientResolutionInput, blocker: string, readiness: RecipientPolicyReadiness, evaluatedAt: Date): RecipientResolutionResult {
    return { tenantId: input.tenantId, policy: input.recipientPolicy, resolved: false, recipients: [], blockers: [blocker], warnings: [], readiness, legacyResolutionActive: false, evaluatedAt };
  }

  private toRecipients(employees: Funcionario[], role: OfficialRecipientPolicy, source: 'CONFIGURED_ROLE' | 'ALL_ACTIVE_ADMINS'): ResolvedNotificationRecipient[] {
    const unique = new Map<string, ResolvedNotificationRecipient>();
    for (const employee of employees) {
      const emailNormalized = normalizeRecipientEmail(employee.email);
      if (emailNormalized && !unique.has(emailNormalized)) unique.set(emailNormalized, { source, role, funcionarioId: employee.id, emailNormalized, active: true });
    }
    return [...unique.values()].sort((a, b) => a.emailNormalized.localeCompare(b.emailNormalized));
  }
}
