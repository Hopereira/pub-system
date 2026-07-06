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
  Inject,
  forwardRef,
} from '@nestjs/common';
import { TenantTimelineService } from './tenant-timeline.service';
import { CreateManualTimelineNoteDto } from './dto/create-manual-timeline-note.dto';
import { ListTenantTimelineQueryDto } from './dto/list-tenant-timeline-query.dto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { SuperAdminGuard } from '../../common/guards/super-admin.guard';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { SkipTenantGuard } from '../../common/tenant/guards/tenant.guard';
import { SkipThrottle } from '@nestjs/throttler';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';

@UseGuards(JwtAuthGuard, SuperAdminGuard)
@SkipTenantGuard()
@SkipThrottle()
@Controller('super-admin/tenants/:tenantId/timeline')
export class TenantTimelineController {
  constructor(
    private readonly service: TenantTimelineService,
    @Inject(forwardRef(() => AuditService))
    private readonly auditService: AuditService,
  ) {}

  private checkSA(user: any): void {
    if (user.cargo !== 'SUPER_ADMIN') throw new ForbiddenException('Apenas SUPER_ADMIN.');
  }

  @Get()
  async list(
    @CurrentUser() user: any,
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Query() query: ListTenantTimelineQueryDto,
  ) {
    this.checkSA(user);
    return this.service.listByTenant(tenantId, query);
  }

  @Post('manual-note')
  @HttpCode(HttpStatus.CREATED)
  async addManualNote(
    @CurrentUser() user: any,
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Body() dto: CreateManualTimelineNoteDto,
  ) {
    this.checkSA(user);
    const event = await this.service.recordManualNote(tenantId, dto, {
      id: user.id,
      email: user.email,
      name: user.nome ?? user.name ?? user.email,
    });
    this.auditService.log({
      action: AuditAction.MANUAL_TIMELINE_NOTE,
      entityName: 'TenantTimeline',
      entityId: tenantId,
      tenantId,
      funcionarioEmail: user.email,
      actorId: user.id,
      description: dto.title,
      severity: dto.severity ?? 'info',
      source: 'timeline',
    });
    return event;
  }
}
