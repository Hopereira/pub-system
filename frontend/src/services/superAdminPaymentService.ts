import api from './api';

/**
 * Métrica confiável com status de qualidade
 */
export interface ReliableMetric<T> {
  value: T;
  status: 'real' | 'partial' | 'not_available';
  reason?: string;
}

/**
 * Resumo financeiro da plataforma
 */
export interface PaymentSummary {
  mrr: ReliableMetric<number>;
  arr: ReliableMetric<number>;
  faturamentoHoje: ReliableMetric<number>;
  faturamento30dias: ReliableMetric<number>;
  tenantsAdimplentes: ReliableMetric<number>;
  tenantsInadimplentes: ReliableMetric<number>;
  tenantsEmTrial: number;
  tenantsSemAssinatura: number;
  totalTransacoesAprovadas: number;
  gatewaysAtivos: string[];
  calculadoEm: string;
}

export type TenantPaymentStatusCode =
  | 'active'
  | 'trial'
  | 'overdue'
  | 'pending_payment'
  | 'cancelled'
  | 'no_subscription';

/**
 * Status de pagamento de um tenant individual
 */
export interface TenantPaymentStatus {
  tenantId: string;
  tenantNome: string;
  tenantSlug: string;
  tenantStatus: string;
  paymentStatus: TenantPaymentStatusCode;
  plano: string;
  subscriptionPrice: number | null;
  billingCycle: string | null;
  currentPeriodEnd: string | null;
  lastApprovedAmount: number | null;
  lastApprovedAt: string | null;
  gateway: string | null;
  mrrContribution: number;
  confiabilidade: 'real' | 'partial' | 'not_available';
}

export interface ListTenantPaymentStatusesResult {
  items: TenantPaymentStatus[];
  total: number;
  page: number;
  limit: number;
}

export interface ListTenantPaymentStatusesParams {
  page?: number;
  limit?: number;
  paymentStatus?: TenantPaymentStatusCode;
  tenantStatus?: string;
}

const superAdminPaymentService = {
  /**
   * Resumo financeiro: MRR, ARR, faturamento, inadimplência
   * Retorna métricas com status de confiabilidade (real | partial | not_available)
   */
  async getPaymentSummary(): Promise<PaymentSummary> {
    const response = await api.get('/payments/admin/summary');
    return response.data;
  },

  /**
   * Lista status de pagamento paginado com filtros opcionais
   */
  async listTenantPaymentStatuses(
    params: ListTenantPaymentStatusesParams = {},
  ): Promise<ListTenantPaymentStatusesResult> {
    const response = await api.get('/payments/admin/tenants', { params });
    return response.data;
  },

  /**
   * Status de pagamento de um tenant específico
   */
  async getTenantPaymentStatus(tenantId: string): Promise<TenantPaymentStatus> {
    const response = await api.get(`/payments/admin/tenants/${tenantId}`);
    return response.data;
  },
};

export default superAdminPaymentService;
