import { Controller, Get, UseGuards, ForbiddenException } from '@nestjs/common';
import { OperationsService } from './operations.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { SkipTenantGuard } from '../../common/tenant/guards/tenant.guard';
import { SuperAdminGuard } from '../../common/guards/super-admin.guard';

@Controller()
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@SkipTenantGuard()
export class OperationsController {
  constructor(private readonly operationsService: OperationsService) {}

  private checkSuperAdmin(user: any): void {
    if (user?.cargo !== 'SUPER_ADMIN') throw new ForbiddenException('Acesso restrito ao Super Admin');
  }

  @Get('super-admin/operations/deploy-status')
  async getDeployStatus(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);
    return this.operationsService.getDeployStatus();
  }

  @Get('super-admin/operations/infra-status')
  async getInfraStatus(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);
    return this.operationsService.getInfraStatus();
  }

  @Get('super-admin/operations/smoke-status')
  async getSmokeStatus(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);
    return this.operationsService.getSmokeStatus();
  }

  @Get('super-admin/operations/overview')
  async getOverview(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);
    return this.operationsService.getOverview();
  }
}
