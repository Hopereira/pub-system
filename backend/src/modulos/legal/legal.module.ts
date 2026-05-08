import { Module } from '@nestjs/common';
import { LegalService } from './legal.service';
import { PrivacyRequestController } from './privacy-request.controller';
import { AdminPrivacyRequestController } from './admin-privacy-request.controller';

@Module({
  controllers: [PrivacyRequestController, AdminPrivacyRequestController],
  providers: [LegalService],
  exports: [LegalService],
})
export class LegalModule {}
