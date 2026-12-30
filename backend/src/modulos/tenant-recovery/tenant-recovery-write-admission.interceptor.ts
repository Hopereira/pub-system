import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
  Optional,
  SetMetadata,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { defer, from, lastValueFrom, Observable } from 'rxjs';

import { TenantContextService } from '../../common/tenant/tenant-context.service';
import {
  TenantRecoveryMaintenanceCoordinator,
  TenantRecoveryWriteAdmissionLease,
} from './tenant-recovery-maintenance-coordinator';

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SKIP_RESTORE_EXECUTION_ADMISSION = 'tenant-recovery:skip-write-admission';

/** Restore orchestration must reach its own exclusive fence without holding a shared write lease. */
export const SkipTenantRecoveryWriteAdmission = () => SetMetadata(SKIP_RESTORE_EXECUTION_ADMISSION, true);

@Injectable()
export class TenantRecoveryWriteAdmissionInterceptor implements NestInterceptor {
  private readonly logger = new Logger(TenantRecoveryWriteAdmissionInterceptor.name);

  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly maintenance: TenantRecoveryMaintenanceCoordinator,
    @Optional() private readonly reflector?: Reflector,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const request = context.switchToHttp().getRequest();
    if (!request || !WRITE_METHODS.has(String(request.method ?? '').toUpperCase())) return next.handle();
    const handler = context.getHandler?.();
    const skipAdmission = this.reflector?.getAllAndOverride<boolean>(SKIP_RESTORE_EXECUTION_ADMISSION, [handler, context.getClass?.()])
      ?? (handler ? Reflect.getMetadata(SKIP_RESTORE_EXECUTION_ADMISSION, handler) : false);
    if (skipAdmission === true) return next.handle();

    const tenantId = this.resolveTenantId(request);
    if (!tenantId) return next.handle();

    // Keep the underlying handler subscription alive until its work settles.
    // A client disconnect can stop the outer HTTP response before a Promise
    // controller has stopped mutating state; tying the lease to response close
    // would admit competing writes while that mutation is still running.
    return defer(() => from((async () => {
      let lease: TenantRecoveryWriteAdmissionLease;
      try {
        lease = await this.maintenance.acquireWriteAdmission(tenantId);
      } catch {
        throw new ServiceUnavailableException({
          statusCode: 503,
          error: 'Service Unavailable',
          message: 'Operação temporariamente indisponível durante a manutenção do estabelecimento',
        });
      }
      try {
        return await lastValueFrom(next.handle(), { defaultValue: undefined });
      } finally {
        try {
          await lease.release();
        } catch {
          this.logger.error('Unable to release tenant write admission lock; connection will be recycled by the database pool');
        }
      }
    })()));
  }

  private resolveTenantId(request: { tenant?: { id?: string }; user?: { tenantId?: string } }): string | null {
    if (this.tenantContext?.hasTenant?.()) return this.tenantContext.getTenantId();
    if (typeof request.tenant?.id === 'string') return request.tenant.id;
    if (typeof request.user?.tenantId === 'string') return request.user.tenantId;
    return null;
  }
}
