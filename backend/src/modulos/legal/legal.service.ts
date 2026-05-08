import {
  Injectable,
  Logger,
  ForbiddenException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';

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
      const docRow = await this.dataSource.query(
        `SELECT id FROM legal_documents WHERE type = $1 AND is_active = true ORDER BY effective_date DESC LIMIT 1`,
        [dto.documentType],
      );

      const documentId = docRow?.[0]?.id ?? null;

      await this.dataSource.query(
        `INSERT INTO legal_acceptances
          (tenant_id, user_id, user_email, document_id, document_type, document_version, accepted_at, ip_address, user_agent, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          dto.tenantId,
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
