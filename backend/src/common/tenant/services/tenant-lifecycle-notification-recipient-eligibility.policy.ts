import { TenantNotificationRecipientRole } from '../entities/tenant-lifecycle-notification-recipient.entity';

export type RecipientEligibilityRole = TenantNotificationRecipientRole;

export interface RecipientEligibilityEmployee {
  cargo: string;
  status: string;
  email: string | null | undefined;
}

export function normalizeRecipientEmail(value: string | null | undefined): string | null {
  const normalized = value?.trim().toLowerCase() ?? '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) ? normalized : null;
}

export function recipientEligibilityIssue(
  employee: RecipientEligibilityEmployee,
  role: RecipientEligibilityRole,
): 'RECIPIENT_INACTIVE' | 'RECIPIENT_EMAIL_MISSING' | 'RECIPIENT_EMAIL_INVALID' | 'RECIPIENT_ROLE_NOT_ALLOWED' | null {
  if (employee.status !== 'ATIVO') return 'RECIPIENT_INACTIVE';
  if (!employee.email) return 'RECIPIENT_EMAIL_MISSING';
  if (!normalizeRecipientEmail(employee.email)) return 'RECIPIENT_EMAIL_INVALID';
  const allowed = role === TenantNotificationRecipientRole.BILLING_CONTACT ? ['ADMIN', 'GERENTE'] : ['ADMIN'];
  return allowed.includes(employee.cargo) ? null : 'RECIPIENT_ROLE_NOT_ALLOWED';
}
