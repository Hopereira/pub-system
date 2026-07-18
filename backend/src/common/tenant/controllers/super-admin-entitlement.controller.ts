import {
  Controller,
  Body,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
  ForbiddenException,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { SuperAdminGuard } from '../../guards/super-admin.guard';
import { SkipTenantGuard } from '../guards/tenant.guard';
import { SkipRateLimit } from '../guards/tenant-rate-limit.guard';
import {
  EntitlementObservabilityQuery,
  TenantEntitlementObservabilityService,
} from '../services/tenant-entitlement-observability.service';
import {
  ExecuteTrialEndDateCleanupDto,
  TrialEndDateCleanupService,
} from '../services/trial-end-date-cleanup.service';
import {
  DemoTrialStatusRepairService,
  ExecuteDemoTrialStatusRepairDto,
} from '../services/demo-trial-status-repair.service';
import { ExecuteTrialExpirationTransitionDto, TrialExpirationTransitionService } from '../services/trial-expiration-transition.service';
import { LifecycleNotificationPreviewQuery, TenantLifecycleNotificationObservabilityService } from '../services/tenant-lifecycle-notification-observability.service';
import { LifecycleNotificationOutboxPreviewFilters, TenantLifecycleNotificationOutboxService } from '../services/tenant-lifecycle-notification-outbox.service';
import { RecipientPreviewQuery, TenantLifecycleNotificationRecipientObservabilityService } from '../services/tenant-lifecycle-notification-recipient-observability.service';
import { TenantLifecycleNotificationRecipientManagementService } from '../services/tenant-lifecycle-notification-recipient-management.service';
import { AssignLifecycleNotificationRecipientDto, RecipientManagementStateQuery, RevokeLifecycleNotificationRecipientDto, TransferPrimaryOwnerDto } from '../dto/tenant-lifecycle-notification-recipient-management.dto';

@ApiTags('Super Admin Entitlements')
@ApiBearerAuth()
@Controller('super-admin/entitlements')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@SkipTenantGuard()
@SkipRateLimit()
@SkipThrottle()
export class SuperAdminEntitlementController {
  constructor(
    private readonly observabilityService: TenantEntitlementObservabilityService,
    private readonly trialEndDateCleanupService: TrialEndDateCleanupService,
    private readonly demoTrialStatusRepairService: DemoTrialStatusRepairService,
    private readonly trialExpirationTransitionService: TrialExpirationTransitionService,
    private readonly lifecycleNotificationObservability: TenantLifecycleNotificationObservabilityService,
    private readonly lifecycleNotificationOutbox: TenantLifecycleNotificationOutboxService,
    private readonly lifecycleNotificationRecipients: TenantLifecycleNotificationRecipientObservabilityService,
    private readonly lifecycleNotificationRecipientManagement: TenantLifecycleNotificationRecipientManagementService,
  ) {}

  @Get('lifecycle-notifications/preview')
  async previewLifecycleNotifications(@CurrentUser() user: any, @Query() query: LifecycleNotificationPreviewQuery) {
    this.checkSuperAdmin(user);
    return this.lifecycleNotificationObservability.preview(query);
  }

  @Get('lifecycle-notifications/outbox')
  async previewLifecycleNotificationOutbox(@CurrentUser() user: any, @Query() query: LifecycleNotificationOutboxPreviewFilters) {
    this.checkSuperAdmin(user);
    return this.lifecycleNotificationOutbox.preview(query);
  }

  @Get('lifecycle-notifications/recipients/preview')
  async previewLifecycleNotificationRecipients(@CurrentUser() user: any, @Query() query: RecipientPreviewQuery) {
    this.checkSuperAdmin(user);
    return this.lifecycleNotificationRecipients.preview(query);
  }

  @Get('lifecycle-notifications/recipients/management-state')
  async getLifecycleNotificationRecipientManagementState(@CurrentUser() user: any, @Query() query: RecipientManagementStateQuery) {
    this.checkSuperAdmin(user);
    return this.lifecycleNotificationRecipients.managementState(query.tenantId);
  }

  @Post('lifecycle-notifications/recipients')
  async assignLifecycleNotificationRecipient(@CurrentUser() user: any, @Req() request: Request, @Body() dto: AssignLifecycleNotificationRecipientDto) {
    this.checkSuperAdmin(user); return this.lifecycleNotificationRecipientManagement.assignRecipient(dto, { id: user?.id ?? user?.sub, cargo: user?.cargo, requestId: (request as any).requestId });
  }

  @Post('lifecycle-notifications/recipients/revoke')
  async revokeLifecycleNotificationRecipient(@CurrentUser() user: any, @Req() request: Request, @Body() dto: RevokeLifecycleNotificationRecipientDto) {
    this.checkSuperAdmin(user); return this.lifecycleNotificationRecipientManagement.revokeRecipient(dto, { id: user?.id ?? user?.sub, cargo: user?.cargo, requestId: (request as any).requestId });
  }

  @Post('lifecycle-notifications/recipients/primary-owner/transfer')
  async transferLifecycleNotificationPrimaryOwner(@CurrentUser() user: any, @Req() request: Request, @Body() dto: TransferPrimaryOwnerDto) {
    this.checkSuperAdmin(user); return this.lifecycleNotificationRecipientManagement.transferPrimaryOwner(dto, { id: user?.id ?? user?.sub, cargo: user?.cargo, requestId: (request as any).requestId });
  }

  @Get('trial-end-date-cleanup/preview')
  @ApiOperation({ summary: 'Dry-run de saneamento de trialEndsAt residual' })
  async previewTrialEndDateCleanup(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);
    return this.trialEndDateCleanupService.preview();
  }

  @Post('trial-end-date-cleanup/execute')
  @ApiOperation({ summary: 'Executa saneamento confirmado de trialEndsAt residual' })
  async executeTrialEndDateCleanup(
    @CurrentUser() user: any,
    @Body() dto: ExecuteTrialEndDateCleanupDto,
  ) {
    this.checkSuperAdmin(user);
    return this.trialEndDateCleanupService.execute(dto, { id: user?.id ?? user?.sub });
  }

  @Get('demo-trial-status-repair/preview')
  @ApiOperation({ summary: 'Dry-run de reparacao historica de DEMO_INTERNAL em TRIAL' })
  async previewDemoTrialStatusRepair(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);
    return this.demoTrialStatusRepairService.preview();
  }

  @Post('demo-trial-status-repair/execute')
  @ApiOperation({ summary: 'Executa reparacao confirmada de DEMO_INTERNAL em TRIAL' })
  async executeDemoTrialStatusRepair(
    @CurrentUser() user: any,
    @Body() dto: ExecuteDemoTrialStatusRepairDto,
  ) {
    this.checkSuperAdmin(user);
    return this.demoTrialStatusRepairService.execute(dto, { id: user?.id ?? user?.sub });
  }

  @Get('trial-expiration-transition/preview')
  async previewTrialExpirationTransition(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);
    return this.trialExpirationTransitionService.preview();
  }

  @Post('trial-expiration-transition/execute')
  async executeTrialExpirationTransition(@CurrentUser() user: any, @Body() dto: ExecuteTrialExpirationTransitionDto) {
    this.checkSuperAdmin(user);
    return this.trialExpirationTransitionService.execute(dto, { id: user?.id ?? user?.sub });
  }

  @Get('summary')
  @ApiOperation({ summary: 'Resumo paginado de diagnóstico de entitlement dos tenants' })
  @ApiResponse({ status: 200, description: 'Resumo retornado com sucesso' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async getSummary(
    @CurrentUser() user: any,
    @Req() req: Request,
    @Query() query: EntitlementObservabilityQuery,
  ) {
    this.checkSuperAdmin(user);
    return this.observabilityService.getSummary(query, this.getActor(user, req));
  }

  @Get('tenants')
  @ApiOperation({ summary: 'Lista paginada de diagnóstico de entitlement dos tenants' })
  @ApiResponse({ status: 200, description: 'Lista retornada com sucesso' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async listTenants(
    @CurrentUser() user: any,
    @Req() req: Request,
    @Query() query: EntitlementObservabilityQuery,
  ) {
    this.checkSuperAdmin(user);
    return this.observabilityService.listTenantDiagnostics(query, this.getActor(user, req));
  }

  @Get('tenants/:tenantId')
  @ApiOperation({ summary: 'Detalhe de diagnóstico de entitlement de um tenant' })
  @ApiResponse({ status: 200, description: 'Diagnóstico retornado com sucesso' })
  @ApiResponse({ status: 400, description: 'tenantId inválido' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  @ApiResponse({ status: 404, description: 'Tenant não encontrado' })
  async getTenant(
    @CurrentUser() user: any,
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
  ) {
    this.checkSuperAdmin(user);
    return this.observabilityService.getTenantDiagnostic(tenantId);
  }

  private checkSuperAdmin(user: any): void {
    if (user?.cargo !== 'SUPER_ADMIN') {
      throw new ForbiddenException(
        'Acesso negado. Apenas SUPER_ADMIN pode acessar este recurso.',
      );
    }
  }

  private getActor(user: any, req: Request) {
    return {
      id: user?.id ?? user?.sub,
      email: user?.email,
      ip: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ?? req.socket?.remoteAddress,
      userAgent: req.headers['user-agent'],
    };
  }
}
