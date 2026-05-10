import { Module } from '@nestjs/common';
import { LegalService } from './legal.service';
import { LegalVersionsHelper } from './legal-versions.helper';
import { LegalVersionsController } from './legal-versions.controller';
import { PrivacyRequestController } from './privacy-request.controller';
import { AdminPrivacyRequestController } from './admin-privacy-request.controller';

@Module({
  controllers: [
    PrivacyRequestController,
    AdminPrivacyRequestController,
    LegalVersionsController,
  ],
  providers: [LegalService, LegalVersionsHelper],
  exports: [LegalService, LegalVersionsHelper],
})
export class LegalModule {}
