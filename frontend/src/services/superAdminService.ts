import { z } from 'zod';
import api from './api';

/**
 * Tipos para o Super Admin
 */
export interface PlatformMetrics {
  totalTenants: number;
  tenantsByStatus: Record<string, number>;
  tenantsByPlano: Record<string, number>;
  pedidosHoje: number;
  pedidos24h: number;
  comandasAbertas: number;
  faturamentoHoje: number | null; // null = not_available
  mrr: number;
  novosTrials7dias: number;
  tenantsAtrasados: number | null; // null = not_available
}

export interface TenantSummary {
  id: string;
  nome: string;
  slug: string;
  status: 'ATIVO' | 'TRIAL' | 'SUSPENSO' | 'INATIVO';
  plano: 'FREE' | 'BASIC' | 'PRO' | 'ENTERPRISE';
  lifecycleType: 'NORMAL' | 'DEMO_INTERNAL';
  createdAt: string;
  trialEndsAt?: string | null;
  trialExpiresAt?: string;
  suspendedAt?: string | null;
  scheduledDeletionAt?: string | null;
  pedidosHoje: number;
  pedidos24h: number;
  comandasAbertas: number;
  totalFuncionarios: number;
  funcionariosAtivos: number;
  mesasTotal: number;
  pagamentoEmDia: boolean;
  gatewaysAtivos: string[];
}

export interface CreateTenantDto {
  nome: string;
  slug: string;
  cnpj?: string;
  plano?: 'FREE' | 'BASIC' | 'PRO' | 'ENTERPRISE';
  nomeFantasia: string;
  razaoSocial?: string;
  telefone?: string;
  email?: string;
  endereco?: string;
  adminNome: string;
  adminEmail: string;
  adminSenha: string;
}

export interface ProvisioningResult {
  tenant: {
    id: string;
    nome: string;
    slug: string;
    status: string;
    plano: string;
  };
  empresa: {
    id: string;
    nomeFantasia: string;
  };
  ambientes: Array<{ id: string; nome: string }>;
  mesas: Array<{ id: string; numero: number }>;
  admin: {
    id: string;
    nome: string;
    email: string;
  };
  credenciais: {
    email: string;
    senhaTemporaria: string;
  };
}

export interface SlugAvailability {
  slug: string;
  available: boolean;
  suggestions: string[];
}

export interface TenantFuncionario {
  id: string;
  nome: string;
  email: string;
  cargo: string;
  status: string;
}

export interface TenantEmpresa {
  id: string;
  nomeFantasia: string;
  razaoSocial: string;
  cnpj?: string;
  telefone?: string;
  email?: string;
  endereco?: string;
  slug: string;
  ativo: boolean;
}

export interface TenantDetails {
  id: string;
  nome: string;
  slug: string;
  cnpj?: string;
  status: 'ATIVO' | 'TRIAL' | 'SUSPENSO' | 'INATIVO';
  plano: string;
  lifecycleType: 'NORMAL' | 'DEMO_INTERNAL';
  trialEndsAt?: string | null;
  scheduledDeletionAt?: string | null;
  config?: any;
  createdAt: string;
  updatedAt: string;
  admin?: {
    id: string;
    nome: string;
    email: string;
    telefone?: string;
  } | null;
  stats: {
    totalPedidos: number;
    pedidosHoje: number;
    totalComandas: number;
    comandasAbertas: number;
    totalFuncionarios: number;
    funcionariosAtivos: number;
  };
}

export type TenantAlertCode =
  | 'NO_ADMIN_FOUND'
  | 'NO_EMPRESA_FOUND'
  | 'NO_PRODUCTS'
  | 'NO_TABLES'
  | 'NO_RECENT_ORDERS'
  | 'TRIAL_EXPIRING'
  | 'PAYMENT_UNKNOWN'
  | 'BACKUP_OLD'
  | 'DNS_UNKNOWN';

export type AlertSeverity = 'critical' | 'warning' | 'info';

export interface TenantAlert {
  code: TenantAlertCode;
  severity: AlertSeverity;
  title: string;
  description: string;
  suggestedAction: string;
}

export interface TenantHealth {
  tenantId: string;
  tenantNome: string;
  empresaEncontrada: boolean;
  adminEncontrado: boolean;
  totalFuncionarios: number;
  totalProdutos: number;
  totalMesas: number;
  comandasAbertas: number;
  pedidosHoje: number;
  ultimoPedido: string | null;
  statusPlano: string;
  statusOnboarding: string;
  alerts: TenantAlert[];
  healthScore: number;
}

const recipientReadinessSchema = z.enum(['NOT_CONFIGURED', 'CONFIGURED_VALID', 'CONFIGURED_INVALID', 'LEGACY_ONLY']);
const recipientRoleSchema = z.enum(['PRIMARY_OWNER', 'BILLING_CONTACT', 'SECURITY_CONTACT']);
const recipientCargoSchema = z.enum(['SUPER_ADMIN', 'ADMIN', 'GERENTE', 'CAIXA', 'GARCOM', 'COZINHEIRO', 'COZINHA', 'BARTENDER']);
const recipientStatusSchema = z.enum(['ATIVO', 'INATIVO', 'PENDENTE', 'FERIAS']);
const recipientSourceSchema = z.enum(['CONFIGURED_ROLE', 'ALL_ACTIVE_ADMINS']).nullable();

const resolvedRecipientAssignmentSchema = z.object({
  assignmentId: z.string(),
  funcionarioId: z.string(),
  role: recipientRoleSchema,
  assignedAt: z.string(),
  isActive: z.literal(true),
  recipientState: z.literal('RESOLVED'),
  display: z.object({
    name: z.string(),
    emailMasked: z.string().optional(),
    cargo: recipientCargoSchema,
    status: recipientStatusSchema,
  }).strict(),
}).strict();

const missingRecipientAssignmentSchema = z.object({
  assignmentId: z.string(),
  funcionarioId: z.string(),
  role: recipientRoleSchema,
  assignedAt: z.string(),
  isActive: z.literal(true),
  recipientState: z.literal('MISSING_FUNCIONARIO'),
  display: z.object({
    name: z.null(),
    cargo: z.null(),
    status: z.null(),
  }).strict(),
}).strict();

const lifecycleNotificationRecipientAssignmentSchema = z.discriminatedUnion('recipientState', [
  resolvedRecipientAssignmentSchema,
  missingRecipientAssignmentSchema,
]);

const lifecycleNotificationRecipientCandidateSchema = z.object({
  funcionarioId: z.string(),
  name: z.string(),
  emailMasked: z.string().optional(),
  cargo: recipientCargoSchema,
  status: recipientStatusSchema,
}).strict();

const recipientReadinessDetailSchema = z.object({
  readiness: recipientReadinessSchema,
  blockers: z.array(z.string()),
  warnings: z.array(z.string()),
  recipientCount: z.number().int().nonnegative(),
  resolved: z.boolean(),
  source: recipientSourceSchema,
  legacyResolutionActive: z.boolean(),
}).strict();

const lifecycleNotificationRecipientManagementStateSchema = z.object({
  tenantId: z.string(),
  readiness: z.object({
    primaryOwner: recipientReadinessDetailSchema,
    billingContact: recipientReadinessDetailSchema,
    securityContact: recipientReadinessDetailSchema,
    allActiveAdmins: recipientReadinessDetailSchema,
  }).strict(),
  assignments: z.object({
    primaryOwners: z.array(lifecycleNotificationRecipientAssignmentSchema),
    currentPrimaryOwnerAssignmentId: z.string().nullable(),
    billingContacts: z.array(lifecycleNotificationRecipientAssignmentSchema),
    securityContacts: z.array(lifecycleNotificationRecipientAssignmentSchema),
  }).strict(),
  eligibleCandidates: z.object({
    primaryOwner: z.array(lifecycleNotificationRecipientCandidateSchema),
    billingContact: z.array(lifecycleNotificationRecipientCandidateSchema),
    securityContact: z.array(lifecycleNotificationRecipientCandidateSchema),
  }).strict(),
}).strict();

export type RecipientReadiness = z.infer<typeof recipientReadinessSchema>;
export type LifecycleNotificationRecipientAssignment = z.infer<typeof lifecycleNotificationRecipientAssignmentSchema>;
export type LifecycleNotificationRecipientCandidate = z.infer<typeof lifecycleNotificationRecipientCandidateSchema>;
export type LifecycleNotificationRecipientManagementState = z.infer<typeof lifecycleNotificationRecipientManagementStateSchema>;
const lifecycleNotificationRecipientMutationSchema = z.object({
  status: z.string(),
  tenantId: z.string(),
  assignmentId: z.string().optional(),
  role: recipientRoleSchema.optional(),
  funcionarioId: z.string().optional(),
  previousOwnerAssignmentId: z.string().nullable().optional(),
  newOwnerAssignmentId: z.string().optional(),
  readiness: recipientReadinessSchema,
}).strict();
export type LifecycleNotificationRecipientMutationResult = z.infer<typeof lifecycleNotificationRecipientMutationSchema>;

export interface BackupStatus {
  status: 'ok' | 'warning' | 'critical' | 'unavailable';
  message: string;
  latestBackup?: string;
  ageHours?: number;
  totalBackups?: number;
  maxAgeHours: number;
  backupDir: string;
}

export interface DeletionReportItem {
  table: string;
  count: number;
  sample?: string[];
}

export interface ScheduleDeletionResult {
  success: boolean;
  scheduledDeletionAt: string;
  message: string;
}

export interface DeletionReport {
  tenantId: string;
  tenantSlug: string;
  tenantNome: string;
  scheduledDeletionAt: string | null;
  suspendedAt: string | null;
  dryRun: boolean;
  blocked: boolean;
  blockReason?: string;
  items: DeletionReportItem[];
  totalRows: number;
  generatedAt: string;
}

export interface HardDeleteStorageReport {
  prefix?: string | null;
  objectCount?: number;
  totalBytes?: number;
  examples?: string[];
  blockedUnsafeObjects?: string[];
  [key: string]: any;
}

export interface HardDeleteBackupStatus {
  status?: string;
  message?: string;
  [key: string]: any;
}

export interface ActiveHardDeleteAuthorization {
  id: string;
  tenantId?: string;
  tenantSlugSnapshot?: string;
  tenantNameSnapshot?: string;
  requestedByUserId?: string | null;
  expiresAt: string;
  createdAt?: string;
  updatedAt?: string;
  requestedByEmail?: string | null;
  reason?: string | null;
  usedAt?: string | null;
  revokedAt?: string | null;
}

export interface HardDeleteEligibilityResponse {
  canRequestAuthorization: boolean;
  canExecuteHardDelete: boolean;
  reasons: string[];
  deletionReport?: DeletionReport | null;
  storageReport?: HardDeleteStorageReport | null;
  backupStatus?: HardDeleteBackupStatus | null;
  activeAuthorization?: ActiveHardDeleteAuthorization | null;
}

export interface AuthorizeHardDeleteBody {
  reason: string;
  confirmationToken: string;
  confirmText: 'AUTORIZAR HARD DELETE';
  expiresInMinutes?: number;
}

export interface RevokeHardDeleteAuthorizationBody {
  reason?: string;
}

export interface TrialMetrics {
  trialsAtivos: number;
  trialsVencidos: number;
  suspensosPorTrial: number;
  demosInternos: number;
}

export interface DashboardSummary {
  tenants: {
    total: number;
    ativos: number;
    suspensos: number;
    trial: number;
    trialExpirando7d: number;
    comAlertas: number;
  };
  operacao: {
    pedidos24h: number;
    comandasAbertas: number;
    mrr: number;
  };
  backup: BackupStatus;
  infraStatus: {
    database: 'ok' | 'unavailable';
    tenantSecurityMode: string;
  };
}

/**
 * SuperAdminService - Serviço para gestão da plataforma SaaS
 */
const superAdminService = {
  /**
   * Obtém métricas globais da plataforma
   */
  async getMetrics(): Promise<PlatformMetrics> {
    const response = await api.get('/super-admin/metrics');
    return response.data;
  },

  /**
   * Lista todos os tenants
   */
  async listTenants(): Promise<TenantSummary[]> {
    const response = await api.get('/super-admin/tenants');
    return response.data;
  },

  /**
   * Obtém detalhes de um tenant
   */
  async getTenantDetails(id: string) {
    const response = await api.get(`/super-admin/tenants/${id}`);
    return response.data;
  },

  /**
   * Cria um novo tenant (provisioning)
   */
  async createTenant(data: CreateTenantDto): Promise<ProvisioningResult> {
    const response = await api.post('/super-admin/tenants', data);
    return response.data;
  },

  /**
   * Suspende um tenant
   */
  async suspendTenant(id: string, reason: string) {
    const response = await api.post(`/super-admin/tenants/${id}/suspend`, { reason });
    return response.data;
  },

  /**
   * Reativa um tenant
   */
  async reactivateTenant(id: string, reason: string) {
    const response = await api.post(`/super-admin/tenants/${id}/reactivate`, { reason });
    return response.data;
  },

  /**
   * Altera o plano de um tenant
   */
  async changePlan(id: string, plano: string, reason: string) {
    const response = await api.patch(`/super-admin/tenants/${id}/plan`, { plano, reason });
    return response.data;
  },

  /**
   * Verifica disponibilidade de slug
   */
  async checkSlugAvailability(slug: string): Promise<SlugAvailability> {
    const response = await api.get(`/super-admin/slugs/${slug}/available`);
    return response.data;
  },

  /**
   * Atualiza dados de um tenant
   */
  async updateTenant(id: string, data: { nome?: string; cnpj?: string; config?: any; reason?: string }) {
    const response = await api.put(`/super-admin/tenants/${id}`, data);
    return response.data;
  },

  /**
   * Reseta a senha do admin de um tenant
   */
  async resetAdminPassword(id: string, novaSenha: string, reason: string): Promise<{ success: boolean; email: string }> {
    const response = await api.post(`/super-admin/tenants/${id}/reset-admin-password`, { novaSenha, reason });
    return response.data;
  },

  /**
   * Lista funcionários de um tenant
   */
  async listTenantFuncionarios(id: string): Promise<TenantFuncionario[]> {
    const response = await api.get(`/super-admin/tenants/${id}/funcionarios`);
    return response.data;
  },

  /**
   * Deleta um tenant (soft delete)
   */
  async deleteTenant(tenantId: string, reason: string): Promise<{ success: boolean; message: string }> {
    const response = await api.delete(`/super-admin/tenants/${tenantId}`, { data: { reason } });
    return response.data;
  },

  /**
   * Hard delete controlado — confirmationToken (slug), confirmText e reason são obrigatórios.
   * Backend exige autorização temporária válida e todos os bloqueadores passados.
   */
  async hardDeleteTenant(
    tenantId: string,
    confirmationToken: string,
    confirmText: string,
    reason: string,
  ): Promise<DeletionReport> {
    const res = await api.delete(`/super-admin/tenants/${tenantId}/hard`, {
      data: { confirmationToken, confirmText, reason },
      'axios-retry': { retries: 0 },
    });
    return res.data;
  },

  async getHardDeleteEligibility(tenantId: string): Promise<HardDeleteEligibilityResponse> {
    const res = await api.get(`/super-admin/tenants/${tenantId}/hard-delete/eligibility`);
    return res.data;
  },

  async authorizeHardDelete(
    tenantId: string,
    body: AuthorizeHardDeleteBody,
  ): Promise<ActiveHardDeleteAuthorization> {
    const res = await api.post(`/super-admin/tenants/${tenantId}/hard-delete/authorize`, body);
    return res.data;
  },

  async revokeHardDeleteAuthorization(
    tenantId: string,
    body?: RevokeHardDeleteAuthorizationBody,
  ): Promise<ActiveHardDeleteAuthorization> {
    const res = await api.post(`/super-admin/tenants/${tenantId}/hard-delete/revoke`, body ?? {});
    return res.data;
  },

  /**
   * Obtém dados da empresa de um tenant
   */
  async getEmpresaByTenant(tenantId: string): Promise<TenantEmpresa | null> {
    const response = await api.get(`/super-admin/tenants/${tenantId}/empresa`);
    return response.data;
  },

  /**
   * Atualiza dados da empresa de um tenant
   */
  async updateEmpresaByTenant(
    tenantId: string,
    data: {
      nomeFantasia?: string;
      razaoSocial?: string;
      cnpj?: string;
      telefone?: string;
      email?: string;
      endereco?: string;
      reason?: string;
    },
  ): Promise<TenantEmpresa> {
    const response = await api.patch(`/super-admin/tenants/${tenantId}/empresa`, data);
    return response.data;
  },

  /**
   * Reenvia e-mail de boas-vindas para o admin do tenant
   */
  async resendWelcomeEmail(tenantId: string, reason?: string): Promise<{ success: boolean; emailStatus: string }> {
    const response = await api.post(`/super-admin/tenants/${tenantId}/resend-welcome-email`, { reason });
    return response.data;
  },

  /**
   * Gera link de definição de senha para o admin do tenant
   */
  async generatePasswordLink(
    tenantId: string,
    funcionarioId?: string,
    reason?: string,
  ): Promise<{ success: boolean; url: string; emailSent: boolean }> {
    const response = await api.post(`/super-admin/tenants/${tenantId}/generate-password-link`, {
      funcionarioId,
      reason,
    });
    return response.data;
  },

  /**
   * Retorna saúde detalhada e alertas calculados de um tenant
   */
  async getTenantHealth(tenantId: string): Promise<TenantHealth> {
    const response = await api.get(`/super-admin/tenants/${tenantId}/health`);
    return response.data;
  },

  async getLifecycleNotificationRecipientManagementState(tenantId: string): Promise<LifecycleNotificationRecipientManagementState> {
    const response = await api.get('/super-admin/entitlements/lifecycle-notifications/recipients/management-state', { params: { tenantId } });
    return lifecycleNotificationRecipientManagementStateSchema.parse(response.data);
  },

  async assignLifecycleNotificationRecipient(data: {
    tenantId: string;
    funcionarioId: string;
    role: 'BILLING_CONTACT' | 'SECURITY_CONTACT';
    idempotencyKey: string;
  }): Promise<LifecycleNotificationRecipientMutationResult> {
    const response = await api.post('/super-admin/entitlements/lifecycle-notifications/recipients', data);
    return lifecycleNotificationRecipientMutationSchema.parse(response.data);
  },

  async revokeLifecycleNotificationRecipient(data: {
    tenantId: string;
    recipientAssignmentId: string;
    expectedRole: 'PRIMARY_OWNER' | 'BILLING_CONTACT' | 'SECURITY_CONTACT';
    idempotencyKey: string;
  }): Promise<LifecycleNotificationRecipientMutationResult> {
    const response = await api.post('/super-admin/entitlements/lifecycle-notifications/recipients/revoke', data);
    return lifecycleNotificationRecipientMutationSchema.parse(response.data);
  },

  async transferPrimaryOwner(data: {
    tenantId: string;
    newFuncionarioId: string;
    expectedCurrentOwnerAssignmentId?: string | null;
    confirmation: 'TRANSFER_PRIMARY_OWNER';
    idempotencyKey: string;
  }): Promise<LifecycleNotificationRecipientMutationResult> {
    const response = await api.post('/super-admin/entitlements/lifecycle-notifications/recipients/primary-owner/transfer', data);
    return lifecycleNotificationRecipientMutationSchema.parse(response.data);
  },

  /**
   * Retorna o status do último backup do sistema
   */
  async getBackupStatus(): Promise<BackupStatus> {
    const response = await api.get('/super-admin/backups/status');
    return response.data;
  },

  /**
   * Retorna resumo agregado do dashboard Super Admin
   */
  async getDashboardSummary(): Promise<DashboardSummary> {
    const response = await api.get('/super-admin/dashboard/summary');
    return response.data;
  },

  /**
   * Retorna métricas de trial para os cards de Pagamentos SaaS
   */
  async getTrialMetrics(): Promise<TrialMetrics> {
    const response = await api.get('/super-admin/trial-metrics');
    return response.data;
  },

  /**
   * Estende o trial de um tenant por N dias
   */
  async extendTrial(tenantId: string, days: number, reason: string): Promise<void> {
    await api.post(`/super-admin/tenants/${tenantId}/extend-trial`, { days, reason });
  },

  /**
   * Encerra o trial de um tenant manualmente (→ INATIVO)
   */
  async endTrial(tenantId: string, reason: string): Promise<void> {
    await api.post(`/super-admin/tenants/${tenantId}/end-trial`, { reason });
  },

  /**
   * Suspende um tenant por trial vencido
   */
  async suspendByTrial(tenantId: string, reason: string): Promise<void> {
    await api.post(`/super-admin/tenants/${tenantId}/suspend-by-trial`, { reason });
  },

  /**
   * Marca um tenant como Demo Interno (DEMO_INTERNAL)
   */
  async markAsDemo(tenantId: string, reason: string): Promise<void> {
    await api.post(`/super-admin/tenants/${tenantId}/mark-as-demo`, { reason });
  },

  /**
   * Remove a proteção Demo Interno de um tenant
   */
  async unmarkAsDemo(tenantId: string, reason: string): Promise<void> {
    await api.post(`/super-admin/tenants/${tenantId}/unmark-as-demo`, { reason });
  },

  /**
   * Agenda exclusão permanente de um tenant (INATIVO ou SUSPENSO).
   * NÃO apaga dados — define scheduledDeletionAt e deletionNoticeSentAt.
   */
  async scheduleTenantDeletion(
    tenantId: string,
    reason: string,
    daysUntilDeletion: number = 15,
  ): Promise<ScheduleDeletionResult> {
    const res = await api.post(`/super-admin/tenants/${tenantId}/schedule-deletion`, {
      reason,
      daysUntilDeletion,
    });
    return res.data;
  },

  async getDeletionReport(tenantId: string): Promise<DeletionReport> {
    const res = await api.get(`/super-admin/tenants/${tenantId}/deletion-report`);
    return res.data;
  },
};

export default superAdminService;
