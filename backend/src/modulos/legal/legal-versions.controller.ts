import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { SkipTenantGuard } from '../../common/tenant/guards/tenant.guard';
import { Public } from '../../auth/decorators/public.decorator';
import { LegalVersionsHelper } from './legal-versions.helper';

/**
 * Endpoint público para versões vigentes dos documentos legais.
 * Usado pelo frontend para:
 *   - saber qual versão registrar no aceite (onboarding, banner de reaceite)
 *   - implementar LEGAL_FORCE_REACCEPT no lado do cliente
 */
@ApiTags('LGPD — Documentos Legais')
@Controller('legal')
@Public()
@SkipTenantGuard()
export class LegalVersionsController {
  constructor(private readonly legalVersionsHelper: LegalVersionsHelper) {}

  @Get('current-versions')
  @ApiOperation({
    summary: 'Retorna versões vigentes dos documentos legais',
    description:
      'Endpoint público que retorna as versões ativas de Termos de Uso, ' +
      'Política de Privacidade e Política de Cookies. ' +
      'Usado pelo frontend para registrar aceites versionados.',
  })
  @ApiResponse({
    status: 200,
    description: 'Versões dos documentos legais vigentes',
    schema: {
      example: {
        termsVersion: '1.0',
        privacyVersion: '1.0',
        cookieVersion: '1.0',
        forceReaccept: false,
        requiredTermsVersion: '1.0',
        requiredPrivacyVersion: '1.0',
        fetchedAt: '2026-05-09T00:00:00.000Z',
      },
    },
  })
  async getCurrentVersions() {
    const [versions, forceConfig] = await Promise.all([
      this.legalVersionsHelper.getCurrentLegalVersions(),
      this.legalVersionsHelper.getForceReacceptConfig(),
    ]);

    return {
      termsVersion: versions.termsVersion,
      privacyVersion: versions.privacyVersion,
      cookieVersion: versions.cookieVersion,
      forceReaccept: forceConfig.enabled,
      requiredTermsVersion: forceConfig.requiredTermsVersion,
      requiredPrivacyVersion: forceConfig.requiredPrivacyVersion,
      fetchedAt: versions.fetchedAt,
    };
  }
}
