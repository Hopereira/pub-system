import {
  Controller,
  Post,
  Body,
  Req,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { Request } from 'express';
import { Throttle } from '@nestjs/throttler';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { SkipTenantGuard } from '../../common/tenant/guards/tenant.guard';
import { LegalService } from './legal.service';
import { CreatePrivacyRequestDto } from './dto/create-privacy-request.dto';

@ApiTags('LGPD — Privacidade')
@Controller('privacy-requests')
@SkipTenantGuard()
export class PrivacyRequestController {
  constructor(private readonly legalService: LegalService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @ApiOperation({
    summary: 'Cria solicitação de privacidade (LGPD Art. 18)',
    description:
      'Endpoint público para titulares exercerem seus direitos de privacidade. Rate limit: 5 req/min por IP.',
  })
  @ApiResponse({ status: 201, description: 'Solicitação registrada com protocolo' })
  @ApiResponse({ status: 400, description: 'Dados inválidos' })
  @ApiResponse({ status: 429, description: 'Muitas tentativas — aguarde e tente novamente' })
  async create(
    @Body() dto: CreatePrivacyRequestDto,
    @Req() req: Request,
  ) {
    const ipAddress =
      (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ??
      req.ip ??
      null;
    const userAgent = (req.headers['user-agent'] as string) ?? null;

    const result = await this.legalService.createPrivacyRequest({
      requestType: dto.requestType,
      name: dto.name,
      email: dto.email,
      tenantId: dto.tenantId ?? null,
      message: dto.message,
      ipAddress,
      userAgent,
    });

    return {
      success: true,
      protocol: result.protocol,
      status: result.status,
      message:
        'Sua solicitação foi registrada. Responderemos em até 15 dias úteis conforme a LGPD.',
      createdAt: result.createdAt,
    };
  }
}
