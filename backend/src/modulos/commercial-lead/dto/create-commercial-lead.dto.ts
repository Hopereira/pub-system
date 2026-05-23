import { IsString, IsEmail, IsOptional, IsEnum, IsBoolean, IsNotEmpty } from 'class-validator';
import { IsBrazilianPhone, IsCpfOrCnpj } from '../../../common/validators/pii.decorators';
import { LeadPlanInterest } from '../entities/commercial-lead.entity';

export class CreateCommercialLeadDto {
  @IsNotEmpty({ message: 'Informe seu nome para continuarmos.' })
  @IsString()
  responsibleName: string;

  @IsNotEmpty({ message: 'Informe o nome do estabelecimento.' })
  @IsString()
  businessName: string;

  @IsEmail({}, { message: 'Informe um e-mail válido para receber o acesso.' })
  email: string;

  @IsNotEmpty({ message: 'Informe um telefone com DDD para contato.' })
  @IsBrazilianPhone({ message: 'O celular informado não parece estar correto. Use um número com DDD (ex: 11987654321).' })
  phone: string;

  @IsOptional()
  @IsString()
  @IsCpfOrCnpj({ message: 'Informe um CPF com 11 números ou um CNPJ com 14 números.' })
  document?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  state?: string;

  @IsOptional()
  @IsEnum(LeadPlanInterest, { message: 'Escolha o plano que você tem interesse.' })
  planInterest?: LeadPlanInterest;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsString()
  campaign?: string;

  @IsBoolean({ message: 'Você precisa aceitar os termos de privacidade para continuar.' })
  lgpdConsent: boolean;

  @IsOptional()
  @IsString()
  lgpdConsentVersion?: string;
}
