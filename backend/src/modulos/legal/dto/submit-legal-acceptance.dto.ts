import { IsBoolean } from 'class-validator';

export class SubmitLegalAcceptanceDto {
  @IsBoolean()
  acceptedTerms: boolean;

  @IsBoolean()
  acceptedPrivacy: boolean;
}

