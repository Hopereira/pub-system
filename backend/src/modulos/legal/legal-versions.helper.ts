import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';

export interface LegalVersions {
  termsVersion: string;
  privacyVersion: string;
  cookieVersion: string;
  fetchedAt: string;
  source: 'database' | 'fallback';
}

export interface LegalForceReacceptConfig {
  enabled: boolean;
  requiredTermsVersion: string;
  requiredPrivacyVersion: string;
}

/**
 * Helper central para versões dos documentos legais vigentes.
 *
 * Consulta a tabela legal_documents (documento ativo mais recente por tipo).
 * Se a consulta falhar ou a tabela não existir, usa versões de fallback (1.0).
 *
 * Regra: NUNCA lança exceção — sempre retorna versões válidas com indicação de source.
 */
@Injectable()
export class LegalVersionsHelper {
  private readonly logger = new Logger(LegalVersionsHelper.name);

  private static readonly FALLBACK_VERSIONS: LegalVersions = {
    termsVersion: '1.0',
    privacyVersion: '1.0',
    cookieVersion: '1.0',
    fetchedAt: new Date().toISOString(),
    source: 'fallback',
  };

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Retorna as versões vigentes dos documentos legais.
   * Consulta o banco; em caso de erro usa fallback '1.0'.
   */
  async getCurrentLegalVersions(): Promise<LegalVersions> {
    try {
      const rows = await this.dataSource.query<
        { type: string; version: string }[]
      >(
        `SELECT type, version
         FROM legal_documents
         WHERE is_active = true
         ORDER BY effective_date DESC`,
      );

      const byType = (type: string) =>
        rows.find((r) => r.type === type)?.version ?? '1.0';

      return {
        termsVersion: byType('TERMS_OF_USE'),
        privacyVersion: byType('PRIVACY_POLICY'),
        cookieVersion: byType('COOKIE_POLICY'),
        fetchedAt: new Date().toISOString(),
        source: 'database',
      };
    } catch (err: any) {
      this.logger.warn(
        `⚠️ LegalVersionsHelper: falha ao consultar legal_documents — usando fallback 1.0. ${err.message}`,
      );
      return { ...LegalVersionsHelper.FALLBACK_VERSIONS, fetchedAt: new Date().toISOString() };
    }
  }

  /**
   * Retorna a configuração da feature flag LEGAL_FORCE_REACCEPT.
   *
   * LEGAL_FORCE_REACCEPT=false (default seguro)
   *   → nenhum usuário é forçado a reaceitar
   *
   * LEGAL_FORCE_REACCEPT=true
   *   → frontend deve checar se o usuário aceitou as versões vigentes.
   *   → login NÃO é bloqueado pelo backend — só frontend exibe banner.
   *
   * LEGAL_FORCE_REACCEPT_TERMS_VERSION / LEGAL_FORCE_REACCEPT_PRIVACY_VERSION
   *   → versões mínimas exigidas (default: versões atuais do banco)
   */
  async getForceReacceptConfig(): Promise<LegalForceReacceptConfig> {
    const enabled =
      this.configService.get<string>('LEGAL_FORCE_REACCEPT', 'false') === 'true'
      && this.configService.get<string>('LEGAL_ACCEPTANCE_V2_ENABLED', 'false') === 'true';

    if (!enabled) {
      return {
        enabled: false,
        requiredTermsVersion: '1.0',
        requiredPrivacyVersion: '1.0',
      };
    }

    const versions = await this.getCurrentLegalVersions();

    return {
      enabled: true,
      requiredTermsVersion:
        this.configService.get<string>('LEGAL_FORCE_REACCEPT_TERMS_VERSION') ??
        versions.termsVersion,
      requiredPrivacyVersion:
        this.configService.get<string>('LEGAL_FORCE_REACCEPT_PRIVACY_VERSION') ??
        versions.privacyVersion,
    };
  }
}

