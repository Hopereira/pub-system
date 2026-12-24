import { Module } from '@nestjs/common';
import { LegalService } from './legal.service';
import { LegalVersionsHelper } from './legal-versions.helper';
import { LegalVersionsController } from './legal-versions.controller';
import { PrivacyRequestController } from './privacy-request.controller';
import { AdminPrivacyRequestController } from './admin-privacy-request.controller';
import { LegalAcceptancesController } from './legal-acceptances.controller';
import { CookieConsentController } from './cookie-consent.controller';

@Module({
  controllers: [
    PrivacyRequestController,
    AdminPrivacyRequestController,
    LegalVersionsController,
    LegalAcceptancesController,
    CookieConsentController,
  ],
  providers: [LegalService, LegalVersionsHelper],
  exports: [LegalService, LegalVersionsHelper],
})
export class LegalModule {}

