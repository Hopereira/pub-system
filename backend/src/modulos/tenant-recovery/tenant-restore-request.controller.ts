import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { TenantRestoreRequestService } from './tenant-restore-request.service';
import { SkipTenantRecoveryWriteAdmission } from './tenant-recovery-write-admission.interceptor';

export class CreateRestoreRequestDto {
  @IsUUID() recoveryPointId: string;
  @IsString() @MinLength(1) @MaxLength(1000) reason: string;
}
export class RestoreRequestResultDto {
  @IsIn(['PRODUCTION_EXECUTION_DISABLED', 'MANUAL_REVIEW_REQUIRED', 'REQUEST_REJECTED']) code: string;
  @IsOptional() @IsString() @MaxLength(500) message?: string;
}
export class RestoreRequestTransitionDto {
  @IsIn(['APPROVED', 'REJECTED', 'CANCELLED', 'RESTORE_FAILED']) status: string;
  @IsOptional() @ValidateNested() @Type(() => RestoreRequestResultDto) result?: RestoreRequestResultDto;
}

@Controller('super-admin/tenants/:tenantId/restore-requests')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Cargo.SUPER_ADMIN)
export class TenantRestoreRequestController {
  constructor(private readonly requests: TenantRestoreRequestService) {}
  @Get() list(@Param('tenantId') tenantId: string) { return this.requests.list(tenantId); }
  @Get('execution-status') executionStatus() { return this.requests.executionStatus(); }
  @Get(':requestId/status') status(@Param('tenantId') tenantId: string, @Param('requestId') id: string) {
    return this.requests.status(tenantId, id);
  }
  @Post() create(@Param('tenantId') tenantId: string, @Body() dto: CreateRestoreRequestDto, @CurrentUser() user: any) {
    return this.requests.create(tenantId, dto.recoveryPointId, String(user.sub ?? user.id), dto.reason);
  }
  @SkipTenantRecoveryWriteAdmission()
  @Patch(':requestId') async transition(@Param('tenantId') tenantId: string, @Param('requestId') id: string, @Body() dto: RestoreRequestTransitionDto, @CurrentUser() user: any) {
    const result = dto.result ? { code: dto.result.code, message: dto.result.message } : undefined;
    const actorId = String(user.sub ?? user.id);
    const updated = await this.requests.transition(tenantId, id, dto.status, actorId, result, typeof user.email === 'string' ? user.email : undefined);
    if (dto.status === 'APPROVED' && updated.execution_authorized === true) {
      return this.requests.executeApprovedRequest(tenantId, id);
    }
    return updated;
  }

  @SkipTenantRecoveryWriteAdmission()
  @Post(':requestId/retry') retry(@Param('tenantId') tenantId: string, @Param('requestId') id: string) {
    return this.requests.executeApprovedRequest(tenantId, id);
  }
}
