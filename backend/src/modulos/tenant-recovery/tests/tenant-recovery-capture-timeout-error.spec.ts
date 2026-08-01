import { TENANT_RECOVERY_CAPTURE_TIMEOUT_CODE, TenantRecoveryCaptureTimeoutError } from '../tenant-recovery-capture.service';

describe('TenantRecoveryCaptureTimeoutError', () => {
  it('preserves the sanitized timeout contract without enumerating cause or stack', () => {
    const internalCause = new Error('canceling statement due to statement timeout SELECT pg_sleep(2) host=postgres port=5432 database=pub_system_test');
    const error = new TenantRecoveryCaptureTimeoutError(internalCause);

    expect(error).toBeInstanceOf(TenantRecoveryCaptureTimeoutError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('TenantRecoveryCaptureTimeoutError');
    expect(error.code).toBe(TENANT_RECOVERY_CAPTURE_TIMEOUT_CODE);
    expect(error.message).toBe('Tenant recovery capture timed out.');
    expect(error.cause).toBe(internalCause);
    expect(Object.getOwnPropertyDescriptor(error, 'cause')?.enumerable).toBe(false);
    expect(Object.getOwnPropertyDescriptor(error, 'stack')?.enumerable).toBe(false);
    expect(Object.keys(error).sort()).toEqual(['code']);

    const serialized = JSON.stringify(error);
    const exposed = serialized.toLowerCase();
    expect(JSON.parse(serialized)).toEqual({ code: TENANT_RECOVERY_CAPTURE_TIMEOUT_CODE });
    for (const marker of ['cause', 'stack', 'pg_sleep', 'select', 'statement timeout', 'canceling statement', 'postgres', '5432', 'pub_system_test']) {
      expect(exposed).not.toContain(marker);
    }
  });

  it('keeps the public timeout contract independent from the internal cause', () => {
    const first = new TenantRecoveryCaptureTimeoutError(new Error('driver detail one'));
    const second = new TenantRecoveryCaptureTimeoutError(new Error('driver detail two'));
    expect(first.code).toBe(TENANT_RECOVERY_CAPTURE_TIMEOUT_CODE);
    expect(second.code).toBe(TENANT_RECOVERY_CAPTURE_TIMEOUT_CODE);
    expect(first.message).toBe('Tenant recovery capture timed out.');
    expect(second.message).toBe('Tenant recovery capture timed out.');
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});
