import { Controller, Get, Param, Query, UseGuards, NotFoundException, ForbiddenException } from '@nestjs/common';
import { RunbooksService } from './runbooks.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { SkipTenantGuard } from '../../common/tenant/guards/tenant.guard';
import { SuperAdminGuard } from '../../common/guards/super-admin.guard';

@Controller('super-admin/runbooks')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@SkipTenantGuard()
export class RunbooksController {
  constructor(private readonly runbooksService: RunbooksService) {}

  private checkSuperAdmin(user: any): void {
    if (user?.cargo !== 'SUPER_ADMIN') throw new ForbiddenException('Acesso restrito ao Super Admin');
  }

  @Get()
  findAll(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);
    return this.runbooksService.findAll();
  }

  @Get('recommend')
  recommend(
    @CurrentUser() user: any,
    @Query('source') source?: string,
    @Query('service') service?: string,
    @Query('severity') severity?: string,
  ) {
    this.checkSuperAdmin(user);
    const rb = this.runbooksService.recommend({ source, service, severity });
    if (!rb) return { runbook: null };
    return { runbook: rb };
  }

  @Get(':slug')
  findBySlug(@CurrentUser() user: any, @Param('slug') slug: string) {
    this.checkSuperAdmin(user);
    const rb = this.runbooksService.findBySlug(slug);
    if (!rb) throw new NotFoundException(`Runbook '${slug}' não encontrado`);
    return rb;
  }
}
