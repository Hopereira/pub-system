import api from './api';

export interface SlugInfo {
  slug: string | null;
  publicUrl: string | null;
}

export interface MediaItem {
  id: string;
  url: string;
  filename: string;
  type: 'produto' | 'evento' | 'pagina' | 'funcionario' | 'empresa' | 'orphan' | 'unknown';
  entityId?: string;
  entityName?: string;
  inUse: boolean;
  canDelete: boolean;
  warnings: string[];
}

export type ExportType = 'empresa' | 'cardapio' | 'operacional' | 'all';

export const getSlug = async (): Promise<SlugInfo> => {
  const res = await api.get<SlugInfo>('/empresa/slug');
  return res.data;
};

export const updateSlug = async (slug: string): Promise<{ slug: string; publicUrl: string }> => {
  const res = await api.patch<{ slug: string; publicUrl: string }>('/empresa/slug', { slug });
  return res.data;
};

export const exportTenantData = async (type: ExportType = 'all'): Promise<Record<string, unknown>> => {
  const res = await api.get<Record<string, unknown>>(`/tenant/me/export?type=${type}`, {
    responseType: 'json',
  });
  return res.data;
};

export const listMedia = async (): Promise<MediaItem[]> => {
  const res = await api.get<MediaItem[]>('/tenant/me/media');
  return res.data;
};

export const deleteMedia = async (mediaId: string): Promise<void> => {
  await api.delete(`/tenant/me/media/${mediaId}`);
};
