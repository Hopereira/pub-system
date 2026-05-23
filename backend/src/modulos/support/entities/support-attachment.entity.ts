import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { SupportTicket } from './support-ticket.entity';

export const ATTACHMENT_STATUSES = ['active', 'deleted', 'quarantined'] as const;
export type AttachmentStatus = (typeof ATTACHMENT_STATUSES)[number];

@Entity('support_attachments')
@Index('idx_support_attachments_tenant_ticket', ['tenantId', 'ticketId'])
@Index('idx_support_attachments_tenant_comment', ['tenantId', 'commentId'])
@Index('idx_support_attachments_created_at', ['createdAt'])
export class SupportAttachment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'tenant_id' })
  tenantId: string;

  @Column({ type: 'uuid', name: 'ticket_id' })
  ticketId: string;

  @ManyToOne(() => SupportTicket, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'ticket_id' })
  ticket: SupportTicket;

  @Column({ type: 'uuid', name: 'comment_id', nullable: true })
  commentId: string | null;

  @Column({ type: 'uuid', name: 'uploaded_by_user_id', nullable: true })
  uploadedByUserId: string | null;

  @Column({ type: 'varchar', length: 32, name: 'uploaded_by_role', nullable: true })
  uploadedByRole: string | null;

  @Column({ type: 'varchar', length: 512, name: 'original_file_name' })
  originalFileName: string;

  @Column({ type: 'varchar', length: 512, name: 'stored_file_name' })
  storedFileName: string;

  @Column({ type: 'varchar', length: 1024, name: 'storage_key' })
  storageKey: string;

  @Column({ type: 'varchar', length: 128, name: 'mime_type' })
  mimeType: string;

  @Column({ type: 'integer', name: 'size_bytes' })
  sizeBytes: number;

  @Column({ type: 'varchar', length: 64, name: 'checksum_sha256', nullable: true })
  checksumSha256: string | null;

  @Column({ type: 'varchar', length: 32, default: 'active' })
  status: AttachmentStatus;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'timestamp', name: 'deleted_at', nullable: true })
  deletedAt: Date | null;
}
