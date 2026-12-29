import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { IsObject, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { TenantRestoreRequestService } from './tenant-restore-request.service';

class CreateRestoreRequestDto {
  @IsUUID() recoveryPointId: string;
  @IsString() @MinLength(1) @MaxLength(1000) reason: string;
}
class RestoreRequestTransitionDto {
  @IsString() status: string;
  @IsOptional() @IsObject() result?: Record<string, unknown>;
}

@Controller('super-admin/tenants/:tenantId/restore-requests')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Cargo.SUPER_ADMIN)
export class TenantRestoreRequestController {
  constructor(private readonly requests: TenantRestoreRequestService) {}
  @Get() list(@Param('tenantId') tenantId: string) { return this.requests.list(tenantId); }
  @Post() create(@Param('tenantId') tenantId: string, @Body() dto: CreateRestoreRequestDto, @CurrentUser() user: any) {
    return this.requests.create(tenantId, dto.recoveryPointId, String(user.sub ?? user.id), dto.reason);
  }
  @Patch(':requestId') transition(@Param('tenantId') tenantId: string, @Param('requestId') id: string, @Body() dto: RestoreRequestTransitionDto, @CurrentUser() user: any) {
    return this.requests.transition(tenantId, id, dto.status, String(user.sub ?? user.id), dto.result);
  }
}
