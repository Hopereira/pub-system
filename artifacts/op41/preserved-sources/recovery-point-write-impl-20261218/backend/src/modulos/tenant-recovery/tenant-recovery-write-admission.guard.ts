import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

import { TenantContextService } from '../../common/tenant/tenant-context.service';
import {
  TenantRecoveryMaintenanceCoordinator,
  TenantRecoveryWriteAdmissionLease,
} from './tenant-recovery-maintenance-coordinator';

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

@Injectable()
export class TenantRecoveryWriteAdmissionGuard implements CanActivate {
  private readonly logger = new Logger(TenantRecoveryWriteAdmissionGuard.name);

  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly maintenance: TenantRecoveryMaintenanceCoordinator,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    if (context.getType() !== 'http') return true;
    const request = http.getRequest();
    if (!request || !WRITE_METHODS.has(String(request.method ?? '').toUpperCase())) return true;

    const tenantId = this.resolveTenantId(request);
    if (!tenantId) return true;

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

    const response = http.getResponse();
    let released = false;
    const release = async () => {
      if (released) return;
      released = true;
      response.removeListener('finish', release);
      response.removeListener('close', release);
      try {
        await lease.release();
      } catch {
        this.logger.error('Unable to release tenant write admission lock; connection will be recycled by the database pool');
      }
    };

    response.once('finish', release);
    response.once('close', release);
    return true;
  }

  private resolveTenantId(request: { tenant?: { id?: string }; user?: { tenantId?: string } }): string | null {
    if (this.tenantContext?.hasTenant?.()) return this.tenantContext.getTenantId();
    if (typeof request.tenant?.id === 'string') return request.tenant.id;
    if (typeof request.user?.tenantId === 'string') return request.user.tenantId;
    return null;
  }
}
