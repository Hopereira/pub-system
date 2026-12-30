import api from './api';

export type TenantRestoreRequest = {
  id: string; tenant_id: string; recovery_point_id: string; reason: string; status: string;
  status_actor_id: string | null; status_changed_at: string | null; result: Record<string, unknown> | null;
  history: Array<Record<string, unknown>>; execution_authorized: false; created_at: string; updated_at: string;
};
const base = (tenantId: string) => `/super-admin/tenants/${encodeURIComponent(tenantId)}/restore-requests`;
export const tenantRestoreRequestService = {
  async list(tenantId: string): Promise<TenantRestoreRequest[]> { return (await api.get(base(tenantId))).data; },
  async create(tenantId: string, recoveryPointId: string, reason: string): Promise<TenantRestoreRequest> {
    return (await api.post(base(tenantId), { recoveryPointId, reason })).data;
  },
  async transition(tenantId: string, requestId: string, status: string, result?: Record<string, unknown>): Promise<TenantRestoreRequest> {
    return (await api.patch(`${base(tenantId)}/${requestId}`, { status, result })).data;
  },
};
