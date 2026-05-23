import api from './api';

export type LeadStatus =
  | 'new'
  | 'contacted'
  | 'qualified'
  | 'trial_started'
  | 'converted'
  | 'lost'
  | 'invalid';

export type LeadPlanInterest = 'FREE' | 'BASIC' | 'PRO' | 'ENTERPRISE';

export interface CommercialLeadSummary {
  id: string;
  tenantId: string | null;
  responsibleName: string;
  businessName: string;
  email: string;
  phoneMasked: string | null;
  documentMasked: string | null;
  city: string | null;
  state: string | null;
  planInterest: LeadPlanInterest | null;
  source: string | null;
  status: LeadStatus;
  lgpdConsent: boolean;
  lastContactAt: string | null;
  convertedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CommercialLeadDetail extends CommercialLeadSummary {
  phone: string;
  document: string | null;
  campaign: string | null;
  notes: string | null;
  lostReason: string | null;
  lgpdConsentAt: string | null;
  lgpdConsentVersion: string | null;
}

export interface LeadListResponse {
  data: CommercialLeadSummary[];
  total: number;
  page: number;
  limit: number;
}

export interface LeadMetrics {
  total: number;
  byStatus: Record<LeadStatus, number>;
  byPlanInterest: Record<LeadPlanInterest, number>;
  newLast7Days: number;
  trialStarted: number;
  noContactLast3Days: number;
}

export interface LeadListQuery {
  status?: LeadStatus;
  planInterest?: LeadPlanInterest;
  source?: string;
  search?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface UpdateLeadStatusPayload {
  status?: LeadStatus;
  notes?: string;
  lostReason?: string;
}

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'Novo',
  contacted: 'Contatado',
  qualified: 'Qualificado',
  trial_started: 'Trial Iniciado',
  converted: 'Convertido',
  lost: 'Perdido',
  invalid: 'Inválido',
};

export const LEAD_STATUS_COLORS: Record<LeadStatus, string> = {
  new: 'bg-blue-100 text-blue-800',
  contacted: 'bg-yellow-100 text-yellow-800',
  qualified: 'bg-purple-100 text-purple-800',
  trial_started: 'bg-green-100 text-green-800',
  converted: 'bg-emerald-100 text-emerald-800',
  lost: 'bg-red-100 text-red-800',
  invalid: 'bg-gray-100 text-gray-500',
};

export async function getLeads(query: LeadListQuery = {}): Promise<LeadListResponse> {
  const params = new URLSearchParams();
  if (query.status) params.set('status', query.status);
  if (query.planInterest) params.set('planInterest', query.planInterest);
  if (query.source) params.set('source', query.source);
  if (query.search) params.set('search', query.search);
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  if (query.page) params.set('page', String(query.page));
  if (query.limit) params.set('limit', String(query.limit));
  const { data } = await api.get<LeadListResponse>(`/super-admin/leads?${params.toString()}`);
  return data;
}

export async function getLeadMetrics(): Promise<LeadMetrics> {
  const { data } = await api.get<LeadMetrics>('/super-admin/leads/metrics');
  return data;
}

export async function getLeadDetail(id: string): Promise<CommercialLeadDetail> {
  const { data } = await api.get<CommercialLeadDetail>(`/super-admin/leads/${id}`);
  return data;
}

export async function updateLeadStatus(
  id: string,
  payload: UpdateLeadStatusPayload,
): Promise<CommercialLeadDetail> {
  const { data } = await api.patch<CommercialLeadDetail>(
    `/super-admin/leads/${id}/status`,
    payload,
  );
  return data;
}
