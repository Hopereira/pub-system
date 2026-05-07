// Caminho: backend/src/modulos/pagina-evento/dto/create-pagina-evento.dto.ts

import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength, IsOptional, IsHexColor, IsInt, Min, Max, Matches } from 'class-validator';

export class CreatePaginaEventoDto {
  @ApiProperty({
    description: 'O título principal da página do evento.',
    example: 'Festa de Lançamento da Cerveja IPA',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  titulo: string;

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
