import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenantTimelineEvent } from './entities/tenant-timeline-event.entity';
import { TenantTimelineService } from './tenant-timeline.service';
import { TenantTimelineController } from './tenant-timeline.controller';

@Module({
  imports: [TypeOrmModule.forFeature([TenantTimelineEvent])],
  controllers: [TenantTimelineController],
  providers: [TenantTimelineService],
  exports: [TenantTimelineService],
})
export class TenantTimelineModule {}
