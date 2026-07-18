import { BadRequestException, Body, Controller, ForbiddenException, Get, Inject, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { Roles } from '../../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../../auth/guards/roles.guard';
import { Cargo } from '../../../modulos/funcionario/enums/cargo.enum';
import {
  TenantAssignLifecycleNotificationRecipientDto,
  TenantRevokeLifecycleNotificationRecipientDto,
  TenantTransferPrimaryOwnerDto,
} from '../dto/tenant-lifecycle-notification-recipient-management.dto';
import { RECIPIENT_MANAGEMENT_CONTEXT, TENANT_RECIPIENT_MANAGEMENT_SERVICE } from '../services/tenant-lifecycle-notification-recipient-management.constants';
import type { TenantLifecycleNotificationRecipientManagementService } from '../services/tenant-lifecycle-notification-recipient-management.service';
import { TenantLifecycleNotificationRecipientObservabilityService } from '../services/tenant-lifecycle-notification-recipient-observability.service';
import { TenantContextService } from '../tenant-context.service';

@Controller('tenant/lifecycle-notifications/recipients')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TenantLifecycleNotificationRecipientManagementController {
  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly recipients: TenantLifecycleNotificationRecipientObservabilityService,
    @Inject(TENANT_RECIPIENT_MANAGEMENT_SERVICE)
    private readonly management: TenantLifecycleNotificationRecipientManagementService,
  ) {}

  @Get('management-state')
  @Roles(Cargo.ADMIN, Cargo.GERENTE)
  managementState(@CurrentUser() user: any, @Query() query: Record<string, unknown>) {
    this.assertTenantReader(user);
    this.rejectClientTenantId(query);
    return this.recipients.managementState(String(this.tenantContext.getTenantId()));
  }

  @Post()
  @Roles(Cargo.ADMIN, Cargo.GERENTE)
  assign(@CurrentUser() user: any, @Req() request: Request, @Query() query: Record<string, unknown>, @Body() dto: TenantAssignLifecycleNotificationRecipientDto) {
    this.assertTenantManager(user);
    this.rejectClientTenantId(query);
    return this.management.assignRecipient({ ...dto, tenantId: String(this.tenantContext.getTenantId()) }, this.actor(user, request));
  }

  @Post('revoke')
  @Roles(Cargo.ADMIN, Cargo.GERENTE)
  revoke(@CurrentUser() user: any, @Req() request: Request, @Query() query: Record<string, unknown>, @Body() dto: TenantRevokeLifecycleNotificationRecipientDto) {
    this.assertTenantManager(user);
    this.rejectClientTenantId(query);
    return this.management.revokeRecipient({ ...dto, tenantId: String(this.tenantContext.getTenantId()) }, this.actor(user, request));
  }

  @Post('primary-owner/transfer')
  @Roles(Cargo.ADMIN, Cargo.GERENTE)
  transferPrimaryOwner(@CurrentUser() user: any, @Req() request: Request, @Query() query: Record<string, unknown>, @Body() dto: TenantTransferPrimaryOwnerDto) {
    this.assertTenantManager(user);
    this.rejectClientTenantId(query);
    return this.management.transferPrimaryOwner({ ...dto, tenantId: String(this.tenantContext.getTenantId()) }, this.actor(user, request));
  }

  private actor(user: any, request: Request) {
    return { id: user?.id ?? user?.sub, cargo: user?.cargo, requestId: (request as any).requestId, ...RECIPIENT_MANAGEMENT_CONTEXT.TENANT_ADMIN };
  }

  private assertTenantReader(user: any) {
    if (![Cargo.ADMIN, Cargo.GERENTE].includes(user?.cargo)) throw new ForbiddenException({ code: 'TENANT_RECIPIENT_MANAGEMENT_ROLE_REQUIRED' });
  }

  private assertTenantManager(user: any) {
    if (![Cargo.ADMIN, Cargo.GERENTE].includes(user?.cargo)) throw new ForbiddenException({ code: 'TENANT_RECIPIENT_MANAGEMENT_ROLE_REQUIRED' });
  }

  private rejectClientTenantId(query: Record<string, unknown>) {
    if ('tenantId' in query) throw new BadRequestException({ code: 'TENANT_ID_NOT_ALLOWED' });
  }
}
