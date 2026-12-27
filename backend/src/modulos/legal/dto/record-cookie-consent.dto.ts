import { Equals, IsBoolean, IsIn, IsString } from 'class-validator';

export const COOKIE_CONSENT_VERSION = '1.0';

export class RecordCookieConsentDto {
  @Equals(true)
  essential: true;

  @IsBoolean()
  functional: boolean;

  @IsBoolean()
  analytics: boolean;

  @IsBoolean()
  marketing: boolean;

  @IsString()
  @IsIn([COOKIE_CONSENT_VERSION])
  consentVersion: string;
}
