import {
  Controller,
  Post,
  Body,
  Get,
  Query,
  Param,
  Logger,
  NotFoundException,
  Req,
  BadRequestException,
} from '@nestjs/common';
import { Request } from 'express';
import { ApiTags, ApiOperation, ApiResponse, ApiQuery, ApiParam } from '@nestjs/swagger';
import {
  IsString,
  IsEmail,
  MinLength,
  IsOptional,
  Matches,
  IsEnum,
  MaxLength,
  IsBoolean,
  IsISO8601,
} from 'class-validator';
import { IsCnpj, IsBrazilianPhone } from '../../../common/validators/pii.decorators';
import { CommercialLeadService } from '../../../modulos/commercial-lead/commercial-lead.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TenantProvisioningService } from '../services/tenant-provisioning.service';
import { SkipTenantGuard } from '../guards/tenant.guard';
import { Tenant, TenantPlano } from '../entities/tenant.entity';
import { ConfigService } from '@nestjs/config';
import { LegalService } from '../../../modulos/legal/legal.service';
import { LegalVersionsHelper } from '../../../modulos/legal/legal-versions.helper';

/**
 * DTO para registro público de novo pub
 */
export class PublicRegistrationDto {
  @IsString()
  @MinLength(3)
  nomeEstabelecimento: string;

  @IsString()
  @Matches(/^[a-z][a-z0-9-]{2,49}$/, {
    message: 'Slug deve conter apenas letras minúsculas, números e hífens, começar com letra e ter 3-50 caracteres',
  })
  @IsOptional()
  slug?: string;

  @IsString()
  @MinLength(3)
  nomeAdmin: string;

  @IsEmail()
  emailAdmin: string;

  @IsString()
  @MinLength(6)
  senhaAdmin: string;

  @IsString()
  @IsOptional()
  @IsBrazilianPhone({ message: 'Informe um celular com DDD para contato (ex: 11987654321).' })
  telefone?: string;

  @IsString()
  @IsOptional()
  @IsCnpj({ message: 'O CNPJ informado não parece estar correto. Confira os números e tente novamente.' })
  cnpj?: string;

  @IsEnum(TenantPlano)
  @IsOptional()
  plano?: TenantPlano;

  @IsString()
  @IsOptional()
  razaoSocial?: string;

  // Endereço detalhado (V2)
  @IsString()
  @IsOptional()
  cep?: string;

  @IsString()
  @IsOptional()
  rua?: string;

  @IsString()
  @IsOptional()
  numero?: string;

  @IsString()
  @IsOptional()
  complemento?: string;

  @IsString()
  @IsOptional()
  bairro?: string;

  @IsString()
  @IsOptional()
  cidade?: string;

  @IsString()
  @IsOptional()
  @MaxLength(2)
  estado?: string;

  @IsString()
  @IsOptional()
  endereco?: string;

  // Aceite jurídico LGPD (controlado por feature flag LEGAL_ACCEPTANCE_V2_ENABLED)
  @IsBoolean()
  @IsOptional()
  acceptedTerms?: boolean;

  @IsBoolean()
  @IsOptional()
  acceptedPrivacy?: boolean;

  @IsString()
  @IsOptional()
  acceptedTermsVersion?: string;

  @IsString()
  @IsOptional()
  acceptedPrivacyVersion?: string;

  @IsISO8601()
  @IsOptional()
  acceptedAt?: string;

  @IsString()
  @IsOptional()
  cookieConsentVersion?: string;

  // Campos comerciais para captura de lead
  @IsString()
  @IsOptional()
  source?: string;

  @IsString()
  @IsOptional()
  campaign?: string;
}

/**
 * PublicRegistrationController - Endpoints públicos para registro de novos pubs
 * 
 * Permite que novos clientes se cadastrem na plataforma sem autenticação.
 * Usa o TenantProvisioningService para criar toda a infraestrutura.
 */
@ApiTags('Registro Público')
@Controller('registro')
@SkipTenantGuard()
export class PublicRegistrationController {
  private readonly logger = new Logger(PublicRegistrationController.name);

  constructor(
    private readonly provisioningService: TenantProvisioningService,
    private readonly legalService: LegalService,
    private readonly legalVersionsHelper: LegalVersionsHelper,
    private readonly configService: ConfigService,
    private readonly leadService: CommercialLeadService,
    @InjectRepository(Tenant)
    private readonly tenantRepository: Repository<Tenant>,
  ) {}

  /**
   * Verifica se um slug está disponível
   */
  @Get('verificar-slug')
  @ApiOperation({ summary: 'Verifica se um slug está disponível' })
  @ApiQuery({ name: 'slug', required: true })
  @ApiResponse({ status: 200, description: 'Resultado da verificação' })
  async verificarSlug(@Query('slug') slug: string) {
    const disponivel = await this.provisioningService.isSlugAvailable(slug);
    
    if (!disponivel) {
      const sugestoes = await this.provisioningService.suggestSlugs(slug);
      return { disponivel: false, sugestoes };
    }
    
    return { disponivel: true };
  }

  /**
   * Gera um slug a partir do nome
   */
  @Get('gerar-slug')
  @ApiOperation({ summary: 'Gera um slug a partir do nome do estabelecimento' })
  @ApiQuery({ name: 'nome', required: true })
  @ApiResponse({ status: 200, description: 'Slug gerado' })
  async gerarSlug(@Query('nome') nome: string) {
    const slug = this.provisioningService.generateSlug(nome);
    const disponivel = await this.provisioningService.isSlugAvailable(slug);
    
    return { 
      slug, 
      disponivel,
      sugestoes: disponivel ? [] : await this.provisioningService.suggestSlugs(slug),
    };
  }

  /**
   * Registra um novo pub na plataforma
   */
  @Post()
  @ApiOperation({ 
    summary: 'Registra um novo pub na plataforma',
    description: 'Cria tenant, empresa, ambientes padrão, mesas e usuário admin em uma única operação.',
  })
  @ApiResponse({ status: 201, description: 'Pub registrado com sucesso' })
  @ApiResponse({ status: 400, description: 'Dados inválidos ou aceite obrigatório faltando' })
  @ApiResponse({ status: 409, description: 'Slug ou email já existe' })
  async registrar(@Body() dto: PublicRegistrationDto, @Req() req: Request) {
    this.logger.log(`📝 Nova solicitação de registro: ${dto.nomeEstabelecimento}`);

    // Validar aceite jurídico quando feature flag ativa
    const legalV2Enabled =
      this.configService.get<string>('LEGAL_ACCEPTANCE_V2_ENABLED') === 'true';

    if (legalV2Enabled) {
      if (!dto.acceptedTerms || !dto.acceptedPrivacy) {
        throw new BadRequestException(
          'É necessário aceitar os Termos de Uso e a Política de Privacidade para continuar.',
        );
      }

      const currentVersions = await this.legalVersionsHelper.getCurrentLegalVersions();
      if (
        currentVersions.source !== 'database'
        || dto.acceptedTermsVersion !== currentVersions.termsVersion
        || dto.acceptedPrivacyVersion !== currentVersions.privacyVersion
      ) {
        throw new BadRequestException(
          'As versões dos documentos legais mudaram. Atualize a página e aceite novamente as versões vigentes.',
        );
      }
    }

    // Gerar slug se não fornecido
    const slug = dto.slug || this.provisioningService.generateSlug(dto.nomeEstabelecimento);

    // Montar endereço completo se campos V2 fornecidos
    let endereco = dto.endereco;
    if (!endereco && dto.rua) {
      const parts = [dto.rua];
      if (dto.numero) parts[0] += `, ${dto.numero}`;
      if (dto.complemento) parts.push(dto.complemento);
      if (dto.bairro) parts.push(dto.bairro);
      if (dto.cidade) parts.push(dto.cidade);
      if (dto.estado) parts.push(dto.estado);
      if (dto.cep) parts.push(`CEP: ${dto.cep}`);
      endereco = parts.join(' - ');
    }

    // Capturar IP e user-agent para auditoria
    const ipAddress =
      (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ??
      req.ip ??
      null;
    const userAgent = (req.headers['user-agent'] as string) ?? null;

    // Provisionar tenant completo
    const result = await this.provisioningService.provisionTenant({
      nome: dto.nomeEstabelecimento,
      slug,
      cnpj: dto.cnpj,
      plano: dto.plano,
      nomeFantasia: dto.nomeEstabelecimento,
      razaoSocial: dto.razaoSocial,
      telefone: dto.telefone,
      email: dto.emailAdmin,
      endereco,
      cep: dto.cep,
      rua: dto.rua,
      numero: dto.numero,
      complemento: dto.complemento,
      bairro: dto.bairro,
      cidade: dto.cidade,
      estado: dto.estado,
      adminNome: dto.nomeAdmin,
      adminEmail: dto.emailAdmin,
      adminSenha: dto.senhaAdmin,
    });

    this.logger.log(`✅ Pub registrado com sucesso: ${slug}`);

    // Criar lead comercial (pós-commit, não bloqueia cadastro)
    try {
      await this.leadService.createFromProvisioning({
        tenantId: result.tenant.id,
        responsibleName: dto.nomeAdmin,
        businessName: dto.nomeEstabelecimento,
        email: dto.emailAdmin,
        phone: dto.telefone ?? '',
        document: dto.cnpj,
        city: dto.cidade,
        state: dto.estado,
        planInterest: dto.plano,
        source: dto.source,
        lgpdConsent: !!(dto.acceptedTerms || dto.acceptedPrivacy),
        lgpdConsentVersion: dto.acceptedTermsVersion ?? dto.acceptedPrivacyVersion,
      });
    } catch (leadError: any) {
      this.logger.warn(`⚠️ Falha ao criar lead comercial (não bloqueia): ${leadError.message}`);
    }

    // Persistir aceites jurídicos (pós-commit, não bloqueia cadastro)
    if (dto.acceptedTerms) {
      await this.legalService.saveLegalAcceptance({
        tenantId: result.tenant.id,
        userId: result.admin.id,
        userEmail: dto.emailAdmin,
        documentType: 'TERMS_OF_USE',
        documentVersion: dto.acceptedTermsVersion ?? '1.0',
        acceptedAt: dto.acceptedAt ? new Date(dto.acceptedAt) : new Date(),
        ipAddress,
        userAgent,
        source: 'public_registration',
      });
    }

    if (dto.acceptedPrivacy) {
      await this.legalService.saveLegalAcceptance({
        tenantId: result.tenant.id,
        userId: result.admin.id,
        userEmail: dto.emailAdmin,
        documentType: 'PRIVACY_POLICY',
        documentVersion: dto.acceptedPrivacyVersion ?? '1.0',
        acceptedAt: dto.acceptedAt ? new Date(dto.acceptedAt) : new Date(),
        ipAddress,
        userAgent,
        source: 'public_registration',
      });
    }

    // Retornar dados relevantes (sem expor senha)
    return {
      success: true,
      message: 'Pub registrado com sucesso! Você já pode fazer login.',
      dados: {
        slug: result.tenant.slug,
        urlAcesso: `https://${result.tenant.slug}.pubsystem.com.br`,
        urlLogin: `https://${result.tenant.slug}.pubsystem.com.br`,
        email: result.credenciais.email,
        plano: result.tenant.plano,
        ambientesCriados: result.ambientes.map(a => a.nome),
        mesasCriadas: result.mesas.length,
        emailStatus: result.emailStatus,
      },
    };
  }

  /**
   * Busca informações públicas de um tenant pelo slug
   */
  @Get('tenant/:slug')
  @ApiOperation({ summary: 'Busca informações públicas de um tenant pelo slug' })
  @ApiParam({ name: 'slug', description: 'Slug do estabelecimento' })
  @ApiResponse({ status: 200, description: 'Tenant encontrado' })
  @ApiResponse({ status: 404, description: 'Tenant não encontrado' })
  async getTenantBySlug(@Param('slug') slug: string) {
    const tenant = await this.tenantRepository.findOne({
      where: { slug },
      select: ['id', 'nome', 'slug', 'status', 'plano'],
    });

    if (!tenant) {
      throw new NotFoundException(`Estabelecimento "${slug}" não encontrado`);
    }

    return {
      id: tenant.id,
      nome: tenant.nome,
      slug: tenant.slug,
      status: tenant.status,
      plano: tenant.plano,
    };
  }
}

