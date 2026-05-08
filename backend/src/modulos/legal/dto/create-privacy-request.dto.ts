import {
  IsString,
  IsEmail,
  IsOptional,
  IsUUID,
  MaxLength,
  IsIn,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreatePrivacyRequestDto {
  @ApiProperty({
    enum: [
      'access',
      'correction',
      'deletion',
      'portability',
      'anonymization',
      'consent_revocation',
      'other',
    ],
  })
  @IsIn([
    'access',
    'correction',
    'deletion',
    'portability',
    'anonymization',
    'consent_revocation',
    'other',
  ])
  requestType: string;

  @ApiProperty({ maxLength: 255 })
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  name: string;

  @ApiProperty()
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  tenantId?: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsString()
  @IsOptional()
  @MaxLength(2000)
  message?: string;
}
