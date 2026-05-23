import api from './api';
import type { SupportTicket, SupportTicketDetail, SupportTicketComment, SupportAttachment, TicketStatus, TicketPriority, TicketCategory } from './supportService';

export interface ListTicketsFilters {
  tenantId?: string;
  status?: string;
  priority?: string;
  category?: string;
  planCode?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface ListTicketsResult {
  data: SupportTicket[];
  total: number;
  page: number;
  limit: number;
}

const superAdminSupportService = {
  async listTickets(filters: ListTicketsFilters = {}): Promise<ListTicketsResult> {
    const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined && v !== ''));
    const res = await api.get<ListTicketsResult>('/super-admin/support/tickets', { params });
    return res.data;
  },

  async getTicket(id: string): Promise<SupportTicketDetail> {
    const res = await api.get<SupportTicketDetail>(`/super-admin/support/tickets/${id}`);
    return res.data;
  },

  async updateTicket(id: string, data: { status?: string; priority?: string; category?: string }): Promise<SupportTicket> {
    const res = await api.patch<SupportTicket>(`/super-admin/support/tickets/${id}`, data);
    return res.data;
  },

  async addComment(ticketId: string, message: string, internal = false): Promise<SupportTicketComment> {
    const res = await api.post<SupportTicketComment>(`/super-admin/support/tickets/${ticketId}/comments`, { message, internal });
    return res.data;
  },

  async assignTicket(ticketId: string, superAdminId?: string): Promise<SupportTicket> {
    const res = await api.post<SupportTicket>(`/super-admin/support/tickets/${ticketId}/assign`, { superAdminId });
    return res.data;
  },

  async resolveTicket(ticketId: string, reason: string): Promise<SupportTicket> {
    const res = await api.post<SupportTicket>(`/super-admin/support/tickets/${ticketId}/resolve`, { reason });
    return res.data;
  },

  async closeTicket(ticketId: string, reason: string): Promise<SupportTicket> {
    const res = await api.post<SupportTicket>(`/super-admin/support/tickets/${ticketId}/close`, { reason });
    return res.data;
  },

  async listAttachments(ticketId: string): Promise<SupportAttachment[]> {
    const res = await api.get<SupportAttachment[]>(`/super-admin/support/tickets/${ticketId}/attachments`);
    return res.data;
  },

  async getAttachmentDownloadUrl(ticketId: string, attachmentId: string): Promise<{ signedUrl: string; originalFileName: string; mimeType: string }> {
    const res = await api.get(`/super-admin/support/tickets/${ticketId}/attachments/${attachmentId}/download`);
    return res.data;
  },

  async uploadAttachment(ticketId: string, file: File): Promise<SupportAttachment> {
    const form = new FormData();
    form.append('file', file);
    const res = await api.post<SupportAttachment>(`/super-admin/support/tickets/${ticketId}/attachments`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data;
  },

  async deleteAttachment(ticketId: string, attachmentId: string): Promise<void> {
    await api.delete(`/super-admin/support/tickets/${ticketId}/attachments/${attachmentId}`);
  },
};

export default superAdminSupportService;
