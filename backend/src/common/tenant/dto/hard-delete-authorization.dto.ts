import { IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export const HARD_DELETE_AUTHORIZATION_CONFIRM_TEXT = 'AUTORIZAR HARD DELETE';
export const HARD_DELETE_AUTHORIZATION_DEFAULT_MINUTES = 15;
export const HARD_DELETE_AUTHORIZATION_MIN_MINUTES = 5;
export const HARD_DELETE_AUTHORIZATION_MAX_MINUTES = 60;

export class AuthorizeHardDeleteDto {
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason: string;

  @IsString()
  confirmationToken: string;

  @IsString()
  confirmText: string;

  @IsOptional()
  @IsInt()
  @Min(HARD_DELETE_AUTHORIZATION_MIN_MINUTES)
  @Max(HARD_DELETE_AUTHORIZATION_MAX_MINUTES)
  expiresInMinutes?: number;
}

export class RevokeHardDeleteAuthorizationDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
