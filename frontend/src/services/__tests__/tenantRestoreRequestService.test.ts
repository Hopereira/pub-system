import api from '../api';
import { tenantRestoreRequestService } from '../tenantRestoreRequestService';

jest.mock('../api', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), patch: jest.fn() },
}));

describe('tenantRestoreRequestService runtime status', () => {
  beforeEach(() => jest.clearAllMocks());

  it('queries live execution readiness for the selected tenant', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { enabled: false, status: 'UNAVAILABLE', reason: 'preflight pending' } });
    await expect(tenantRestoreRequestService.executionStatus('tenant/id')).resolves.toMatchObject({ status: 'UNAVAILABLE' });
    expect(api.get).toHaveBeenCalledWith('/super-admin/tenants/tenant%2Fid/restore-requests/execution-status');
  });

  it('polls the persisted request status and exposes executor state', async () => {
    (api.get as jest.Mock).mockResolvedValue({ data: { request: { id: 'request-id', execution_outcome_unknown: true }, execution: { enabled: true, status: 'READY', reason: null } } });
    const result = await tenantRestoreRequestService.status('tenant-id', 'request/id');
    expect(api.get).toHaveBeenCalledWith('/super-admin/tenants/tenant-id/restore-requests/request%2Fid/status');
    expect(result.request.execution_outcome_unknown).toBe(true);
    expect(result.execution.status).toBe('READY');
  });

  it('uses the explicit tenant-scoped retry endpoint', async () => {
    (api.post as jest.Mock).mockResolvedValue({ data: { operationId: 'restore-op' } });
    await tenantRestoreRequestService.retry('tenant-id', 'request-id');
    expect(api.post).toHaveBeenCalledWith('/super-admin/tenants/tenant-id/restore-requests/request-id/retry');
  });
});
