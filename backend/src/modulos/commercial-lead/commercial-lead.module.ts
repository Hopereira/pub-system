import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CommercialLead } from './entities/commercial-lead.entity';
import { CommercialLeadService } from './commercial-lead.service';
import { CommercialLeadController } from './commercial-lead.controller';

@Module({
  imports: [TypeOrmModule.forFeature([CommercialLead])],
  controllers: [CommercialLeadController],
  providers: [CommercialLeadService],
  exports: [CommercialLeadService],
})
export class CommercialLeadModule {}
