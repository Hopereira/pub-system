import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  UseGuards,
  HttpCode,
  HttpStatus,
  ForbiddenException,
} from '@nestjs/common';
import { ClientErrorsService } from './client-errors.service';
import { CreateClientErrorReportDto } from './dto/create-client-error-report.dto';
import { ListClientErrorsQueryDto } from './dto/list-client-errors-query.dto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { SkipTenantGuard } from '../../common/tenant/guards/tenant.guard';
import { SuperAdminGuard } from '../../common/guards/super-admin.guard';
import { SkipThrottle } from '@nestjs/throttler';

// ─── Tenant route ─────────────────────────────────────────────────────────────
@UseGuards(JwtAuthGuard)
@Controller('client-errors')
export class ClientErrorsController {
  constructor(private readonly service: ClientErrorsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async report(@CurrentUser() user: any, @Body() dto: CreateClientErrorReportDto) {
    return this.service.reportError(dto, {
      tenantId: user.tenantId ?? null,
      funcionarioId: user.id ?? null,
      email: user.email ?? null,
      nome: user.nome ?? user.name ?? null,
      cargo: user.cargo ?? null,
    });
  }
}

// ─── Super Admin routes ───────────────────────────────────────────────────────
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@SkipTenantGuard()
@SkipThrottle()
@Controller('super-admin/client-errors')
export class SuperAdminClientErrorsController {
  constructor(private readonly service: ClientErrorsService) {}

  private checkSA(user: any): void {
    if (user.cargo !== 'SUPER_ADMIN') throw new ForbiddenException('Apenas SUPER_ADMIN.');
  }

  @Get()
  async listAll(@CurrentUser() user: any, @Query() query: ListClientErrorsQueryDto) {
    this.checkSA(user);
    return this.service.listAll(query);
  }

  @Get(':id')
  async getOne(@CurrentUser() user: any, @Param('id', ParseUUIDPipe) id: string) {
    this.checkSA(user);
    return this.service.getOne(id);
  }

  @Post(':id/link-ticket')
  @HttpCode(HttpStatus.OK)
  async linkTicket(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body('ticketId') ticketId: string,
  ) {
    this.checkSA(user);
    return this.service.linkToTicket(id, ticketId, null);
  }
}

// ─── Super Admin: errors by tenant ────────────────────────────────────────────
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@SkipTenantGuard()
@SkipThrottle()
@Controller('super-admin/tenants')
export class SuperAdminTenantClientErrorsController {
  constructor(private readonly service: ClientErrorsService) {}

  private checkSA(user: any): void {
    if (user.cargo !== 'SUPER_ADMIN') throw new ForbiddenException('Apenas SUPER_ADMIN.');
  }

  @Get(':tenantId/client-errors')
  async listByTenant(
    @CurrentUser() user: any,
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Query() query: ListClientErrorsQueryDto,
  ) {
    this.checkSA(user);
    return this.service.listByTenant(tenantId, query);
  }
}
