import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { EmpresaService } from './empresa.service';
import { CreateEmpresaDto } from './dto/create-empresa.dto';
import { UpdateEmpresaDto } from './dto/update-empresa.dto';
import { UpdateSlugDto } from './dto/update-slug.dto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { FeatureGuard, RequireFeature } from '../../common/tenant';
import { Feature } from '../../common/tenant/services/plan-features.service';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';

@ApiTags('Empresa')
@ApiBearerAuth()
@Controller('empresa') // A rota base é no singular
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Cargo.ADMIN) // Protege todas as rotas para apenas ADMIN
export class EmpresaController {
  constructor(private readonly empresaService: EmpresaService) {}

  // POST /empresa
  @Post()
  @ApiOperation({ summary: 'Cria os dados da empresa' })
  @ApiResponse({ status: 201, description: 'Empresa criada com sucesso.' })
  @ApiResponse({
    status: 403,
    description: 'Acesso negado. Apenas Administradores.',
  })
  create(@Body() createEmpresaDto: CreateEmpresaDto) {
    return this.empresaService.create(createEmpresaDto);
  }

  // GET /empresa
  @Get()
  @ApiOperation({ summary: 'Busca os dados da empresa cadastrada' })
  @ApiResponse({
    status: 200,
    description: 'Dados da empresa retornados com sucesso.',
  })
  @ApiResponse({ status: 404, description: 'Empresa não encontrada.' })
  findOne() {
    return this.empresaService.findOne();
  }

  // GET /empresa/slug  — static, deve vir ANTES de :id
  @Get('slug')
  @ApiOperation({ summary: 'Retorna slug atual e URL pública do tenant' })
  @ApiResponse({ status: 200, description: 'Slug e URL pública.' })
  @ApiResponse({ status: 404, description: 'Empresa não encontrada.' })
  getSlug() {
    return this.empresaService.getSlug();
  }

  // PATCH /empresa/slug  — static, deve vir ANTES de :id
  @Patch('slug')
  @UseGuards(FeatureGuard)
  @RequireFeature(Feature.SLUG_URL)
  @ApiOperation({ summary: 'Atualiza o slug da empresa com validação' })
  @ApiResponse({ status: 200, description: 'Slug atualizado.' })
  @ApiResponse({ status: 400, description: 'Slug inválido ou reservado.' })
  @ApiResponse({ status: 409, description: 'Slug já em uso.' })
  @ApiResponse({ status: 403, description: 'Feature slug_url não disponível no plano atual.' })
  updateSlug(@Body() dto: UpdateSlugDto, @CurrentUser() user: { id?: string }) {
    return this.empresaService.updateSlug(dto, { id: user?.id });
  }

  // PATCH /empresa/:id  — dynamic, sempre depois das rotas estáticas
  @Patch(':id')
  @ApiOperation({ summary: 'Atualiza os dados da empresa' })
  @ApiResponse({ status: 200, description: 'Empresa atualizada com sucesso.' })
  @ApiResponse({ status: 404, description: 'Empresa não encontrada.' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateEmpresaDto: UpdateEmpresaDto,
  ) {
    return this.empresaService.update(id, updateEmpresaDto);
  }
}
