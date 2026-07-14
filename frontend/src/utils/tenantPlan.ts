export const TENANT_PLANS = ['FREE', 'BASIC', 'PRO', 'ENTERPRISE'] as const;

export type TenantPlan = (typeof TENANT_PLANS)[number];

export function normalizeTenantPlan(value: unknown): TenantPlan | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toUpperCase();
  return (TENANT_PLANS as readonly string[]).includes(normalized)
    ? (normalized as TenantPlan)
    : null;
}
