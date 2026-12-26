import {
  Injectable,
  Logger,
  ForbiddenException,
  BadRequestException,
  NotFoundException,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { SupportAttachment } from './entities/support-attachment.entity';
import { SupportTicket } from './entities/support-ticket.entity';
import { SupportTicketComment } from './entities/support-ticket-comment.entity';
import { GcsStorageService } from '../../shared/storage/gcs-storage.service';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';

const ALLOWED_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'text/plain',
];

const BLOCKED_EXTENSIONS = [
  '.exe', '.bat', '.cmd', '.sh', '.js', '.mjs', '.ts',
  '.html', '.htm', '.svg', '.xml', '.zip', '.rar', '.7z',
  '.tar', '.gz', '.ps1', '.vbs', '.jar', '.dll', '.so',
];

const DEFAULT_MAX_FILE_MB = 10;
const DEFAULT_MAX_FILES_PER_TICKET = 5;

export interface AttachmentActor {
  id: string;
  email: string;
  role: string;
  tenantId?: string;
  ip?: string;
  userAgent?: string;
}

export interface AttachmentSafeResponse {
  id: string;
  ticketId: string;
  commentId: string | null;
  originalFileName: string;
  mimeType: string;
  sizeBytes: number;
  status: string;
  createdAt: Date;
}

@Injectable()
export class SupportAttachmentService {
  private readonly logger = new Logger(SupportAttachmentService.name);

  constructor(
    @InjectRepository(SupportAttachment)
    private readonly attachmentRepo: Repository<SupportAttachment>,
    @InjectRepository(SupportTicket)
    private readonly ticketRepo: Repository<SupportTicket>,
    @InjectRepository(SupportTicketComment)
    private readonly commentRepo: Repository<SupportTicketComment>,
    private readonly gcsStorage: GcsStorageService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService,
  ) {}

  // ─── Config helpers ────────────────────────────────────────────────────────

  private isEnabled(): boolean {
    return this.configService.get<string>('SUPPORT_ATTACHMENTS_ENABLED') === 'true';
  }

  private getMaxFileMb(): number {
    return parseInt(
      this.configService.get<string>('SUPPORT_ATTACHMENTS_MAX_FILE_MB') ?? String(DEFAULT_MAX_FILE_MB),
      10,
    );
  }

  private getMaxFilesPerTicket(): number {
    return parseInt(
      this.configService.get<string>('SUPPORT_ATTACHMENTS_MAX_FILES_PER_TICKET') ?? String(DEFAULT_MAX_FILES_PER_TICKET),
      10,
    );
  }

  private getAllowedMimeTypes(): string[] {
    const env = this.configService.get<string>('SUPPORT_ATTACHMENTS_ALLOWED_MIME_TYPES');
    if (env) return env.split(',').map((m) => m.trim());
    return ALLOWED_MIME_TYPES;
  }

  // ─── Validation ────────────────────────────────────────────────────────────

  private sanitizeFileName(original: string): string {
    return original
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/\.{2,}/g, '_')
      .slice(0, 200);
  }

  private hasBlockedExtension(fileName: string): boolean {
    const lower = fileName.toLowerCase();
    return BLOCKED_EXTENSIONS.some((ext) => lower.endsWith(ext));
  }

  private validateFile(file: Express.Multer.File): void {
    const allowed = this.getAllowedMimeTypes();
    if (!allowed.includes(file.mimetype)) {
      throw new BadRequestException(
        `Tipo de arquivo não permitido: ${file.mimetype}. Permitidos: ${allowed.join(', ')}`,
      );
    }
    if (this.hasBlockedExtension(file.originalname)) {
      throw new BadRequestException('Extensão de arquivo não permitida.');
    }
    const maxBytes = this.getMaxFileMb() * 1024 * 1024;
    if (file.size > maxBytes) {
      throw new BadRequestException(
        `Arquivo muito grande. Máximo: ${this.getMaxFileMb()} MB. Recebido: ${(file.size / 1024 / 1024).toFixed(2)} MB`,
      );
    }
    if (file.size === 0) {
      throw new BadRequestException('Arquivo vazio não é permitido.');
    }
  }

  private computeChecksum(buffer: Buffer): string {
    return crypto.createHash('sha256').update(buffer).digest('hex');
  }

  private generateStorageKey(tenantId: string, ticketId: string, storedName: string): string {
    return `tenants/${tenantId}/support/${ticketId}/${storedName}`;
  }

  // ─── Core upload ───────────────────────────────────────────────────────────

  async upload(
    file: Express.Multer.File,
    ticketId: string,
    commentId: string | null,
    actor: AttachmentActor,
  ): Promise<AttachmentSafeResponse> {
    if (!this.isEnabled()) {
      throw new ForbiddenException('Upload de anexos está desabilitado neste ambiente.');
    }

    this.validateFile(file);

    const tenantId = actor.tenantId;

    // 1. Verificar ticket existe e pertence ao tenant correto
    const ticket = await this.ticketRepo.findOne({ where: { id: ticketId } });
    if (!ticket) {
      throw new NotFoundException('Ticket não encontrado.');
    }
    if (actor.role !== 'SUPER_ADMIN' && ticket.tenantId !== tenantId) {
      this.logger.warn(`Tentativa de cross-tenant upload: actor ${actor.id} tentou acessar ticket ${ticketId} do tenant ${ticket.tenantId}`);
      throw new ForbiddenException('Sem permissão para este ticket.');
    }
    const resolvedTenantId = ticket.tenantId ?? tenantId;

    // 2. Verificar comentário pertence ao ticket, se informado
    if (commentId) {
      const comment = await this.commentRepo.findOne({ where: { id: commentId, ticketId } });
      if (!comment) {
        throw new NotFoundException('Comentário não encontrado ou não pertence a este ticket.');
      }
    }

    // 3. Verificar limite por ticket
    const existing = await this.attachmentRepo.count({
      where: { ticketId, tenantId: resolvedTenantId, status: 'active' },
    });
    const maxFiles = this.getMaxFilesPerTicket();
    if (existing >= maxFiles) {
      this.auditService.log({
        action: AuditAction.SUPPORT_ATTACHMENT_UPLOAD_BLOCKED,
        entityName: 'SupportAttachment',
        entityId: ticketId,
        actorId: actor.id,
        funcionarioEmail: actor.email,
        tenantId: resolvedTenantId,
        reason: `Limite de ${maxFiles} arquivos por ticket atingido`,
        severity: 'warning',
        source: 'support-attachment',
        ipAddress: actor.ip,
        userAgent: actor.userAgent,
      }).catch(() => {});
      throw new BadRequestException(
        `Limite de ${maxFiles} arquivos por ticket atingido. Remova alguns para continuar.`,
      );
    }

    // 4. Sanitizar nome e gerar nome único
    const sanitized = this.sanitizeFileName(file.originalname);
    const storedName = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}-${sanitized}`;
    const checksum = this.computeChecksum(file.buffer);
    const storageKey = this.generateStorageKey(resolvedTenantId, ticketId, storedName);

    // 5. Upload para GCS (via método customizado passando storageKey)
    let publicUrl: string;
    try {
      publicUrl = await this.gcsStorage.uploadFileWithKey(file, storageKey, resolvedTenantId);
    } catch (err) {
      this.logger.error(`Falha no upload GCS para ticket ${ticketId}:`, err?.message);
      throw new InternalServerErrorException(
        'Falha ao salvar o arquivo. Tente novamente.',
      );
    }

    // 6. Persistir registro no banco
    let attachment: SupportAttachment;
    try {
      attachment = this.attachmentRepo.create({
        tenantId: resolvedTenantId,
        ticketId,
        commentId,
        uploadedByUserId: actor.id,
        uploadedByRole: actor.role,
        originalFileName: file.originalname.slice(0, 512),
        storedFileName: storedName,
        storageKey,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        checksumSha256: checksum,
        status: 'active',
      });
      attachment = await this.attachmentRepo.save(attachment);
    } catch (err) {
      // Cleanup: remover do GCS se falhar no banco
      this.gcsStorage.deleteFile(publicUrl).catch(() => {});
      this.logger.error(`Falha ao salvar registro de anexo no banco (ticket ${ticketId}):`, err?.message);
      throw new InternalServerErrorException('Falha ao registrar o arquivo. Tente novamente.');
    }

    // 7. Audit log
    this.auditService.log({
      action: AuditAction.SUPPORT_ATTACHMENT_UPLOADED,
      entityName: 'SupportAttachment',
      entityId: attachment.id,
      actorId: actor.id,
      funcionarioEmail: actor.email,
      tenantId: resolvedTenantId,
      description: `Anexo adicionado ao ticket ${ticketId}`,
      newData: {
        attachmentId: attachment.id,
        ticketId,
        commentId,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        uploadedByRole: actor.role,
      },
      severity: 'info',
      source: 'support-attachment',
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    }).catch(() => {});

    return this.toSafeResponse(attachment);
  }

  // ─── List ──────────────────────────────────────────────────────────────────

  async listByTicket(
    ticketId: string,
    actor: AttachmentActor,
  ): Promise<AttachmentSafeResponse[]> {
    if (!this.isEnabled()) return [];

    const ticket = await this.ticketRepo.findOne({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('Ticket não encontrado.');

    if (actor.role !== 'SUPER_ADMIN' && ticket.tenantId !== actor.tenantId) {
      throw new ForbiddenException('Sem permissão para este ticket.');
    }

    const attachments = await this.attachmentRepo.find({
      where: {
        ticketId,
        tenantId: ticket.tenantId,
        status: 'active',
      },
      order: { createdAt: 'ASC' },
    });

    return attachments.map((a) => this.toSafeResponse(a));
  }

  // ─── Download ─────────────────────────────────────────────────────────────

  async getDownloadUrl(
    ticketId: string,
    attachmentId: string,
    actor: AttachmentActor,
  ): Promise<{ signedUrl: string; originalFileName: string; mimeType: string }> {
    if (!this.isEnabled()) {
      throw new ForbiddenException('Anexos estão desabilitados neste ambiente.');
    }

    const attachment = await this.attachmentRepo.findOne({
      where: { id: attachmentId, ticketId, status: 'active' },
    });
    if (!attachment) {
      throw new NotFoundException('Este anexo não está disponível no momento.');
    }

    if (actor.role !== 'SUPER_ADMIN' && attachment.tenantId !== actor.tenantId) {
      throw new ForbiddenException('Sem permissão para este anexo.');
    }

    try {
      const signedUrl = await this.gcsStorage.getSignedUrl(attachment.storageKey, 15);
      return {
        signedUrl,
        originalFileName: attachment.originalFileName,
        mimeType: attachment.mimeType,
      };
    } catch {
      throw new NotFoundException('Este anexo não está disponível no momento.');
    }
  }

  // ─── Soft delete ──────────────────────────────────────────────────────────

  async softDelete(
    ticketId: string,
    attachmentId: string,
    actor: AttachmentActor,
  ): Promise<void> {
    const attachment = await this.attachmentRepo.findOne({
      where: { id: attachmentId, ticketId, status: 'active' },
    });
    if (!attachment) throw new NotFoundException('Anexo não encontrado.');

    if (actor.role !== 'SUPER_ADMIN' && attachment.tenantId !== actor.tenantId) {
      throw new ForbiddenException('Sem permissão para remover este anexo.');
    }

    await this.attachmentRepo.update(attachmentId, {
      status: 'deleted',
      deletedAt: new Date(),
    });

    this.auditService.log({
      action: AuditAction.SUPPORT_ATTACHMENT_DELETED,
      entityName: 'SupportAttachment',
      entityId: attachmentId,
      actorId: actor.id,
      funcionarioEmail: actor.email,
      tenantId: attachment.tenantId,
      description: `Anexo removido do ticket ${ticketId}`,
      newData: {
        attachmentId,
        ticketId,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
        uploadedByRole: attachment.uploadedByRole,
      },
      severity: 'info',
      source: 'support-attachment',
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    }).catch(() => {});
  }

  // ─── Cleanup para hard delete ─────────────────────────────────────────────

  async deleteAllByTenant(tenantId: string): Promise<number> {
    const attachments = await this.attachmentRepo.find({
      where: { tenantId, status: 'active' },
    });
    for (const a of attachments) {
      try {
        const url = await this.gcsStorage.getSignedUrl(a.storageKey, 1).catch(() => null);
        if (url) {
          const publicUrl = `https://storage.googleapis.com/${this.configService.get('GCS_BUCKET_NAME')}/${a.storageKey}`;
          await this.gcsStorage.deleteFile(publicUrl).catch(() => {});
        }
      } catch {
        // ignora erro individual
      }
      await this.attachmentRepo.update(a.id, { status: 'deleted', deletedAt: new Date() });
    }
    return attachments.length;
  }

  // ─── Safe response (nunca expõe storageKey/path) ─────────────────────────

  private toSafeResponse(a: SupportAttachment): AttachmentSafeResponse {
    return {
      id: a.id,
      ticketId: a.ticketId,
      commentId: a.commentId,
      originalFileName: a.originalFileName,
      mimeType: a.mimeType,
      sizeBytes: a.sizeBytes,
      status: a.status,
      createdAt: a.createdAt,
    };
  }
}
