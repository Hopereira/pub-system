import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  UseGuards,
  HttpCode,
  HttpStatus,
  ForbiddenException,
} from '@nestjs/common';
import { SupportService } from './support.service';
import { SuperAdminNotificationService } from './super-admin-notification.service';
import { ClientErrorsService } from '../client-errors/client-errors.service';
import { CreateSupportTicketDto } from './dto/create-support-ticket.dto';
import { CreateSupportCommentDto } from './dto/create-support-comment.dto';
import { ListSupportTicketsQueryDto } from './dto/list-support-tickets-query.dto';
import { UpdateSupportTicketDto } from './dto/update-support-ticket.dto';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { SkipTenantGuard } from '../../common/tenant/guards/tenant.guard';
import { SkipThrottle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';

// ─── Tenant routes ────────────────────────────────────────────────────────────
@UseGuards(JwtAuthGuard)
@Controller('support')
export class SupportController {
  constructor(private readonly supportService: SupportService) {}

  @Post('tickets')
  @HttpCode(HttpStatus.CREATED)
  async createTicket(
    @CurrentUser() user: any,
    @Body() dto: CreateSupportTicketDto,
  ) {
    return this.supportService.createTicket(dto, {
      tenantId: user.tenantId,
      funcionarioId: user.id,
      email: user.email,
      name: user.nome ?? user.name ?? user.email,
      planCode: user.planCode ?? null,
    });
  }

  @Get('tickets/my')
  async listMyTickets(@CurrentUser() user: any) {
    return this.supportService.listMyTickets(user.tenantId);
  }

  @Get('tickets/:id')
  async getTicket(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.supportService.getTicketForTenant(id, user.tenantId);
  }

  @Post('tickets/:id/comments')
  @HttpCode(HttpStatus.CREATED)
  async addComment(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateSupportCommentDto,
  ) {
    return this.supportService.addCommentByTenant(id, user.tenantId, dto, {
      funcionarioId: user.id,
      email: user.email,
      name: user.nome ?? user.name ?? user.email,
    });
  }
}

// ─── Super Admin routes ───────────────────────────────────────────────────────
@UseGuards(JwtAuthGuard)
@SkipTenantGuard()
@SkipThrottle()
@Controller('super-admin/support')
export class SuperAdminSupportController {
  constructor(
    private readonly supportService: SupportService,
    private readonly clientErrorsService: ClientErrorsService,
  ) {}

  private checkSuperAdmin(user: any): void {
    if (user.cargo !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Acesso negado. Apenas SUPER_ADMIN pode acessar este recurso.');
    }
  }

  @Get('tickets')
  async listTickets(
    @CurrentUser() user: any,
    @Query() query: ListSupportTicketsQueryDto,
  ) {
    this.checkSuperAdmin(user);
    return this.supportService.listAllTickets(query);
  }

  @Get('tickets/:id')
  async getTicket(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    this.checkSuperAdmin(user);
    return this.supportService.getTicketForSuperAdmin(id);
  }

  @Patch('tickets/:id')
  async updateTicket(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSupportTicketDto,
  ) {
    this.checkSuperAdmin(user);
    return this.supportService.updateTicketBySuperAdmin(id, dto, {
      adminId: user.id,
      email: user.email,
    });
  }

  @Post('tickets/:id/comments')
  @HttpCode(HttpStatus.CREATED)
  async addComment(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateSupportCommentDto,
  ) {
    this.checkSuperAdmin(user);
    return this.supportService.addCommentBySuperAdmin(id, dto, {
      adminId: user.id,
      email: user.email,
      name: user.nome ?? user.name ?? user.email,
    });
  }

  @Post('tickets/:id/assign')
  @HttpCode(HttpStatus.OK)
  async assignTicket(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body('superAdminId') superAdminId: string,
  ) {
    this.checkSuperAdmin(user);
    return this.supportService.assignTicket(id, superAdminId ?? user.id, {
      adminId: user.id,
      email: user.email,
    });
  }

  @Post('tickets/:id/resolve')
  @HttpCode(HttpStatus.OK)
  async resolveTicket(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body('reason') reason: string,
  ) {
    this.checkSuperAdmin(user);
    return this.supportService.resolveTicket(id, reason ?? '', {
      adminId: user.id,
      email: user.email,
    });
  }

  @Post('tickets/:id/close')
  @HttpCode(HttpStatus.OK)
  async closeTicket(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body('reason') reason: string,
  ) {
    this.checkSuperAdmin(user);
    return this.supportService.closeTicket(id, reason ?? '', {
      adminId: user.id,
      email: user.email,
    });
  }

  @Get('tickets/:id/related-client-errors')
  async getRelatedErrors(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    this.checkSuperAdmin(user);
    const ticket = await this.supportService.getTicketForSuperAdmin(id);
    const byTrace = ticket.frontendTraceId
      ? await this.clientErrorsService.getRelatedByTraceId(ticket.frontendTraceId)
      : [];
    const byTenant =
      ticket.tenantId
        ? await this.clientErrorsService.getRelatedByTenantWindow(ticket.tenantId, 30)
        : [];
    const seen = new Set<string>();
    const merged = [...byTrace, ...byTenant].filter((e) => {
      if (seen.has(e.id)) return false;
      seen.add(e.id);
      return true;
    });
    return merged;
  }
}

// ─── Super Admin Notifications ────────────────────────────────────────────────
@UseGuards(JwtAuthGuard)
@SkipTenantGuard()
@SkipThrottle()
@Controller('super-admin/notifications')
export class SuperAdminNotificationsController {
  constructor(
    private readonly notificationService: SuperAdminNotificationService,
  ) {}

  private checkSuperAdmin(user: any): void {
    if (user.cargo !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Acesso negado. Apenas SUPER_ADMIN pode acessar este recurso.');
    }
  }

  @Get()
  async list(
    @CurrentUser() user: any,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    this.checkSuperAdmin(user);
    return this.notificationService.listAll(
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 50,
    );
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  async markRead(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    this.checkSuperAdmin(user);
    await this.notificationService.markRead(id);
    return { ok: true };
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  async markAllRead(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);
    await this.notificationService.markAllRead();
    return { ok: true };
  }
}
