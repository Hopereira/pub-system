import {
  Injectable,
  Logger,
  ForbiddenException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { COOKIE_CONSENT_VERSION } from './dto/record-cookie-consent.dto';
import { withTenantRlsTransaction } from '../../common/tenant/tenant-rls-unit-of-work';
import { isValidTenantId } from '../../common/tenant/tenant.types';

export interface SaveLegalAcceptanceDto {
  tenantId: string | null;
  userId: string | null;
  userEmail: string | null;
  documentType: string;
  documentVersion: string;
  acceptedAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
  source: string;
}

export interface CreatePrivacyRequestDto {
  requestType: string;
  name: string;
  email: string;
  tenantId?: string | null;
  message?: string;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface PrivacyRequestResult {
  id: string;
  protocol: string;
  status: string;
  createdAt: Date;
}

export interface AuthenticatedLegalAcceptanceInput {
  tenantId: string;
  userId: string;
  userEmail: string | null;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface RecordCookieConsentInput {
  tenantId: string;
  userId: string;
  essential: true;
  functional: boolean;
  analytics: boolean;
  marketing: boolean;
  consentVersion: string;
  ipAddress: string | null;
}

@Injectable()
export class LegalService {
  private readonly logger = new Logger(LegalService.name);

  private readonly VALID_REQUEST_TYPES = [
    'access',
    'correction',
    'deletion',
    'portability',
    'anonymization',
    'consent_revocation',
    'other',
  ];

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
  ) {}

  async saveLegalAcceptance(dto: SaveLegalAcceptanceDto): Promise<void> {
    const legalAcceptanceEnabled =
      this.configService.get<string>('LEGAL_ACCEPTANCE_V2_ENABLED') === 'true';

    if (!legalAcceptanceEnabled) {
      this.logger.debug(
        `LEGAL_ACCEPTANCE_V2_ENABLED=false — aceite não salvo (feature flag off)`,
      );
      return;
    }

    try {
      const tenantId = dto.tenantId;
      if (!isValidTenantId(tenantId)) {
        throw new ForbiddenException('O aceite legal exige um tenant válido.');
      }

      await withTenantRlsTransaction(this.dataSource, tenantId, async (manager) => {
        const docRow = await manager.query(
          `SELECT id FROM legal_documents WHERE type = $1 AND is_active = true ORDER BY effective_date DESC LIMIT 1`,
          [dto.documentType],
        );

        const documentId = docRow?.[0]?.id ?? null;

        await manager.query(
          `INSERT INTO legal_acceptances
            (tenant_id, user_id, user_email, document_id, document_type, document_version, accepted_at, ip_address, user_agent, source)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            tenantId,
            dto.userId,
            dto.userEmail,
            documentId,
            dto.documentType,
            dto.documentVersion,
            dto.acceptedAt,
            dto.ipAddress,
            dto.userAgent,
            dto.source,
          ],
        );
      });
      this.logger.log(
        `✅ Aceite salvo: ${dto.documentType} v${dto.documentVersion} — tenant=${dto.tenantId} user=${dto.userId}`,
      );
    } catch (error: any) {
      this.logger.error(
        `❌ Falha ao salvar aceite legal (${dto.documentType}): ${error.message}`,
        error.stack,
      );
    }
  }

  async getLatestAcceptances(userId: string, tenantId: string) {
    if (!isValidTenantId(tenantId) || !userId) {
      throw new ForbiddenException('O aceite legal exige usuário e tenant autenticados.');
    }

    const rows = await withTenantRlsTransaction(this.dataSource, tenantId, (manager) =>
      manager.query(
        `SELECT DISTINCT ON (document_type)
           document_type, document_version, accepted_at
         FROM legal_acceptances
         WHERE user_id = $1 AND tenant_id = $2
         ORDER BY document_type, accepted_at DESC, id DESC`,
        [userId, tenantId],
      ),
    );

    return Object.fromEntries(
      rows.map((row: { document_type: string; document_version: string; accepted_at: Date }) => [
        row.document_type,
        { version: row.document_version, acceptedAt: row.accepted_at },
      ]),
    );
  }

  /**
   * Appends the authenticated account's cookie preference record.
   * The current access-token contract has no sid claim, so session_id is
   * deliberately NULL and this record has account-level scope.
   */
  async recordCookieConsent(input: RecordCookieConsentInput) {
    if (input.consentVersion !== COOKIE_CONSENT_VERSION) {
      throw new BadRequestException('Versão de consentimento de cookies não suportada.');
    }
    if (
      input.essential !== true
      || typeof input.functional !== 'boolean'
      || typeof input.analytics !== 'boolean'
      || typeof input.marketing !== 'boolean'
    ) {
      throw new BadRequestException('As preferências de cookies são inválidas.');
    }
    if (!isValidTenantId(input.tenantId) || !input.userId) {
      throw new ForbiddenException('O consentimento exige usuário e tenant autenticados.');
    }

    return withTenantRlsTransaction(this.dataSource, input.tenantId, async (manager) => {
      const [record] = await manager.query(
        `INSERT INTO cookie_preferences
          (tenant_id, user_id, session_id, essential, functional, analytics, marketing,
           consent_version, ip_address)
         VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8)
         RETURNING id, tenant_id, user_id, session_id, essential, functional, analytics,
                   marketing, consent_version, created_at`,
        [
          input.tenantId,
          input.userId,
          input.essential,
          input.functional,
          input.analytics,
          input.marketing,
          input.consentVersion,
          input.ipAddress,
        ],
      );

      return record;
    });
  }

  async getLatestCookieConsent(input: { tenantId: string; userId: string }) {
    if (!isValidTenantId(input.tenantId) || !input.userId) {
      throw new ForbiddenException('O consentimento exige usuário e tenant autenticados.');
    }

    return withTenantRlsTransaction(this.dataSource, input.tenantId, async (manager) => {
      const [record] = await manager.query(
        `SELECT id, tenant_id, user_id, session_id, essential, functional, analytics,
                marketing, consent_version, created_at
         FROM cookie_preferences
         WHERE tenant_id = $1 AND user_id = $2 AND session_id IS NULL
         ORDER BY created_at DESC, id DESC
         LIMIT 1`,
        [input.tenantId, input.userId],
      );

      return record ?? null;
    });
  }

  /**
   * Persists the authenticated user's acceptance of the current Terms and
   * Privacy versions atomically. Versions and document IDs come from the
   * active database records; clients cannot submit or spoof them.
   */
  async acceptCurrentDocuments(input: AuthenticatedLegalAcceptanceInput) {
    if (this.configService.get<string>('LEGAL_ACCEPTANCE_V2_ENABLED') !== 'true') {
      throw new ForbiddenException('O registro de aceite legal está desabilitado.');
    }
    if (!isValidTenantId(input.tenantId) || !input.userId) {
      throw new ForbiddenException('O aceite exige usuário e tenant autenticados.');
    }

    return withTenantRlsTransaction(this.dataSource, input.tenantId, async (manager) => {
      const documents = await manager.query(
        `SELECT DISTINCT ON (type) id, type, version
         FROM legal_documents
         WHERE is_active = true AND type = ANY($1::varchar[])
         ORDER BY type, effective_date DESC, created_at DESC, id DESC`,
        [['TERMS_OF_USE', 'PRIVACY_POLICY']],
      );
      const byType = new Map<string, { id: string; type: string; version: string }>();
      for (const document of documents as { id: string; type: string; version: string }[]) {
        byType.set(document.type, document);
      }
      const requiredTypes = ['TERMS_OF_USE', 'PRIVACY_POLICY'];
      if (requiredTypes.some((type) => !byType.has(type))) {
        throw new ConflictException('As versões legais vigentes não estão disponíveis.');
      }

      const acceptedAt = new Date();
      for (const documentType of requiredTypes) {
        const document = byType.get(documentType)!;
        await manager.query(
          `INSERT INTO legal_acceptances
            (tenant_id, user_id, user_email, document_id, document_type, document_version,
             accepted_at, ip_address, user_agent, source)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'authenticated_reaccept')`,
          [
            input.tenantId,
            input.userId,
            input.userEmail,
            document.id,
            documentType,
            document.version,
            acceptedAt,
            input.ipAddress,
            input.userAgent,
          ],
        );
      }

      return {
        acceptedAt,
        termsVersion: byType.get('TERMS_OF_USE')!.version,
        privacyVersion: byType.get('PRIVACY_POLICY')!.version,
      };
    });
  }

  async createPrivacyRequest(
    dto: CreatePrivacyRequestDto,
  ): Promise<PrivacyRequestResult> {
    if (!this.VALID_REQUEST_TYPES.includes(dto.requestType)) {
      throw new ForbiddenException(
        `Tipo de solicitação inválido: ${dto.requestType}`,
      );
    }

    const protocol = this.generateProtocol();

    const result = await this.dataSource.query(
      `INSERT INTO privacy_requests
        (protocol, requester_name, requester_email, request_type, description, status, tenant_id, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5, 'PENDING', $6, $7, $8)
       RETURNING id, protocol, status, created_at`,
      [
        protocol,
        dto.name.trim().substring(0, 255),
        dto.email.trim().toLowerCase().substring(0, 255),
        dto.requestType,
        dto.message ? dto.message.trim().substring(0, 2000) : null,
        dto.tenantId ?? null,
        dto.ipAddress,
        dto.userAgent,
      ],
    );

    const row = result[0];
    this.logger.log(
      `✅ Privacy request criada: ${protocol} (${dto.requestType}) — ${dto.email}`,
    );

    return {
      id: row.id,
      protocol: row.protocol,
      status: row.status,
      createdAt: row.created_at,
    };
  }

  async listPrivacyRequests(
    page: number,
    limit: number,
    tenantId?: string,
  ): Promise<{ data: any[]; total: number }> {
    const offset = (page - 1) * limit;
    const params: any[] = [limit, offset];
    let whereClause = '';

    if (tenantId) {
      whereClause = `WHERE tenant_id = $3`;
      params.push(tenantId);
    }

    const [rows, countRows] = await Promise.all([
      this.dataSource.query(
        `SELECT id, protocol, requester_name, requester_email, request_type, status, tenant_id, created_at, updated_at
         FROM privacy_requests
         ${whereClause}
         ORDER BY created_at DESC
         LIMIT $1 OFFSET $2`,
        params,
      ),
      this.dataSource.query(
        `SELECT COUNT(*) as total FROM privacy_requests ${whereClause}`,
        tenantId ? [tenantId] : [],
      ),
    ]);

    return {
      data: rows,
      total: parseInt(countRows[0]?.total ?? '0', 10),
    };
  }

  async updatePrivacyRequestStatus(
    id: string,
    status: string,
    tenantId?: string,
  ): Promise<void> {
    const VALID_STATUSES = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'REJECTED'];
    if (!VALID_STATUSES.includes(status)) {
      throw new ForbiddenException(`Status inválido: ${status}`);
    }

    const params: any[] = [status, id];
    let tenantClause = '';

    if (tenantId) {
      tenantClause = `AND tenant_id = $3`;
      params.push(tenantId);
    }

    await this.dataSource.query(
      `UPDATE privacy_requests
       SET status = $1, updated_at = now()
       WHERE id = $2 ${tenantClause}`,
      params,
    );
  }

  private generateProtocol(): string {
    const ts = Date.now().toString(36).toUpperCase();
    const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
    return `LGPD-${ts}-${rand}`;
  }
}

