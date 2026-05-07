// Caminho: backend/src/modulos/pagina-evento/dto/update-pagina-evento.dto.ts

import { PartialType, ApiProperty } from '@nestjs/swagger';
import { CreatePaginaEventoDto } from './create-pagina-evento.dto';
import { IsBoolean, IsOptional, IsHexColor, IsInt, Min, Max, IsString, MaxLength, Matches } from 'class-validator';

export class UpdatePaginaEventoDto extends PartialType(CreatePaginaEventoDto) {
  // Campo ativa já existe no CreatePaginaEventoDto via PartialType,
  // mas mantemos aqui para compatibilidade e documentação Swagger
  @ApiProperty({
    description: 'Define se a página de evento está ativa ou não.',
    example: false,
    required: false,
  })
  @IsBoolean()
  @IsOptional()
  ativa?: boolean;

  // Campos de tema - explicitamente declarados para garantir compatibilidade
  @ApiProperty({
    description: 'Cor primária da landing page (formato hex)',
    example: '#7c3aed',
    required: false,
  })
  @IsOptional()
  @IsHexColor()
  corPrimaria?: string;

  @ApiProperty({
    description: 'Fonte da landing page',
    example: 'Inter',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Matches(/^[a-zA-Z0-9\- ]+$/, { message: 'Fonte contém caracteres inválidos' })
  fonte?: string;

  @ApiProperty({
    description: 'Tamanho da fonte do título (px)',
    example: 24,
    required: false,
  })
  @IsOptional()
  @IsInt()
  @Min(12)
  @Max(72)
  tamanhoFonte?: number;
}
