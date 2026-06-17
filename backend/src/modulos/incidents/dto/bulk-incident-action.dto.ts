import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class BulkIncidentActionDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Selecione pelo menos um incidente.' })
  @ArrayMaxSize(100, {
    message: 'A ação em massa permite no máximo 100 incidentes por vez.',
  })
  @IsUUID('4', {
    each: true,
    message: 'Um ou mais incidentes selecionados são inválidos.',
  })
  ids: string[];

  @IsOptional()
  @IsString()
  @MaxLength(2000, {
    message: 'O motivo não pode ultrapassar 2000 caracteres.',
  })
  reason?: string;
}
