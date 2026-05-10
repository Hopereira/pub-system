import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MinLength, MaxLength } from 'class-validator';

const RESERVED_SLUGS = [
  'admin', 'api', 'www', 'super-admin', 'dashboard',
  'login', 'auth', 'health', 'app', 'mail', 'smtp',
  'ftp', 'dev', 'stage', 'staging', 'test', 'demo',
];

export class UpdateSlugDto {
  @ApiProperty({
    description: 'Novo slug — lowercase, letras, números e hífen. Ex: bar-do-ze',
    example: 'bar-do-ze-123',
  })
  @IsString()
  @MinLength(3)
  @MaxLength(100)
  @Matches(/^[a-z0-9][a-z0-9-]{1,98}[a-z0-9]$/, {
    message: 'Slug deve conter apenas letras minúsculas, números e hífens, sem começar ou terminar com hífen.',
  })
  slug: string;
}

export { RESERVED_SLUGS };
