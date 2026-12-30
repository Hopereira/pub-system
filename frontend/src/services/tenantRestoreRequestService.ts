import api from './api';

export type TenantRestoreRequest = {
  id: string; tenant_id: string; recovery_point_id: string; reason: string; status: string;
  status_actor_id: string | null; status_changed_at: string | null; result: Record<string, unknown> | null;
  history: Array<Record<string, unknown>>; execution_authorized: boolean; execution_claim_id: string | null;
  execution_outcome_unknown: boolean; execution_completed_at: string | null; execution_actor_email: string | null;
  created_at: string; updated_at: string;
};
export type TenantRestoreExecutionStatus = { enabled: boolean; status: 'DISABLED' | 'UNAVAILABLE' | 'READY'; reason: string | null };
export type TenantRestoreRequestStatus = { request: TenantRestoreRequest; execution: TenantRestoreExecutionStatus };
const base = (tenantId: string) => `/super-admin/tenants/${encodeURIComponent(tenantId)}/restore-requests`;
export const tenantRestoreRequestService = {
  async list(tenantId: string): Promise<TenantRestoreRequest[]> { return (await api.get(base(tenantId))).data; },
  async executionStatus(tenantId: string): Promise<TenantRestoreExecutionStatus> { return (await api.get(`${base(tenantId)}/execution-status`)).data; },
  async status(tenantId: string, requestId: string): Promise<TenantRestoreRequestStatus> { return (await api.get(`${base(tenantId)}/${encodeURIComponent(requestId)}/status`)).data; },
  async create(tenantId: string, recoveryPointId: string, reason: string): Promise<TenantRestoreRequest> {
    return (await api.post(base(tenantId), { recoveryPointId, reason })).data;
  },
  async transition(tenantId: string, requestId: string, status: string, result?: Record<string, unknown>): Promise<TenantRestoreRequest> {
    return (await api.patch(`${base(tenantId)}/${requestId}`, { status, result })).data;
  },
  async retry(tenantId: string, requestId: string): Promise<unknown> {
    return (await api.post(`${base(tenantId)}/${encodeURIComponent(requestId)}/retry`)).data;
  },
};
