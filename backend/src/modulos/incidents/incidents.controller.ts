import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  ParseUUIDPipe,
  ForbiddenException,
} from '@nestjs/common';
import { IncidentsService } from './incidents.service';
import { CreateIncidentDto } from './dto/create-incident.dto';
import { UpdateIncidentDto } from './dto/update-incident.dto';
import { CreateIncidentEventDto } from './dto/create-incident-event.dto';
import { ListIncidentsQueryDto } from './dto/list-incidents-query.dto';
import { PublishIncidentDto } from './dto/publish-incident.dto';
import { BulkIncidentActionDto } from './dto/bulk-incident-action.dto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { SuperAdminGuard } from '../../common/guards/super-admin.guard';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { SkipTenantGuard } from '../../common/tenant/guards/tenant.guard';
import { BackupMonitorService } from '../backup-monitor/backup-monitor.service';
import { IsString, IsOptional, MaxLength } from 'class-validator';

class ReasonDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reason?: string;
}

class AddAffectedTenantDto {
  @IsString()
  tenantId: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  impact?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  tenantName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  tenantSlug?: string;
}

@Controller()
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@SkipTenantGuard()
export class IncidentsController {
  constructor(
    private readonly incidentsService: IncidentsService,
    private readonly backupMonitorService: BackupMonitorService,
  ) {}

  private checkSuperAdmin(user: any): void {
    if (user?.cargo !== 'SUPER_ADMIN')
      throw new ForbiddenException('Acesso restrito ao Super Admin');
  }

  // ─── Platform Health ──────────────────────────────────────────────────────

  @Get('super-admin/platform-health')
  async getPlatformHealth(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);
    let backupStatus:
      | {
          status: string;
          message: string;
          lastBackupAt?: string;
          ageHours?: number;
          warnings?: string[];
          restoreTestStatus?: string;
        }
      | undefined;
    try {
      const bs = await this.backupMonitorService.getCurrentStatus();
      backupStatus = {
        status: bs.status,
        message:
          bs.warnings.length > 0
            ? bs.warnings[0]
            : `Backup status: ${bs.status}`,
        lastBackupAt: bs.lastBackup?.lastModifiedAt ?? undefined,
        ageHours: bs.lastBackup?.ageHours ?? undefined,
        warnings: bs.warnings,
        restoreTestStatus: bs.lastBackup?.restoreTestStatus ?? 'not_configured',
      };
    } catch {
      backupStatus = undefined;
    }
    return this.incidentsService.getPlatformHealth(backupStatus);
  }

  // ─── List ─────────────────────────────────────────────────────────────────

  @Get('super-admin/incidents')
  async list(@CurrentUser() user: any, @Query() query: ListIncidentsQueryDto) {
    this.checkSuperAdmin(user);
    return this.incidentsService.findAll(query);
  }

  // ─── Get one ──────────────────────────────────────────────────────────────

  @Get('super-admin/incidents/:id')
  async getOne(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    this.checkSuperAdmin(user);
    return this.incidentsService.findById(id);
  }

  // ─── Create ───────────────────────────────────────────────────────────────

  @Post('super-admin/incidents')
  async create(@CurrentUser() user: any, @Body() dto: CreateIncidentDto) {
    this.checkSuperAdmin(user);
    return this.incidentsService.create(dto, {
      id: user?.sub ?? user?.id,
      email: user?.email,
    });
  }

  // ─── Bulk Actions ────────────────────────────────────────────────────────

  @Post('super-admin/incidents/bulk/ack')
  async bulkAcknowledge(
    @CurrentUser() user: any,
    @Body() dto: BulkIncidentActionDto,
  ) {
    this.checkSuperAdmin(user);
    return this.incidentsService.bulkAcknowledge(dto.ids, dto.reason ?? '', {
      id: user?.sub ?? user?.id,
      email: user?.email,
    });
  }

  @Post('super-admin/incidents/bulk/resolve')
  async bulkResolve(
    @CurrentUser() user: any,
    @Body() dto: BulkIncidentActionDto,
  ) {
    this.checkSuperAdmin(user);
    return this.incidentsService.bulkResolve(dto.ids, dto.reason ?? '', {
      id: user?.sub ?? user?.id,
      email: user?.email,
    });
  }

  @Post('super-admin/incidents/bulk/close')
  async bulkClose(
    @CurrentUser() user: any,
    @Body() dto: BulkIncidentActionDto,
  ) {
    this.checkSuperAdmin(user);
    return this.incidentsService.bulkClose(dto.ids, dto.reason ?? '', {
      id: user?.sub ?? user?.id,
      email: user?.email,
    });
  }

  // ─── Update ───────────────────────────────────────────────────────────────

  @Patch('super-admin/incidents/:id')
  async update(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateIncidentDto,
  ) {
    this.checkSuperAdmin(user);
    return this.incidentsService.update(id, dto, {
      id: user?.sub ?? user?.id,
      email: user?.email,
    });
  }

  // ─── Add Event ────────────────────────────────────────────────────────────

  @Post('super-admin/incidents/:id/events')
  async addEvent(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateIncidentEventDto,
  ) {
    this.checkSuperAdmin(user);
    return this.incidentsService.addEvent(id, dto, {
      id: user?.sub ?? user?.id,
      email: user?.email,
    });
  }

  // ─── Resolve ──────────────────────────────────────────────────────────────

  @Post('super-admin/incidents/:id/resolve')
  async resolve(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReasonDto,
  ) {
    this.checkSuperAdmin(user);
    return this.incidentsService.resolve(id, body.reason ?? '', {
      id: user?.sub ?? user?.id,
      email: user?.email,
    });
  }

  // ─── Close ────────────────────────────────────────────────────────────────

  @Post('super-admin/incidents/:id/close')
  async close(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReasonDto,
  ) {
    this.checkSuperAdmin(user);
    return this.incidentsService.close(id, body.reason ?? '', {
      id: user?.sub ?? user?.id,
      email: user?.email,
    });
  }

  // ─── Publish / Unpublish ──────────────────────────────────────────────────

  @Patch('super-admin/incidents/:id/publish')
  async publish(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PublishIncidentDto,
  ) {
    this.checkSuperAdmin(user);
    return this.incidentsService.publishIncident(id, dto, {
      id: user?.sub ?? user?.id,
      email: user?.email,
    });
  }

  // ─── Affected Tenants ─────────────────────────────────────────────────────

  @Post('super-admin/incidents/:id/affected-tenants')
  async addAffectedTenant(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AddAffectedTenantDto,
  ) {
    this.checkSuperAdmin(user);
    return this.incidentsService.addAffectedTenant(
      id,
      body.tenantId,
      body.impact,
      body.tenantName,
      body.tenantSlug,
      { id: user?.sub ?? user?.id, email: user?.email },
    );
  }

  @Delete('super-admin/incidents/:id/affected-tenants/:tenantId')
  async removeAffectedTenant(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
  ) {
    this.checkSuperAdmin(user);
    await this.incidentsService.removeAffectedTenant(id, tenantId, {
      id: user?.sub ?? user?.id,
      email: user?.email,
    });
    return { success: true };
  }

  // ─── Acknowledge ──────────────────────────────────────────────────────────

  @Post('super-admin/incidents/:id/acknowledge')
  async acknowledge(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    this.checkSuperAdmin(user);
    const result = await this.incidentsService.acknowledgeIncident(id, {
      id: user?.sub ?? user?.id,
      email: user?.email,
    });
    return {
      incident: result.incident,
      alreadyAcknowledged: result.alreadyAcknowledged,
      message: result.alreadyAcknowledged
        ? `Incidente já foi reconhecido por ${result.incident.acknowledgedBy}`
        : 'Incidente reconhecido com sucesso.',
    };
  }

  // ─── Convert ClientError to Incident ─────────────────────────────────────

  @Post('super-admin/incidents/from-client-error/:clientErrorId')
  async createFromClientError(
    @CurrentUser() user: any,
    @Param('clientErrorId', ParseUUIDPipe) clientErrorId: string,
  ) {
    this.checkSuperAdmin(user);
    const result = await this.incidentsService.createFromClientError(
      clientErrorId,
      { id: user?.sub ?? user?.id, email: user?.email },
    );
    return {
      incident: result.incident,
      created: result.created,
      message: result.created
        ? 'Incidente criado com sucesso a partir do erro.'
        : 'Incidente existente vinculado ao erro (deduplicação).',
    };
  }
}
