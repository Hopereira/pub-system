import api from './api';

export type NotificationSeverity = 'info' | 'warning' | 'critical';

export interface SuperAdminNotification {
  id: string;
  type: string;
  severity: NotificationSeverity;
  title: string;
  message: string | null;
  source: string | null;
  sourceId: string | null;
  tenantId: string | null;
  actionRoute: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface ListNotificationsResult {
  data: SuperAdminNotification[];
  total: number;
  unread: number;
}

const superAdminNotificationService = {
  async list(page = 1, limit = 50): Promise<ListNotificationsResult> {
    const res = await api.get('/super-admin/notifications', { params: { page, limit } });
    return res.data;
  },

  async markRead(id: string): Promise<void> {
    await api.post(`/super-admin/notifications/${id}/read`);
  },

  async markAllRead(): Promise<void> {
    await api.post('/super-admin/notifications/read-all');
  },

  async countUnread(): Promise<number> {
    const res = await api.get('/super-admin/notifications/unread-count');
    return res.data.count ?? 0;
  },
};

export default superAdminNotificationService;
