import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

const PUBLIC_STATUSES = ['investigating', 'identified', 'monitoring', 'resolved'] as const;
export type PublicIncidentStatus = typeof PUBLIC_STATUSES[number];

export class PublishIncidentDto {
  @IsBoolean()
  isPublic: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(255, { message: 'O título público não pode ultrapassar 255 caracteres.' })
  publicTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000, { message: 'A mensagem pública não pode ultrapassar 2000 caracteres.' })
  publicMessage?: string;

  @IsOptional()
  @IsIn(PUBLIC_STATUSES, { message: 'Status público inválido.' })
  publicStatus?: PublicIncidentStatus;
}
