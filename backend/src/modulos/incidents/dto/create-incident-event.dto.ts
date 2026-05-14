import { IsString, IsOptional, MaxLength } from 'class-validator';

export class CreateIncidentEventDto {
  @IsString()
  @MaxLength(50)
  type: string;

  @IsString()
  message: string;

  @IsOptional()
  metadata?: Record<string, unknown>;
}
