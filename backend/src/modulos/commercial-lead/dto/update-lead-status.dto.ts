import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { CommercialLeadStatus } from '../entities/commercial-lead.entity';

export class UpdateLeadStatusDto {
  @IsOptional()
  @IsEnum(CommercialLeadStatus, { message: 'Status de lead inválido.' })
  status?: CommercialLeadStatus;

  @IsOptional()
  @IsString()
  @MaxLength(5000, { message: 'A nota não pode ultrapassar 5000 caracteres.' })
  notes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'O motivo não pode ultrapassar 500 caracteres.' })
  lostReason?: string;
}
