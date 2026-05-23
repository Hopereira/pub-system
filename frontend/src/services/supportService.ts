import api from './api';
import { captureSupportContext } from '@/lib/support-context';

export const TICKET_STATUSES = ['open','triage','in_progress','waiting_customer','waiting_internal','resolved','closed','cancelled'] as const;
export const TICKET_PRIORITIES = ['low','medium','high','critical'] as const;
export const TICKET_CATEGORIES = ['login','pedidos','comandas','caixa','pagamento','websocket','cardapio','funcionarios','relatorios','performance','erro_tela','outro'] as const;

export type TicketStatus = 'open' | 'triage' | 'in_progress' | 'waiting_customer' | 'waiting_internal' | 'resolved' | 'closed' | 'cancelled';
export type TicketPriority = 'low' | 'medium' | 'high' | 'critical';
export type TicketCategory =
  | 'login' | 'pedidos' | 'comandas' | 'caixa' | 'pagamento'
  | 'websocket' | 'cardapio' | 'funcionarios' | 'relatorios'
  | 'performance' | 'erro_tela' | 'outro';

export interface CreateTicketPayload {
  title: string;
  category: TicketCategory;
  priority?: TicketPriority;
  description?: string;
}

export type SlaTier = 'standard' | 'priority' | 'enterprise';
export type SlaStatus =
  | 'not_started'
  | 'waiting_first_response'
  | 'first_response_met'
  | 'first_response_breached'
  | 'waiting_resolution'
  | 'resolution_met'
  | 'resolution_breached'
  | 'paused'
  | 'cancelled';

export interface SupportTicket {
  id: string;
  tenantId: string | null;
  category: string;
  priority: string;
  status: TicketStatus;
  title: string;
  description: string | null;
  planCode: string | null;
  createdByEmail: string | null;
  createdByName: string | null;
  route: string | null;
  url: string | null;
  browser: string | null;
  os: string | null;
  frontendTraceId: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  // SLA fields
  slaPolicy: string | null;
  slaTier: SlaTier | null;
  firstResponseDueAt: string | null;
  resolutionDueAt: string | null;
  firstRespondedAt: string | null;
  slaStatus: SlaStatus;
  slaBreachedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SupportTicketComment {
  id: string;
  ticketId: string;
  authorType: string;
  authorName: string | null;
  message: string;
  internal: boolean;
  createdAt: string;
}

export interface SupportTicketEvent {
  id: string;
  ticketId: string;
  type: string;
  actorType: string | null;
  actorEmail: string | null;
  message: string | null;
  createdAt: string;
}

export interface SupportTicketDetail extends SupportTicket {
  comments: SupportTicketComment[];
  events: SupportTicketEvent[];
}

export interface SupportAttachment {
  id: string;
  ticketId: string;
  commentId: string | null;
  originalFileName: string;
  mimeType: string;
  sizeBytes: number;
  status: string;
  createdAt: string;
}

export const ATTACHMENT_ALLOWED_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'text/plain'];
export const ATTACHMENT_MAX_FILE_MB = 10;
export const ATTACHMENT_MAX_FILES = 5;

export interface TenantSupportNotification {
  id: string;
  type: string;
  severity: string;
  title: string;
  message: string | null;
  supportTicketId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface TenantNotificationListResult {
  data: TenantSupportNotification[];
  total: number;
  unread: number;
}

const supportService = {
  async createTicket(payload: CreateTicketPayload): Promise<SupportTicket> {
    const ctx = captureSupportContext();
    const body = {
      ...payload,
      url: ctx.url,
      route: ctx.pathname,
      userAgent: ctx.userAgent,
      browser: ctx.browser,
      os: ctx.os,
      frontendTraceId: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    };
    const res = await api.post<SupportTicket>('/support/tickets', body);
    return res.data;
  },

  async listMyTickets(): Promise<SupportTicket[]> {
    const res = await api.get<SupportTicket[]>('/support/tickets/my');
    return res.data;
  },

  async getTicket(id: string): Promise<SupportTicketDetail> {
    const res = await api.get<SupportTicketDetail>(`/support/tickets/${id}`);
    return res.data;
  },

  async addComment(ticketId: string, message: string): Promise<SupportTicketComment> {
    const res = await api.post<SupportTicketComment>(`/support/tickets/${ticketId}/comments`, { message });
    return res.data;
  },

  async listAttachments(ticketId: string): Promise<SupportAttachment[]> {
    const res = await api.get<SupportAttachment[]>(`/support/tickets/${ticketId}/attachments`);
    return res.data;
  },

  async uploadAttachment(ticketId: string, file: File, commentId?: string): Promise<SupportAttachment> {
    const form = new FormData();
    form.append('file', file);
    if (commentId) form.append('commentId', commentId);
    const res = await api.post<SupportAttachment>(`/support/tickets/${ticketId}/attachments`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data;
  },

  async getAttachmentDownloadUrl(ticketId: string, attachmentId: string): Promise<{ signedUrl: string; originalFileName: string; mimeType: string }> {
    const res = await api.get(`/support/tickets/${ticketId}/attachments/${attachmentId}/download`);
    return res.data;
  },

  async deleteAttachment(ticketId: string, attachmentId: string): Promise<void> {
    await api.delete(`/support/tickets/${ticketId}/attachments/${attachmentId}`);
  },

  async listNotifications(page = 1, limit = 20): Promise<TenantNotificationListResult> {
    const res = await api.get<TenantNotificationListResult>('/support/notifications', { params: { page, limit } });
    return res.data;
  },

  async countUnreadNotifications(): Promise<number> {
    const res = await api.get<{ count: number }>('/support/notifications/unread-count');
    return res.data.count;
  },

  async markNotificationRead(id: string): Promise<void> {
    await api.patch(`/support/notifications/${id}/read`);
  },

  async markAllNotificationsRead(): Promise<void> {
    await api.patch('/support/notifications/read-all');
  },
};

export default supportService;

export const CATEGORY_LABELS: Record<TicketCategory, string> = {
  login: 'Entrar no sistema / Senha',
  pedidos: 'Pedidos',
  comandas: 'Comandas',
  caixa: 'Caixa / Pagamento',
  pagamento: 'Pagamento online',
  websocket: 'Atualizações em tempo real',
  cardapio: 'Cardápio / Produtos',
  funcionarios: 'Funcionários / Acesso',
  relatorios: 'Relatórios',
  performance: 'Lentidão / Performance',
  erro_tela: 'Erro na tela',
  outro: 'Outro',
};

export const PRIORITY_LABELS: Record<TicketPriority, string> = {
  low: 'Baixa',
  medium: 'Normal',
  high: 'Alta',
  critical: 'Urgente',
};

export const STATUS_LABELS: Record<TicketStatus, string> = {
  open: 'Aberto',
  triage: 'Em triagem',
  in_progress: 'Em andamento',
  waiting_customer: 'Aguardando você',
  waiting_internal: 'Aguardando equipe',
  resolved: 'Resolvido',
  closed: 'Fechado',
  cancelled: 'Cancelado',
};

export const STATUS_COLORS: Record<TicketStatus, string> = {
  open: 'bg-blue-100 text-blue-800',
  triage: 'bg-purple-100 text-purple-800',
  in_progress: 'bg-amber-100 text-amber-800',
  waiting_customer: 'bg-orange-100 text-orange-800',
  waiting_internal: 'bg-gray-100 text-gray-800',
  resolved: 'bg-green-100 text-green-800',
  closed: 'bg-gray-200 text-gray-600',
  cancelled: 'bg-red-100 text-red-600',
};

export const PRIORITY_COLORS: Record<TicketPriority, string> = {
  low: 'bg-gray-100 text-gray-600',
  medium: 'bg-blue-100 text-blue-700',
  high: 'bg-amber-100 text-amber-800',
  critical: 'bg-red-100 text-red-800',
};
