import { Controller, Get } from '@nestjs/common';
import { IncidentsService } from './incidents.service';
import { SkipTenantGuard } from '../../common/tenant/guards/tenant.guard';

@Controller('public')
@SkipTenantGuard()
export class PublicStatusController {
  constructor(private readonly incidentsService: IncidentsService) {}

  @Get('status')
  async getStatus() {
    return this.incidentsService.getPublicStatus();
  }
}
