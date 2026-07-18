'use client';

import { useState, useEffect } from 'react';
import superAdminService, {
  TenantFuncionario,
  TenantDetails,
  TenantEmpresa,
  TenantHealth,
  AlertSeverity,
  ScheduleDeletionResult,
  HardDeleteEligibilityResponse,
} from '@/services/superAdminService';
import {
  getTenantDisplayStatus,
  getTenantTrialDisplay,
  isTenantDemo,
} from '@/lib/tenantLifecycle';
import tenantTimelineService, {
  TenantTimelineEvent,
  ListTimelineFilters,
  SEVERITY_COLORS,
  SEVERITY_LABELS,
  EVENT_TYPE_LABELS,
} from '@/services/tenantTimelineService';
import superAdminAuditService, {
  AuditLogItem,
  AuditLogFilters,
  AUDIT_ACTION_LABELS,
  AUDIT_SEVERITY_CONFIG,
} from '@/services/superAdminAuditService';
import { RecipientManagementSection } from '@/components/super-admin/RecipientManagementSection';
import {
  X,
  Building2,
  Users,
  Key,
  Save,
  Trash2,
  RefreshCw,
  Loader2,
  Eye,
  EyeOff,
  Copy,
  Check,
  AlertTriangle,
  ShoppingCart,
  CreditCard,
  Calendar,
  Mail,
  User,
  Shield,
  Heart,
  Zap,
  Ban,
  CheckCircle,
  Link,
  Send,
  Activity,
  Clock,
  StickyNote,
  PlusCircle,
  ShieldCheck,
  ArrowRight,
  Server,
} from 'lucide-react';

type ConfirmModalConfig = {
  title: string;
  description: string;
  variant: 'danger' | 'warning' | 'info';
  requireReason?: boolean;
  requireSlug?: boolean;
  requireConfirmText?: string;
  requirePlan?: boolean;
  currentPlan?: string;
  minReasonLength?: number;
  onConfirm: (reason: string, extra?: { slug?: string; confirmText?: string; plan?: string }) => void;
};

const ACTIVE_HARD_DELETE_AUTHORIZATION_REASON = 'Já existe autorização ativa para este tenant.';

type TenantDetailsTab = 'info' | 'saude' | 'destinatarios' | 'acoes' | 'empresa' | 'funcionarios' | 'senha' | 'timeline' | 'auditoria';

interface TenantDetailsModalProps {
  tenantId: string;
  onClose: () => void;
  onUpdate: () => void;
}

export default function TenantDetailsModal({ tenantId, onClose, onUpdate }: TenantDetailsModalProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tenant, setTenant] = useState<TenantDetails | null>(null);
  const [funcionarios, setFuncionarios] = useState<TenantFuncionario[]>([]);
  const [activeTab, setActiveTab] = useState<TenantDetailsTab>('info');
  const [recipientTabVisited, setRecipientTabVisited] = useState(false);

  // Timeline state
  const [timelineItems, setTimelineItems] = useState<TenantTimelineEvent[]>([]);
  const [timelineTotal, setTimelineTotal] = useState(0);
  const [timelinePage, setTimelinePage] = useState(1);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelineFilters, setTimelineFilters] = useState<ListTimelineFilters>({ limit: 20 });
  const [noteModal, setNoteModal] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteDesc, setNoteDesc] = useState('');
  const [noteSeverity, setNoteSeverity] = useState<'info' | 'success' | 'warning' | 'error' | 'critical'>('info');
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);

  // Audit state
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditPage, setAuditPage] = useState(1);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditFilters, setAuditFilters] = useState<AuditLogFilters>({});
  const [auditSearch, setAuditSearch] = useState('');
  const [auditDetail, setAuditDetail] = useState<AuditLogItem | null>(null);
  const AUDIT_LIMIT = 20;
  const [empresa, setEmpresa] = useState<TenantEmpresa | null>(null);
  const [empresaForm, setEmpresaForm] = useState({ nomeFantasia: '', razaoSocial: '', cnpj: '', telefone: '', email: '', endereco: '' });
  const [savingEmpresa, setSavingEmpresa] = useState(false);
  const [cepLoading, setCepLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<TenantHealth | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [actionRunning, setActionRunning] = useState<string | null>(null);
  const [schedulingDeletion, setSchedulingDeletion] = useState(false);
  const [hardDeleteEligibility, setHardDeleteEligibility] = useState<HardDeleteEligibilityResponse | null>(null);
  const [hardDeleteEligibilityLoading, setHardDeleteEligibilityLoading] = useState(false);
  const [hardDeleteEligibilityError, setHardDeleteEligibilityError] = useState<string | null>(null);
  const [hardDeleteNow, setHardDeleteNow] = useState(() => Date.now());
  
  // Form states
  const [nome, setNome] = useState('');
  const [cnpj, setCnpj] = useState('');
  
  // Reset password states
  const [novaSenha, setNovaSenha] = useState('');
  const [confirmarSenha, setConfirmarSenha] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Confirm modal
  const [confirmModal, setConfirmModal] = useState<ConfirmModalConfig | null>(null);
  const [confirmReason, setConfirmReason] = useState('');
  const [confirmSlugInput, setConfirmSlugInput] = useState('');
  const [confirmTextInput, setConfirmTextInput] = useState('');
  const [confirmPlanInput, setConfirmPlanInput] = useState('');
  const [confirmModalRunning, setConfirmModalRunning] = useState(false);
  const [confirmModalError, setConfirmModalError] = useState<string | null>(null);
  const [confirmIrreversible, setConfirmIrreversible] = useState(false);

  const openConfirm = (cfg: ConfirmModalConfig) => {
    setConfirmModal(cfg);
    setConfirmReason('');
    setConfirmSlugInput('');
    setConfirmTextInput('');
    setConfirmPlanInput('');
    setConfirmModalRunning(false);
    setConfirmModalError(null);
    setConfirmIrreversible(false);
  };

  const closeConfirm = () => {
    setConfirmModal(null);
    setConfirmModalError(null);
  };

  const handleConfirmSubmit = async () => {
    if (!confirmModal) return;
    const minReasonLen = confirmModal.minReasonLength ?? (confirmModal.requireConfirmText ? 10 : 5);
    if (confirmModal.requireReason && confirmReason.trim().length < minReasonLen) {
      setConfirmModalError(`O motivo deve ter pelo menos ${minReasonLen} caracteres.`);
      return;
    }
    if (confirmModal.requireConfirmText && !confirmIrreversible) {
      setConfirmModalError('Marque a caixa confirmando que entendeu que a ação é irreversível.');
      return;
    }
    if (confirmModal.requireSlug && confirmSlugInput !== tenant?.slug) {
      setConfirmModalError(`Slug incorreto. Digite exatamente: ${tenant?.slug}`);
      return;
    }
    if (confirmModal.requireConfirmText && confirmTextInput !== confirmModal.requireConfirmText) {
      setConfirmModalError(`Digite exatamente: ${confirmModal.requireConfirmText}`);
      return;
    }
    if (confirmModal.requirePlan) {
      const planos = ['FREE', 'BASIC', 'PRO', 'ENTERPRISE'];
      if (!planos.includes(confirmPlanInput.toUpperCase())) {
        setConfirmModalError(`Plano inválido. Opções: ${planos.join(', ')}`);
        return;
      }
    }
    setConfirmModalRunning(true);
    setConfirmModalError(null);
    try {
      await confirmModal.onConfirm(confirmReason.trim(), {
        slug: confirmSlugInput,
        confirmText: confirmTextInput,
        plan: confirmPlanInput.toUpperCase(),
      });
      closeConfirm();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Erro ao executar ação';
      setConfirmModalError(msg);
    } finally {
      setConfirmModalRunning(false);
    }
  };

  useEffect(() => {
    setActiveTab('info');
    setRecipientTabVisited(false);
    loadData();
  }, [tenantId]);

  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);
      
      const [tenantData, funcionariosData, empresaData] = await Promise.all([
        superAdminService.getTenantDetails(tenantId),
        superAdminService.listTenantFuncionarios(tenantId),
        superAdminService.getEmpresaByTenant(tenantId).catch(() => null),
      ]);
      
      setTenant(tenantData);
      setFuncionarios(funcionariosData);
      setNome(tenantData.nome);
      setCnpj(tenantData.cnpj || '');
      if (empresaData) {
        setEmpresa(empresaData);
        setEmpresaForm({
          nomeFantasia: empresaData.nomeFantasia || '',
          razaoSocial: empresaData.razaoSocial || '',
          cnpj: empresaData.cnpj || '',
          telefone: empresaData.telefone || '',
          email: empresaData.email || '',
          endereco: empresaData.endereco || '',
        });
      }
    } catch (err: any) {
      setError(err.response?.data?.message || 'Erro ao carregar dados');
    } finally {
      setLoading(false);
    }
  };

  const loadHardDeleteEligibility = async () => {
    try {
      setHardDeleteEligibilityLoading(true);
      setHardDeleteEligibilityError(null);
      const result = await superAdminService.getHardDeleteEligibility(tenantId);
      setHardDeleteEligibility(result);
    } catch (err: any) {
      setHardDeleteEligibility(null);
      setHardDeleteEligibilityError(err.response?.data?.message || 'Erro ao carregar elegibilidade de hard delete');
    } finally {
      setHardDeleteEligibilityLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'acoes' && tenant) {
      loadHardDeleteEligibility();
    }
  }, [activeTab, tenantId, tenant?.id]);

  useEffect(() => {
    const auth = hardDeleteEligibility?.activeAuthorization;
    if (!auth?.expiresAt) return;

    const expiresAt = new Date(auth.expiresAt).getTime();
    const timer = window.setInterval(() => {
      const now = Date.now();
      setHardDeleteNow(now);
      if (expiresAt <= now) {
        window.clearInterval(timer);
        loadHardDeleteEligibility();
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [hardDeleteEligibility?.activeAuthorization?.id, hardDeleteEligibility?.activeAuthorization?.expiresAt]);

  const loadTimeline = async (page = 1, filters: ListTimelineFilters = timelineFilters) => {
    try {
      setTimelineLoading(true);
      const result = await tenantTimelineService.listTenantTimeline(tenantId, { ...filters, page, limit: 20 });
      setTimelineItems(result.items);
      setTimelineTotal(result.total);
      setTimelinePage(page);
    } catch {
      // silent
    } finally {
      setTimelineLoading(false);
    }
  };

  const loadAuditLogs = async (
    page = 1,
    filters: AuditLogFilters = auditFilters,
    search: string = auditSearch,
  ) => {
    try {
      setAuditLoading(true);
      const result = await superAdminAuditService.listTenantAuditLogs(tenantId, {
        ...filters,
        search: search || undefined,
        page,
        limit: 20,
      });
      setAuditLogs(result.items);
      setAuditTotal(result.total);
      setAuditPage(page);
    } catch {
      // silent
    } finally {
      setAuditLoading(false);
    }
  };

  const handleAddNote = async () => {
    if (!noteTitle.trim()) return;
    try {
      setNoteSaving(true);
      setNoteError(null);
      await tenantTimelineService.addManualNote(tenantId, { title: noteTitle, description: noteDesc || undefined, severity: noteSeverity });
      setNoteTitle('');
      setNoteDesc('');
      setNoteSeverity('info');
      setNoteModal(false);
      await loadTimeline(1);
    } catch (err: any) {
      setNoteError(err.response?.data?.message || 'Erro ao salvar nota');
    } finally {
      setNoteSaving(false);
    }
  };

  const loadHealth = async () => {
    if (health) return;
    try {
      setHealthLoading(true);
      const h = await superAdminService.getTenantHealth(tenantId);
      setHealth(h);
    } catch {
      setHealth(null);
    } finally {
      setHealthLoading(false);
    }
  };

  const handleAction = async (action: string, fn: () => Promise<any>) => {
    try {
      setActionRunning(action);
      setActionMsg(null);
      const result = await fn();
      setActionMsg({ type: 'success', text: result?.message || result?.emailStatus || 'Ação concluída com sucesso!' });
      await loadData();
      setHealth(null);
    } catch (err: any) {
      setActionMsg({ type: 'error', text: err.response?.data?.message || 'Erro ao executar ação' });
    } finally {
      setActionRunning(null);
    }
  };

  const handleSave = async () => {
    if (!tenant) return;
    
    try {
      setSaving(true);
      setError(null);
      
      await superAdminService.updateTenant(tenantId, { nome, cnpj });
      
      onUpdate();
      await loadData();
    } catch (err: any) {
      setError(err.response?.data?.message || 'Erro ao salvar');
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = () => {
    if (!novaSenha || novaSenha !== confirmarSenha) {
      setError('As senhas não coincidem');
      return;
    }
    if (novaSenha.length < 6) {
      setError('A senha deve ter pelo menos 6 caracteres');
      return;
    }
    openConfirm({
      title: 'Resetar Senha do Admin',
      description: `Isso irá redefinir a senha do administrador deste tenant. A ação é registrada no log de auditoria.`,
      variant: 'warning',
      requireReason: true,
      onConfirm: async (reason) => {
        const result = await superAdminService.resetAdminPassword(tenantId, novaSenha, reason);
        setResetSuccess(`Senha resetada com sucesso para: ${result.email}`);
        setNovaSenha('');
        setConfirmarSenha('');
        setError(null);
      },
    });
  };

  const handleDelete = () => {
    if (!tenant) return;
    openConfirm({
      title: 'Desativar Tenant',
      description: `O tenant "${tenant.nome}" será marcado como INATIVO. Pode ser reativado posteriormente. O DNS será removido.`,
      variant: 'warning',
      requireReason: true,
      onConfirm: async (reason) => {
        await superAdminService.deleteTenant(tenantId, reason);
        onUpdate();
        onClose();
      },
    });
  };

  const activeHardDeleteAuthorization = hardDeleteEligibility?.activeAuthorization ?? null;
  const hardDeleteReasons = hardDeleteEligibility?.reasons ?? [];
  const visibleHardDeleteReasons = activeHardDeleteAuthorization
    ? hardDeleteReasons.filter((reason) => reason !== ACTIVE_HARD_DELETE_AUTHORIZATION_REASON)
    : hardDeleteReasons;
  const isHardDeleteEnabled = !!hardDeleteEligibility?.canExecuteHardDelete && !saving && !hardDeleteEligibilityLoading;
  const canRequestHardDeleteAuthorization = !!hardDeleteEligibility?.canRequestAuthorization && !activeHardDeleteAuthorization;
  const hardDeleteBlockReason =
    hardDeleteEligibilityLoading
      ? 'Carregando elegibilidade...'
      : hardDeleteEligibilityError
        ? hardDeleteEligibilityError
        : hardDeleteReasons[0] ?? (!hardDeleteEligibility ? 'Consulte a elegibilidade pelo backend' : null);

  const formatBytes = (bytes?: number | null) => {
    if (!bytes) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let value = bytes;
    let unitIndex = 0;
    while (value >= 1024 && unitIndex < units.length - 1) {
      value /= 1024;
      unitIndex += 1;
    }
    return `${value.toFixed(value >= 10 || unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
  };

  const formatCountdown = (expiresAt?: string) => {
    if (!expiresAt) return '00:00';
    const remaining = Math.max(0, new Date(expiresAt).getTime() - hardDeleteNow);
    const totalSeconds = Math.floor(remaining / 1000);
    const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
    const seconds = (totalSeconds % 60).toString().padStart(2, '0');
    return `${minutes}:${seconds}`;
  };

  const canScheduleDeletion = !!tenant &&
    !isTenantDemo(tenant) &&
    (tenant.status === 'INATIVO' || tenant.status === 'SUSPENSO') &&
    !tenant.scheduledDeletionAt;

  const handleScheduleDeletion = () => {
    if (!tenant) return;
    openConfirm({
      title: '🗓️ Agendar Exclusão Permanente',
      description: `O tenant "${tenant.nome}" (slug: ${tenant.slug}) terá sua exclusão agendada para 15 dias a partir de hoje. NENHUM dado será apagado agora. Após o prazo, o backend poderá liberar autorização temporária se todas as proteções estiverem satisfeitas. Esta ação é registrada em auditoria.`,
      variant: 'warning',
      requireReason: true,
      onConfirm: async (reason) => {
        setSchedulingDeletion(true);
        try {
          const result: ScheduleDeletionResult = await superAdminService.scheduleTenantDeletion(tenantId, reason, 15);
          setActionMsg({ type: 'success', text: result.message });
          await loadData();
          onUpdate();
        } finally {
          setSchedulingDeletion(false);
        }
      },
    });
  };

  const handleAuthorizeHardDelete = () => {
    if (!tenant) return;
    openConfirm({
      title: 'Autorizar hard delete por 15 minutos',
      description: `Cria uma autorização temporária e de uso único para o tenant "${tenant.nome}" (slug: ${tenant.slug}). A execução final ainda depende das travas do backend e de uma confirmação separada.`,
      variant: 'danger',
      requireReason: true,
      requireSlug: true,
      requireConfirmText: 'AUTORIZAR HARD DELETE',
      minReasonLength: 10,
      onConfirm: async (reason, extra) => {
        await superAdminService.authorizeHardDelete(tenantId, {
          reason,
          confirmationToken: extra?.slug ?? '',
          confirmText: 'AUTORIZAR HARD DELETE',
          expiresInMinutes: 15,
        });
        setActionMsg({ type: 'success', text: 'Hard delete autorizado temporariamente por 15 minutos.' });
        await loadHardDeleteEligibility();
      },
    });
  };

  const handleRevokeHardDeleteAuthorization = () => {
    if (!tenant || !activeHardDeleteAuthorization) return;
    openConfirm({
      title: 'Revogar liberação de hard delete',
      description: `Revoga a autorização temporária ativa para "${tenant.nome}". O hard delete final voltará a ficar bloqueado.`,
      variant: 'warning',
      onConfirm: async () => {
        await superAdminService.revokeHardDeleteAuthorization(tenantId, {
          reason: 'Revogação manual pelo Super Admin',
        });
        setActionMsg({ type: 'success', text: 'Autorização de hard delete revogada.' });
        await loadHardDeleteEligibility();
      },
    });
  };

  const handleHardDelete = () => {
    if (!tenant) return;
    openConfirm({
      title: '⚠️ Deletar Permanentemente',
      description: `ATENÇÃO: Esta ação é IRREVERSÍVEL e não pode ser desfeita. Todos os dados do tenant "${tenant.nome}" (slug: ${tenant.slug}) serão removidos permanentemente: funcionários, comandas, pedidos, mesas, produtos, empresa e registros de auditoria.`,
      variant: 'danger',
      requireReason: true,
      requireSlug: true,
      requireConfirmText: 'EXCLUIR DEFINITIVAMENTE',
      onConfirm: async (reason, extra) => {
        try {
          const result = await superAdminService.hardDeleteTenant(
            tenantId,
            extra?.slug ?? '',
            extra?.confirmText ?? '',
            reason,
          );
          setActionMsg({ type: 'success', text: `Tenant "${result.tenantNome ?? tenant.nome}" excluído permanentemente.` });
          onUpdate();
          onClose();
        } catch (err) {
          await loadHardDeleteEligibility();
          throw err;
        }
      },
    });
  };

  const buscarCep = async (cep: string) => {
    const cepLimpo = cep.replace(/\D/g, '');
    if (cepLimpo.length !== 8) return;
    setCepLoading(true);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${cepLimpo}/json/`);
      const data = await res.json();
      if (!data.erro) {
        const endereco = `${data.logradouro}, ${data.bairro}, ${data.localidade} - ${data.uf}`;
        setEmpresaForm(prev => ({ ...prev, endereco }));
      }
    } catch {}
    finally { setCepLoading(false); }
  };

  const handleSaveEmpresa = () => {
    openConfirm({
      title: 'Atualizar Dados da Empresa',
      description: 'Informe o motivo da atualização para rastreabilidade no log de auditoria.',
      variant: 'info',
      requireReason: true,
      onConfirm: async (reason) => {
        setSavingEmpresa(true);
        try {
          await superAdminService.updateEmpresaByTenant(tenantId, { ...empresaForm, reason });
          setResetSuccess('Dados da empresa atualizados com sucesso!');
          setTimeout(() => setResetSuccess(null), 3000);
          setError(null);
        } finally {
          setSavingEmpresa(false);
        }
      },
    });
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const generatePassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    let password = '';
    for (let i = 0; i < 10; i++) {
      password += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setNovaSenha(password);
    setConfirmarSenha(password);
  };


  const getCargoBadge = (cargo: string) => {
    const styles: Record<string, string> = {
      ADMIN: 'bg-purple-100 text-purple-800',
      GERENTE: 'bg-blue-100 text-blue-800',
      CAIXA: 'bg-green-100 text-green-800',
      GARCOM: 'bg-yellow-100 text-yellow-800',
      COZINHEIRO: 'bg-orange-100 text-orange-800',
    };
    return styles[cargo] || 'bg-gray-100 text-gray-800';
  };

  const renderHardDeleteAuthorizationPanel = () => {
    const deletionReport = hardDeleteEligibility?.deletionReport;
    const storageReport = hardDeleteEligibility?.storageReport;
    const backupStatus = hardDeleteEligibility?.backupStatus;
    const blockedUnsafeObjects = storageReport?.blockedUnsafeObjects ?? [];
    const storageExamples = storageReport?.examples ?? [];

    return (
      <div className="space-y-3">
        <div className="p-3 border border-red-200 rounded-lg bg-red-50/40 dark:bg-red-900/10 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-red-700 dark:text-red-400 flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5" />
                Controle de hard delete
              </p>
              <p className="text-xs text-gray-500 mt-0.5">
                Frontend consulta o backend para elegibilidade, autorização temporária e execução final.
              </p>
            </div>
            <button
              type="button"
              onClick={loadHardDeleteEligibility}
              disabled={hardDeleteEligibilityLoading}
              className="p-1.5 rounded hover:bg-red-100 dark:hover:bg-red-900/30 disabled:opacity-50"
              title="Atualizar elegibilidade"
            >
              {hardDeleteEligibilityLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            </button>
          </div>

          {hardDeleteEligibilityLoading && (
            <div className="flex items-center gap-2 text-xs text-gray-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Carregando elegibilidade...
            </div>
          )}

          {hardDeleteEligibilityError && (
            <div className="p-2 rounded border border-red-200 bg-red-50 text-xs text-red-700 dark:bg-red-900/20 dark:border-red-800 dark:text-red-300">
              {hardDeleteEligibilityError}
            </div>
          )}

          {visibleHardDeleteReasons.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-semibold text-gray-700 dark:text-gray-300">Condições retornadas pelo backend</p>
              <ul className="space-y-1">
                {visibleHardDeleteReasons.map((reason) => (
                  <li key={reason} className="flex items-start gap-2 text-xs text-gray-600 dark:text-gray-300">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-500 mt-0.5 flex-shrink-0" />
                    <span>{reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {activeHardDeleteAuthorization && (
            <div className="p-2 rounded border border-green-200 bg-green-50 text-xs text-green-800 dark:bg-green-900/20 dark:border-green-800 dark:text-green-300">
              <p className="text-xs font-semibold uppercase tracking-wide mb-1">Estado da autorização</p>
              <p className="font-semibold">Hard delete autorizado temporariamente.</p>
              <p>
                Expira em {formatCountdown(activeHardDeleteAuthorization.expiresAt)}
                {activeHardDeleteAuthorization.requestedByEmail ? ` - autorizado por ${activeHardDeleteAuthorization.requestedByEmail}` : ''}
              </p>
              {activeHardDeleteAuthorization.reason && (
                <p>Motivo: {activeHardDeleteAuthorization.reason}</p>
              )}
              <p>Essa autorização expira e só pode ser usada uma vez.</p>
            </div>
          )}

          {deletionReport && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                Relatório de exclusão ({deletionReport.totalRows ?? 0} registros)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(deletionReport.items ?? []).filter(item => item.count > 0).slice(0, 10).map(item => (
                  <div key={item.table} className="flex justify-between gap-3 rounded border bg-white dark:bg-gray-800 px-2 py-1 text-xs">
                    <span className="font-mono text-gray-600 dark:text-gray-300 truncate">{item.table}</span>
                    <span className="font-semibold text-red-600">{item.count}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {storageReport && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-gray-700 dark:text-gray-300">Storage report</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <div className="rounded border bg-white dark:bg-gray-800 px-2 py-1">
                  <p className="text-gray-500">Prefix</p>
                  <p className="font-mono truncate">{storageReport.prefix || 'indisponível'}</p>
                </div>
                <div className="rounded border bg-white dark:bg-gray-800 px-2 py-1">
                  <p className="text-gray-500">Objetos</p>
                  <p className="font-semibold">{storageReport.objectCount ?? 0}</p>
                </div>
                <div className="rounded border bg-white dark:bg-gray-800 px-2 py-1">
                  <p className="text-gray-500">Tamanho</p>
                  <p className="font-semibold">{formatBytes(storageReport.totalBytes)}</p>
                </div>
              </div>
              {storageExamples.length > 0 && (
                <div className="text-xs">
                  <p className="text-gray-500 mb-1">Exemplos</p>
                  <div className="space-y-1">
                    {storageExamples.slice(0, 5).map(example => (
                      <p key={example} className="font-mono rounded bg-white dark:bg-gray-800 px-2 py-1 truncate">{example}</p>
                    ))}
                  </div>
                </div>
              )}
              {blockedUnsafeObjects.length > 0 && (
                <div className="p-2 rounded border border-red-200 bg-red-50 text-xs text-red-700 dark:bg-red-900/20 dark:border-red-800 dark:text-red-300">
                  <p className="font-semibold">Objetos inseguros bloqueando exclusão</p>
                  {blockedUnsafeObjects.slice(0, 5).map(object => (
                    <p key={object} className="font-mono truncate">{object}</p>
                  ))}
                </div>
              )}
            </div>
          )}

          {backupStatus && (
            <div className="rounded border bg-white dark:bg-gray-800 px-2 py-1 text-xs">
              <p className="font-semibold text-gray-700 dark:text-gray-300">Backup status</p>
              <p className="text-gray-600 dark:text-gray-400">
                {backupStatus.status === 'ok'
                  ? backupStatus.message || 'Backup OK'
                  : backupStatus.message || 'Backup não integrado neste fluxo'}
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!!actionRunning || hardDeleteEligibilityLoading || !canRequestHardDeleteAuthorization}
              onClick={handleAuthorizeHardDelete}
              className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
              title={!canRequestHardDeleteAuthorization ? hardDeleteBlockReason ?? 'Autorização indisponível' : undefined}
            >
              <ShieldCheck className="h-4 w-4" />
              Autorizar hard delete por 15 minutos
            </button>
            <button
              type="button"
              disabled={!!actionRunning || hardDeleteEligibilityLoading || !activeHardDeleteAuthorization}
              onClick={handleRevokeHardDeleteAuthorization}
              className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-amber-300 text-amber-700 text-sm font-medium hover:bg-amber-50 dark:hover:bg-amber-900/20 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Ban className="h-4 w-4" />
              Revogar liberação
            </button>
          </div>
        </div>

        <button
          disabled={!!actionRunning || !isHardDeleteEnabled}
          onClick={handleHardDelete}
          title={hardDeleteBlockReason ?? undefined}
          className="w-full flex items-center gap-3 p-3 text-left border border-red-300 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Trash2 className="h-5 w-5 text-red-600" />
          <div>
            <p className="font-medium text-sm text-red-700 dark:text-red-400">Deletar Permanentemente</p>
            <p className="text-xs text-gray-500">
              {isHardDeleteEnabled
                ? 'IRREVERSÍVEL - backend liberou a execução final'
                : hardDeleteBlockReason
                  ? `Bloqueado: ${hardDeleteBlockReason}`
                  : 'Bloqueado pelo backend'}
            </p>
          </div>
        </button>
      </div>
    );
  };

  const renderOriginalModal = () => {
  if (loading) {
    return (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
        <div className="bg-white dark:bg-gray-800 rounded-lg p-8">
          <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto" />
          <p className="mt-4 text-gray-600 dark:text-gray-400">Carregando...</p>
        </div>
      </div>
    );
  }

  if (!tenant) {
    return (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
        <div className="bg-white dark:bg-gray-800 rounded-lg p-8">
          <p className="text-red-600">Tenant não encontrado</p>
          <button onClick={onClose} className="mt-4 px-4 py-2 bg-gray-200 rounded">
            Fechar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-lg w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b dark:border-gray-700">
          <div className="flex items-center gap-3">
            <Building2 className="h-6 w-6 text-primary" />
            <div>
              <h2 className="text-xl font-bold">{tenant.nome}</h2>
              <p className="text-sm text-gray-500">{tenant.slug}.pubsystem.com.br</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div role="tablist" aria-label="Detalhes do tenant" className="flex overflow-x-auto border-b dark:border-gray-700">
          {([
            { key: 'info', label: 'Informações', icon: Building2 },
            { key: 'saude', label: 'Saúde', icon: Heart },
            { key: 'destinatarios', label: 'Destinatários', icon: Mail },
            { key: 'acoes', label: 'Ações', icon: Zap },
            { key: 'funcionarios', label: `Funcionários (${funcionarios.length})`, icon: Users },
            { key: 'empresa', label: 'Empresa', icon: Building2 },
            { key: 'senha', label: 'Resetar Senha', icon: Key },
            { key: 'timeline', label: 'Timeline', icon: Clock },
            { key: 'auditoria', label: 'Auditoria', icon: ShieldCheck },
          ] as const).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              role="tab"
              aria-selected={activeTab === key}
              onClick={() => {
                setActiveTab(key);
                if (key === 'destinatarios') setRecipientTabVisited(true);
                if (key === 'saude') loadHealth();
                if (key === 'timeline') loadTimeline(1);
                if (key === 'auditoria') loadAuditLogs(1, {}, '');
              }}
              className={`whitespace-nowrap px-4 py-3 font-medium text-sm ${
                activeTab === key
                  ? 'border-b-2 border-primary text-primary'
                  : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
            >
              <Icon className="h-4 w-4 inline mr-1" />
              {label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4">
          {error && (
            <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              {error}
            </div>
          )}

          {recipientTabVisited && <div hidden={activeTab !== 'destinatarios'}><RecipientManagementSection tenantId={tenant.id} /></div>}

          {/* Tab: Informações */}
          {activeTab === 'info' && (
            <div className="space-y-6">
              {/* Stats Cards */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="bg-gray-50 dark:bg-gray-700 p-4 rounded-lg">
                  <div className="flex items-center gap-2 text-gray-500 text-sm">
                    <ShoppingCart className="h-4 w-4" />
                    Pedidos Hoje
                  </div>
                  <div className="text-2xl font-bold mt-1">{tenant.stats.pedidosHoje}</div>
                </div>
                <div className="bg-gray-50 dark:bg-gray-700 p-4 rounded-lg">
                  <div className="flex items-center gap-2 text-gray-500 text-sm">
                    <CreditCard className="h-4 w-4" />
                    Comandas Abertas
                  </div>
                  <div className="text-2xl font-bold mt-1">{tenant.stats.comandasAbertas}</div>
                </div>
                <div className="bg-gray-50 dark:bg-gray-700 p-4 rounded-lg">
                  <div className="flex items-center gap-2 text-gray-500 text-sm">
                    <Users className="h-4 w-4" />
                    Funcionários
                  </div>
                  <div className="text-2xl font-bold mt-1">{tenant.stats.funcionariosAtivos}</div>
                </div>
                <div className="bg-gray-50 dark:bg-gray-700 p-4 rounded-lg">
                  <div className="flex items-center gap-2 text-gray-500 text-sm">
                    <ShoppingCart className="h-4 w-4" />
                    Total Pedidos
                  </div>
                  <div className="text-2xl font-bold mt-1">{tenant.stats.totalPedidos}</div>
                </div>
              </div>

              {/* Status, Plano e Lifecycle */}
              <div className="flex flex-wrap gap-4">
                <div>
                  <span className="text-sm text-gray-500">Status:</span>
                  {(() => {
                    const ds = getTenantDisplayStatus(tenant);
                    return (
                      <span className={`ml-2 px-2 py-1 text-xs font-medium rounded-full ${ds.badgeClass}`}>
                        {ds.label}
                      </span>
                    );
                  })()}
                </div>
                <div>
                  <span className="text-sm text-gray-500">Plano:</span>
                  <span className="ml-2 px-2 py-1 text-xs font-medium rounded-full bg-purple-100 text-purple-800">
                    {tenant.plano}
                  </span>
                </div>
                <div>
                  <span className="text-sm text-gray-500">Trial:</span>
                  <span className="ml-2 text-sm">
                    {isTenantDemo(tenant)
                      ? <span className="text-purple-500 text-xs font-medium">Não aplicável (Demo)</span>
                      : <span className="text-xs">{getTenantTrialDisplay(tenant)}</span>
                    }
                  </span>
                </div>
                {isTenantDemo(tenant) && (
                  <div className="flex items-center gap-1">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-full bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-300">
                      <Shield className="h-3 w-3" />
                      DEMO INTERNO
                    </span>
                    <span className="text-xs text-gray-400">Suspensão e exclusão desabilitadas</span>
                  </div>
                )}
                <div className="flex items-center gap-1 text-sm text-gray-500">
                  <Calendar className="h-4 w-4" />
                  Criado em: {new Date(tenant.createdAt).toLocaleDateString('pt-BR')}
                </div>
              </div>

              {/* Admin Info */}
              {tenant.admin && (
                <div className="p-4 bg-purple-50 dark:bg-purple-900/20 rounded-lg">
                  <h4 className="font-medium text-purple-800 dark:text-purple-200 flex items-center gap-2 mb-3">
                    <Shield className="h-4 w-4" />
                    Administrador do Tenant
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                    <div>
                      <span className="text-gray-500">Nome:</span>
                      <span className="ml-2 font-medium">{tenant.admin.nome}</span>
                    </div>
                    <div>
                      <span className="text-gray-500">Email:</span>
                      <span className="ml-2 font-medium">{tenant.admin.email}</span>
                    </div>
                    {tenant.admin.telefone && (
                      <div>
                        <span className="text-gray-500">Telefone:</span>
                        <span className="ml-2 font-medium">{tenant.admin.telefone}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {!tenant.admin && (
                <div className="p-4 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg">
                  <div className="flex items-center gap-2 text-yellow-800 dark:text-yellow-200">
                    <AlertTriangle className="h-4 w-4" />
                    <span className="font-medium">Nenhum administrador encontrado para este tenant</span>
                  </div>
                </div>
              )}

              {/* Form */}
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-1">Nome da Empresa</label>
                  <input
                    type="text"
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    className="w-full px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">CNPJ</label>
                  <input
                    type="text"
                    value={cnpj}
                    onChange={(e) => setCnpj(e.target.value)}
                    placeholder="00.000.000/0000-00"
                    className="w-full px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Slug (URL)</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={tenant.slug}
                      disabled
                      className="flex-1 px-3 py-2 border rounded-lg bg-gray-100 dark:bg-gray-600 dark:border-gray-600"
                    />
                    <button
                      onClick={() => copyToClipboard(`https://${tenant.slug}.pubsystem.com.br`)}
                      className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"
                      title="Copiar URL"
                    >
                      {copied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </div>

              {/* Save Button */}
              <div className="flex justify-between pt-4 border-t dark:border-gray-700">
                <div className="flex gap-2">
                  <button
                    onClick={handleDelete}
                    disabled={saving}
                    className="flex items-center gap-2 px-4 py-2 text-orange-600 hover:bg-orange-50 dark:hover:bg-orange-900/20 rounded-lg"
                    title="Desativa o tenant (pode ser reativado)"
                  >
                    <Trash2 className="h-4 w-4" />
                    Desativar
                  </button>
                  {canScheduleDeletion && (
                    <button
                      onClick={handleScheduleDeletion}
                      disabled={saving || schedulingDeletion}
                      className="flex items-center gap-2 px-4 py-2 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"
                      title="Agenda exclusão permanente para 15 dias — não apaga dados agora"
                    >
                      <Calendar className="h-4 w-4" />
                      Agendar Exclusão
                    </button>
                  )}
                  <button
                    onClick={handleHardDelete}
                    disabled={!isHardDeleteEnabled}
                    className="flex items-center gap-2 px-4 py-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"
                    title={hardDeleteBlockReason ?? 'Remove permanentemente todos os dados (IRREVERSÍVEL)'}
                  >
                    <Trash2 className="h-4 w-4" />
                    Deletar Permanente
                  </button>
                </div>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="flex items-center gap-2 px-4 py-2 bg-primary text-white rounded-lg hover:bg-primary/90 disabled:opacity-50"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  Salvar Alterações
                </button>
              </div>
            </div>
          )}

          {/* Tab: Empresa */}
          {activeTab === 'empresa' && (
            <div className="space-y-4">
              {!empresa ? (
                <div className="p-4 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg text-yellow-800 dark:text-yellow-200">
                  Nenhuma empresa vinculada encontrada para este tenant.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="block text-sm font-medium">Nome Fantasia</label>
                      <input
                        type="text"
                        value={empresaForm.nomeFantasia}
                        onChange={(e) => setEmpresaForm(p => ({ ...p, nomeFantasia: e.target.value }))}
                        className="w-full px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium">Razão Social</label>
                      <input
                        type="text"
                        value={empresaForm.razaoSocial}
                        onChange={(e) => setEmpresaForm(p => ({ ...p, razaoSocial: e.target.value }))}
                        className="w-full px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium">CNPJ</label>
                      <input
                        type="text"
                        value={empresaForm.cnpj}
                        onChange={(e) => setEmpresaForm(p => ({ ...p, cnpj: e.target.value }))}
                        placeholder="00.000.000/0000-00"
                        className="w-full px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium">Telefone</label>
                      <input
                        type="text"
                        value={empresaForm.telefone}
                        onChange={(e) => setEmpresaForm(p => ({ ...p, telefone: e.target.value }))}
                        placeholder="(XX) XXXXX-XXXX"
                        className="w-full px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium">E-mail</label>
                      <input
                        type="email"
                        value={empresaForm.email}
                        onChange={(e) => setEmpresaForm(p => ({ ...p, email: e.target.value }))}
                        placeholder="contato@empresa.com"
                        className="w-full px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium">CEP (busca automática)</label>
                      <div className="relative">
                        <input
                          type="text"
                          placeholder="00000-000"
                          maxLength={9}
                          className="w-full px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600 pr-8"
                          onChange={(e) => buscarCep(e.target.value)}
                        />
                        {cepLoading && (
                          <Loader2 className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-amber-500" />
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-sm font-medium">Endereço completo</label>
                    <input
                      type="text"
                      value={empresaForm.endereco}
                      onChange={(e) => setEmpresaForm(p => ({ ...p, endereco: e.target.value }))}
                      placeholder="Rua, Número, Bairro, Cidade - UF"
                      className="w-full px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600"
                    />
                    <p className="text-xs text-gray-400">Preenchido automaticamente pelo CEP ou edite manualmente</p>
                  </div>
                  <button
                    onClick={handleSaveEmpresa}
                    disabled={savingEmpresa}
                    className="flex items-center gap-2 px-4 py-2 bg-primary text-white rounded-lg hover:bg-primary/90 disabled:opacity-50"
                  >
                    {savingEmpresa ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    Salvar Dados da Empresa
                  </button>
                </>
              )}
            </div>
          )}

          {/* Tab: Funcionários */}
          {activeTab === 'funcionarios' && (
            <div className="space-y-4">
              {funcionarios.length === 0 ? (
                <div className="text-center py-8 text-gray-500">
                  Nenhum funcionário cadastrado
                </div>
              ) : (
                <div className="space-y-2">
                  {funcionarios.map((func) => (
                    <div
                      key={func.id}
                      className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-700 rounded-lg"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-primary/10 rounded-full flex items-center justify-center">
                          <User className="h-5 w-5 text-primary" />
                        </div>
                        <div>
                          <div className="font-medium">{func.nome}</div>
                          <div className="text-sm text-gray-500 flex items-center gap-1">
                            <Mail className="h-3 w-3" />
                            {func.email}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-1 text-xs font-medium rounded-full ${getCargoBadge(func.cargo)}`}>
                          {func.cargo}
                        </span>
                        <span className={`px-2 py-1 text-xs font-medium rounded-full ${
                          func.status === 'ATIVO' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-800'
                        }`}>
                          {func.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Tab: Saúde */}
          {activeTab === 'saude' && (
            <div className="space-y-4">
              {healthLoading && (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="h-8 w-8 animate-spin text-primary" />
                  <span className="ml-3 text-gray-500">Calculando saúde...</span>
                </div>
              )}
              {!healthLoading && !health && (
                <div className="text-center py-8">
                  <button
                    onClick={loadHealth}
                    className="flex items-center gap-2 mx-auto px-4 py-2 border rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700"
                  >
                    <Activity className="h-4 w-4" />
                    Carregar Diagnóstico
                  </button>
                </div>
              )}
              {!healthLoading && health && (
                <>
                  {/* Score */}
                  <div className="flex items-center gap-4 p-4 rounded-xl border bg-gray-50 dark:bg-gray-700/50">
                    <div className={`w-16 h-16 rounded-full flex items-center justify-center text-xl font-bold text-white ${
                      health.healthScore >= 80 ? 'bg-green-500' : health.healthScore >= 50 ? 'bg-amber-500' : 'bg-red-500'
                    }`}>
                      {health.healthScore}
                    </div>
                    <div>
                      <p className="font-semibold text-lg">Health Score</p>
                      <p className="text-sm text-gray-500">
                        {health.healthScore >= 80 ? '✅ Saudável' : health.healthScore >= 50 ? '⚠️ Atenção' : '🔴 Crítico'}
                      </p>
                    </div>
                    <button onClick={() => { setHealth(null); loadHealth(); }} className="ml-auto p-2 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg">
                      <RefreshCw className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Métricas */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {[
                      { label: 'Empresa', value: health.empresaEncontrada ? '✅' : '❌', sub: health.empresaEncontrada ? 'encontrada' : 'não encontrada' },
                      { label: 'Admin', value: health.adminEncontrado ? '✅' : '❌', sub: health.adminEncontrado ? 'encontrado' : 'não encontrado' },
                      { label: 'Funcionários', value: String(health.totalFuncionarios), sub: 'cadastrados' },
                      { label: 'Produtos', value: String(health.totalProdutos), sub: 'no cardápio' },
                      { label: 'Mesas', value: String(health.totalMesas), sub: 'cadastradas' },
                      { label: 'Comandas', value: String(health.comandasAbertas), sub: 'abertas' },
                      { label: 'Pedidos Hoje', value: String(health.pedidosHoje), sub: 'registrados' },
                      { label: 'Último Pedido', value: health.ultimoPedido ? new Date(health.ultimoPedido).toLocaleDateString('pt-BR') : '—', sub: health.ultimoPedido ? new Date(health.ultimoPedido).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'sem pedidos' },
                    ].map(m => (
                      <div key={m.label} className="p-3 bg-gray-50 dark:bg-gray-700 rounded-lg">
                        <p className="text-xs text-gray-500 mb-1">{m.label}</p>
                        <p className="text-lg font-bold">{m.value}</p>
                        <p className="text-xs text-gray-400">{m.sub}</p>
                      </div>
                    ))}
                  </div>

                  {/* Alertas */}
                  {health.alerts.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="font-medium text-sm text-gray-600 dark:text-gray-400">Alertas</h4>
                      {health.alerts.map((alert) => {
                        const colors: Record<AlertSeverity, string> = {
                          critical: 'bg-red-50 border-red-200 dark:bg-red-900/20 dark:border-red-800',
                          warning: 'bg-amber-50 border-amber-200 dark:bg-amber-900/20 dark:border-amber-800',
                          info: 'bg-blue-50 border-blue-200 dark:bg-blue-900/20 dark:border-blue-800',
                        };
                        const textColors: Record<AlertSeverity, string> = {
                          critical: 'text-red-800 dark:text-red-200',
                          warning: 'text-amber-800 dark:text-amber-200',
                          info: 'text-blue-800 dark:text-blue-200',
                        };
                        return (
                          <div key={alert.code} className={`p-3 rounded-lg border ${colors[alert.severity]}`}>
                            <div className={`font-medium text-sm ${textColors[alert.severity]}`}>{alert.title}</div>
                            <div className="text-xs text-gray-600 dark:text-gray-400 mt-1">{alert.description}</div>
                            <div className="text-xs text-gray-500 dark:text-gray-500 mt-1">💡 {alert.suggestedAction}</div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Tab: Ações */}
          {activeTab === 'acoes' && tenant && (
            <div className="space-y-4">
              {actionMsg && (
                <div className={`p-3 rounded-lg flex items-center gap-2 text-sm ${
                  actionMsg.type === 'success'
                    ? 'bg-green-50 text-green-800 dark:bg-green-900/20 dark:text-green-200'
                    : 'bg-red-50 text-red-800 dark:bg-red-900/20 dark:text-red-200'
                }`}>
                  {actionMsg.type === 'success' ? <CheckCircle className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                  {actionMsg.text}
                </div>
              )}

              <div className="space-y-2">
                <h4 className="font-medium text-sm text-gray-500 uppercase tracking-wide">Comunicação</h4>
                <button
                  disabled={!!actionRunning}
                  onClick={() => openConfirm({
                    title: 'Reenviar E-mail de Boas-Vindas',
                    description: 'Reenvia o e-mail de onboarding para o admin do tenant.',
                    variant: 'info',
                    requireReason: false,
                    onConfirm: async (reason) => {
                      const result = await superAdminService.resendWelcomeEmail(tenantId, reason || undefined);
                      setActionMsg({ type: 'success', text: `E-mail enviado (${result.emailStatus})` });
                    },
                  })}
                  className="w-full flex items-center gap-3 p-3 text-left border rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
                >
                  {actionRunning === 'resend' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5 text-blue-500" />}
                  <div>
                    <p className="font-medium text-sm">Reenviar E-mail de Boas-Vindas</p>
                    <p className="text-xs text-gray-500">Reenvia o e-mail de onboarding para o admin</p>
                  </div>
                </button>
                <button
                  disabled={!!actionRunning}
                  onClick={() => openConfirm({
                    title: 'Gerar Link de Senha',
                    description: 'Gera um link seguro para o admin definir a senha. Registrado em auditoria.',
                    variant: 'info',
                    requireReason: false,
                    onConfirm: async (reason) => {
                      const result = await superAdminService.generatePasswordLink(tenantId, undefined, reason || undefined);
                      setActionMsg({ type: 'success', text: `Link gerado${result.emailSent ? ' e e-mail enviado' : ''}: ${result.url}` });
                    },
                  })}
                  className="w-full flex items-center gap-3 p-3 text-left border rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
                >
                  {actionRunning === 'link' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Link className="h-5 w-5 text-purple-500" />}
                  <div>
                    <p className="font-medium text-sm">Gerar Link de Definição de Senha</p>
                    <p className="text-xs text-gray-500">Cria link seguro para o admin definir a senha</p>
                  </div>
                </button>
              </div>

              <div className="space-y-2">
                <h4 className="font-medium text-sm text-gray-500 uppercase tracking-wide">Status</h4>
                {tenant.status !== 'SUSPENSO' ? (
                  <button
                    disabled={!!actionRunning || isTenantDemo(tenant)}
                    title={isTenantDemo(tenant) ? 'Demo Interno — suspensão desabilitada' : undefined}
                    onClick={() => openConfirm({
                      title: 'Suspender Tenant',
                      description: `O acesso do tenant "${tenant.nome}" será bloqueado imediatamente. Todos os usuários perderão acesso.`,
                      variant: 'danger',
                      requireReason: true,
                      onConfirm: async (reason) => {
                        await superAdminService.suspendTenant(tenantId, reason);
                        setActionMsg({ type: 'success', text: 'Tenant suspenso com sucesso.' });
                        await loadData();
                        setHealth(null);
                      },
                    })}
                    className="w-full flex items-center gap-3 p-3 text-left border border-red-200 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {actionRunning === 'suspend' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Ban className="h-5 w-5 text-red-500" />}
                    <div>
                      <p className="font-medium text-sm text-red-700 dark:text-red-400">Suspender Tenant</p>
                      <p className="text-xs text-gray-500">Bloqueia o acesso imediatamente</p>
                    </div>
                  </button>
                ) : (
                  <button
                    disabled={!!actionRunning}
                    onClick={() => openConfirm({
                      title: 'Reativar Tenant',
                      description: `O acesso do tenant "${tenant.nome}" será restaurado.`,
                      variant: 'info',
                      requireReason: true,
                      onConfirm: async (reason) => {
                        await superAdminService.reactivateTenant(tenantId, reason);
                        setActionMsg({ type: 'success', text: 'Tenant reativado com sucesso.' });
                        await loadData();
                        setHealth(null);
                      },
                    })}
                    className="w-full flex items-center gap-3 p-3 text-left border border-green-200 rounded-lg hover:bg-green-50 dark:hover:bg-green-900/20 disabled:opacity-50"
                  >
                    {actionRunning === 'reactivate' ? <Loader2 className="h-5 w-5 animate-spin" /> : <CheckCircle className="h-5 w-5 text-green-500" />}
                    <div>
                      <p className="font-medium text-sm text-green-700 dark:text-green-400">Reativar Tenant</p>
                      <p className="text-xs text-gray-500">Restaura o acesso normal</p>
                    </div>
                  </button>
                )}
                <button
                  disabled={!!actionRunning}
                  onClick={() => openConfirm({
                    title: 'Alterar Plano',
                    description: `Plano atual: ${tenant.plano}. Informe o novo plano e o motivo da alteração.`,
                    variant: 'warning',
                    requireReason: true,
                    requirePlan: true,
                    currentPlan: tenant.plano,
                    onConfirm: async (reason, extra) => {
                      await superAdminService.changePlan(tenantId, extra?.plan ?? '', reason);
                      setActionMsg({ type: 'success', text: `Plano alterado para ${extra?.plan}.` });
                      await loadData();
                    },
                  })}
                  className="w-full flex items-center gap-3 p-3 text-left border rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
                >
                  {actionRunning === 'plan' ? <Loader2 className="h-5 w-5 animate-spin" /> : <CreditCard className="h-5 w-5 text-amber-500" />}
                  <div>
                    <p className="font-medium text-sm">Alterar Plano</p>
                    <p className="text-xs text-gray-500">Plano atual: {tenant.plano}</p>
                  </div>
                </button>
              </div>

              <div className="space-y-2">
                <h4 className="font-medium text-sm text-gray-500 uppercase tracking-wide">Zona de Perigo</h4>
                <button
                  disabled={!!actionRunning}
                  onClick={handleDelete}
                  className="w-full flex items-center gap-3 p-3 text-left border border-orange-200 rounded-lg hover:bg-orange-50 dark:hover:bg-orange-900/20 disabled:opacity-50"
                >
                  <Trash2 className="h-5 w-5 text-orange-500" />
                  <div>
                    <p className="font-medium text-sm text-orange-700 dark:text-orange-400">Desativar Tenant</p>
                    <p className="text-xs text-gray-500">Soft delete — pode ser reativado</p>
                  </div>
                </button>
                {canScheduleDeletion && (
                  <button
                    disabled={!!actionRunning || schedulingDeletion}
                    onClick={handleScheduleDeletion}
                    className="w-full flex items-center gap-3 p-3 text-left border border-amber-300 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-900/20 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Calendar className="h-5 w-5 text-amber-600" />
                    <div>
                      <p className="font-medium text-sm text-amber-700 dark:text-amber-400">Agendar Exclusão</p>
                      <p className="text-xs text-gray-500">Define prazo de 15 dias — não apaga dados agora</p>
                    </div>
                  </button>
                )}
                {tenant?.scheduledDeletionAt && !isTenantDemo(tenant) && (
                  <div className="p-3 border border-red-200 rounded-lg bg-red-50/40 dark:bg-red-900/10">
                    <p className="text-xs font-medium text-red-700 dark:text-red-400 flex items-center gap-1">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Exclusão agendada para {new Date(tenant.scheduledDeletionAt).toLocaleDateString('pt-BR')}
                    </p>
                    {new Date(tenant.scheduledDeletionAt) > new Date() ? (
                      <p className="text-xs text-gray-500 mt-0.5">Aguardando o prazo para liberar o hard delete.</p>
                    ) : (
                      <p className="text-xs text-gray-500 mt-0.5">Prazo vencido — consulte a elegibilidade do backend abaixo.</p>
                    )}
                  </div>
                )}
                {renderHardDeleteAuthorizationPanel()}
              </div>
            </div>
          )}

          {/* Tab: Resetar Senha */}
          {activeTab === 'senha' && (
            <div className="space-y-6">
              <div className="bg-yellow-50 dark:bg-yellow-900/20 p-4 rounded-lg">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="h-5 w-5 text-yellow-600 mt-0.5" />
                  <div>
                    <h4 className="font-medium text-yellow-800 dark:text-yellow-200">Atenção</h4>
                    <p className="text-sm text-yellow-700 dark:text-yellow-300">
                      Esta ação irá resetar a senha do administrador principal deste tenant.
                      O admin receberá a nova senha e deverá alterá-la no primeiro acesso.
                    </p>
                  </div>
                </div>
              </div>

              {resetSuccess && (
                <div className="p-4 bg-green-50 text-green-700 rounded-lg flex items-center gap-2">
                  <Check className="h-5 w-5" />
                  {resetSuccess}
                </div>
              )}

              {/* Admin do tenant */}
              {funcionarios.filter(f => f.cargo === 'ADMIN').map((admin) => (
                <div key={admin.id} className="p-4 bg-gray-50 dark:bg-gray-700 rounded-lg">
                  <div className="flex items-center gap-3">
                    <Shield className="h-8 w-8 text-purple-600" />
                    <div>
                      <div className="font-medium">{admin.nome}</div>
                      <div className="text-sm text-gray-500">{admin.email}</div>
                    </div>
                  </div>
                </div>
              ))}

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-1">Nova Senha</label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={novaSenha}
                        onChange={(e) => setNovaSenha(e.target.value)}
                        placeholder="Mínimo 6 caracteres"
                        className="w-full px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600 pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 hover:bg-gray-100 dark:hover:bg-gray-600 rounded"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <button
                      onClick={generatePassword}
                      className="px-3 py-2 border rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700"
                      title="Gerar senha aleatória"
                    >
                      <RefreshCw className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Confirmar Senha</label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={confirmarSenha}
                    onChange={(e) => setConfirmarSenha(e.target.value)}
                    placeholder="Digite novamente"
                    className="w-full px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600"
                  />
                </div>
                {novaSenha && confirmarSenha && novaSenha !== confirmarSenha && (
                  <p className="text-sm text-red-600">As senhas não coincidem</p>
                )}
              </div>

              <button
                onClick={handleResetPassword}
                disabled={saving || !novaSenha || novaSenha !== confirmarSenha}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-yellow-600 text-white rounded-lg hover:bg-yellow-700 disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Key className="h-4 w-4" />}
                Resetar Senha do Admin
              </button>
            </div>
          )}
          {/* Tab: Auditoria */}
          {activeTab === 'auditoria' && (
            <div className="space-y-4">
              {/* Filters */}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { setAuditPage(1); loadAuditLogs(1, auditFilters, auditSearch); } }}
                  placeholder="Buscar ação, email..."
                  className="flex-1 min-w-[120px] px-2 py-1.5 border rounded-lg text-xs dark:bg-gray-700 dark:border-gray-600"
                />
                <select
                  value={auditFilters.severity ?? ''}
                  onChange={(e) => { const f = { ...auditFilters, severity: e.target.value || undefined }; setAuditFilters(f); loadAuditLogs(1, f, auditSearch); }}
                  className="px-2 py-1.5 border rounded-lg text-xs dark:bg-gray-700 dark:border-gray-600"
                >
                  <option value="">Severidade</option>
                  {['info','success','warning','error','critical'].map(s => <option key={s} value={s}>{AUDIT_SEVERITY_CONFIG[s]?.label ?? s}</option>)}
                </select>
                <button
                  onClick={() => { setAuditPage(1); loadAuditLogs(1, auditFilters, auditSearch); }}
                  className="flex items-center gap-1 px-3 py-1.5 bg-slate-700 text-white rounded-lg text-xs hover:bg-slate-800"
                >
                  <ShieldCheck className="h-3 w-3" /> Buscar
                </button>
                <button
                  onClick={() => loadAuditLogs(auditPage, auditFilters, auditSearch)}
                  className="p-1.5 border rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700"
                  title="Atualizar"
                >
                  <RefreshCw className="h-3 w-3 text-gray-500" />
                </button>
              </div>

              {/* List */}
              {auditLoading ? (
                <div className="flex items-center justify-center py-10 gap-2 text-gray-500">
                  <Loader2 className="h-5 w-5 animate-spin" /> Carregando...
                </div>
              ) : auditLogs.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 gap-2 text-gray-400">
                  <ShieldCheck className="h-10 w-10" />
                  <p className="text-sm">Nenhum registro de auditoria</p>
                </div>
              ) : (
                <div className="space-y-1">
                  {auditLogs.map((log) => {
                    const sv = AUDIT_SEVERITY_CONFIG[log.severity] ?? { label: log.severity, className: 'bg-gray-100 text-gray-700' };
                    return (
                      <div
                        key={log.id}
                        className="flex items-start gap-3 p-3 rounded-lg border hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-pointer"
                        onClick={() => setAuditDetail(log)}
                      >
                        <div className={`mt-0.5 w-2 h-2 rounded-full flex-shrink-0 ${sv.className.replace(/text-\S+/, '').trim()}`} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{AUDIT_ACTION_LABELS[log.action] ?? log.action}</span>
                            <span className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-xs font-medium ${sv.className}`}>{sv.label}</span>
                          </div>
                          <div className="text-xs text-gray-500 mt-0.5 flex items-center gap-2">
                            <Clock className="h-3 w-3" />
                            {new Date(log.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                            {log.funcionarioEmail && <span className="flex items-center gap-1"><User className="h-3 w-3" />{log.funcionarioEmail}</span>}
                          </div>
                          {log.description && <p className="text-xs text-gray-500 mt-0.5 truncate">{log.description}</p>}
                          {log.reason && <p className="text-xs text-gray-400 italic mt-0.5 truncate">Motivo: {log.reason}</p>}
                        </div>
                        <Eye className="h-4 w-4 text-gray-300 flex-shrink-0 mt-0.5" />
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Pagination */}
              {auditTotal > AUDIT_LIMIT && (
                <div className="flex items-center justify-between text-xs text-gray-500">
                  <span>{auditTotal} registro(s) total</span>
                  <div className="flex gap-1">
                    <button disabled={auditPage <= 1} onClick={() => loadAuditLogs(auditPage - 1, auditFilters, auditSearch)} className="px-2 py-1 border rounded disabled:opacity-40">‹</button>
                    <span className="px-2 py-1">{auditPage}</span>
                    <button disabled={auditPage * AUDIT_LIMIT >= auditTotal} onClick={() => loadAuditLogs(auditPage + 1, auditFilters, auditSearch)} className="px-2 py-1 border rounded disabled:opacity-40">›</button>
                  </div>
                </div>
              )}

              {/* Detail overlay */}
              {auditDetail && (
                <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[70] p-4">
                  <div className="bg-white dark:bg-gray-800 rounded-xl w-full max-w-lg max-h-[85vh] overflow-y-auto shadow-2xl">
                    <div className="flex items-center justify-between p-4 border-b sticky top-0 bg-white dark:bg-gray-800 rounded-t-xl">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="h-5 w-5 text-slate-700" />
                        <div>
                          <p className="font-semibold text-sm">{AUDIT_ACTION_LABELS[auditDetail.action] ?? auditDetail.action}</p>
                          <p className="text-xs text-gray-500">{new Date(auditDetail.createdAt).toLocaleString('pt-BR')}</p>
                        </div>
                      </div>
                      <button onClick={() => setAuditDetail(null)} className="text-gray-400 hover:text-gray-700"><X className="h-5 w-5" /></button>
                    </div>
                    <div className="p-4 space-y-4 text-sm">
                      <div className="grid grid-cols-2 gap-3">
                        <div><p className="text-xs text-gray-500 mb-1">Ator</p><p className="font-medium">{auditDetail.funcionarioEmail ?? '—'}</p></div>
                        <div><p className="text-xs text-gray-500 mb-1">Severidade</p><span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${(AUDIT_SEVERITY_CONFIG[auditDetail.severity] ?? { className: 'bg-gray-100 text-gray-700' }).className}`}>{(AUDIT_SEVERITY_CONFIG[auditDetail.severity] ?? { label: auditDetail.severity }).label}</span></div>
                        <div><p className="text-xs text-gray-500 mb-1">Entidade</p><p className="font-medium">{auditDetail.entityName}</p>{auditDetail.entityId && <p className="text-xs text-gray-400 font-mono">{auditDetail.entityId}</p>}</div>
                        {auditDetail.ipAddress && <div><p className="text-xs text-gray-500 mb-1">IP</p><p className="text-xs font-mono">{auditDetail.ipAddress}</p></div>}
                        {auditDetail.endpoint && <div className="col-span-2"><p className="text-xs text-gray-500 mb-1">Endpoint</p><p className="text-xs font-mono">{auditDetail.method} {auditDetail.endpoint}</p></div>}
                        {auditDetail.requestId && <div className="col-span-2"><p className="text-xs text-gray-500 mb-1">Request ID</p><p className="text-xs font-mono">{auditDetail.requestId}</p></div>}
                      </div>
                      {auditDetail.reason && <div><p className="text-xs text-gray-500 mb-1 uppercase tracking-wide">Motivo</p><p className="text-sm bg-gray-50 dark:bg-gray-700 rounded-lg p-2">{auditDetail.reason}</p></div>}
                      {auditDetail.description && <div><p className="text-xs text-gray-500 mb-1 uppercase tracking-wide">Descrição</p><p className="text-sm bg-gray-50 dark:bg-gray-700 rounded-lg p-2">{auditDetail.description}</p></div>}
                      {auditDetail.userAgent && <div><p className="text-xs text-gray-500 mb-1 uppercase tracking-wide flex items-center gap-1"><Server className="h-3 w-3" />User Agent</p><p className="text-xs bg-gray-50 dark:bg-gray-700 rounded p-2 break-all">{auditDetail.userAgent}</p></div>}
                      {(auditDetail.oldData || auditDetail.newData) && (
                        <div>
                          <p className="text-xs text-gray-500 mb-2 uppercase tracking-wide flex items-center gap-1"><ArrowRight className="h-3 w-3" />Antes / Depois</p>
                          <div className="grid grid-cols-2 gap-2">
                            <div><p className="text-xs text-gray-400 mb-1">Antes</p><pre className="text-xs bg-gray-50 dark:bg-gray-700 rounded p-2 overflow-auto max-h-32 whitespace-pre-wrap break-all">{auditDetail.oldData ? JSON.stringify(auditDetail.oldData, null, 2) : '—'}</pre></div>
                            <div><p className="text-xs text-gray-400 mb-1">Depois</p><pre className="text-xs bg-gray-50 dark:bg-gray-700 rounded p-2 overflow-auto max-h-32 whitespace-pre-wrap break-all">{auditDetail.newData ? JSON.stringify(auditDetail.newData, null, 2) : '—'}</pre></div>
                          </div>
                        </div>
                      )}
                      <button onClick={() => setAuditDetail(null)} className="w-full border rounded-lg py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-700">Fechar</button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
          {/* Tab: Timeline */}
          {activeTab === 'timeline' && (
            <div className="space-y-4">
              {/* Toolbar */}
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={timelineFilters.severity ?? ''}
                  onChange={(e) => { const f = { ...timelineFilters, severity: e.target.value || undefined }; setTimelineFilters(f); loadTimeline(1, f); }}
                  className="px-2 py-1.5 border rounded-lg text-xs dark:bg-gray-700 dark:border-gray-600"
                >
                  <option value="">Severidade</option>
                  {['info','success','warning','error','critical'].map(s => <option key={s} value={s}>{SEVERITY_LABELS[s]}</option>)}
                </select>
                <select
                  value={timelineFilters.type ?? ''}
                  onChange={(e) => { const f = { ...timelineFilters, type: e.target.value || undefined }; setTimelineFilters(f); loadTimeline(1, f); }}
                  className="px-2 py-1.5 border rounded-lg text-xs dark:bg-gray-700 dark:border-gray-600"
                >
                  <option value="">Tipo</option>
                  {Object.entries(EVENT_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <input
                  type="search"
                  value={timelineFilters.search ?? ''}
                  onChange={(e) => { const f = { ...timelineFilters, search: e.target.value || undefined }; setTimelineFilters(f); loadTimeline(1, f); }}
                  placeholder="Buscar..."
                  className="flex-1 min-w-[120px] px-2 py-1.5 border rounded-lg text-xs dark:bg-gray-700 dark:border-gray-600"
                />
                <button
                  onClick={() => setNoteModal(true)}
                  className="flex items-center gap-1 px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs hover:bg-blue-700"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  Nota manual
                </button>
                <button onClick={() => loadTimeline(timelinePage)} className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg">
                  <RefreshCw className={`h-4 w-4 ${timelineLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {/* List */}
              {timelineLoading && timelineItems.length === 0 ? (
                <div className="flex items-center justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>
              ) : timelineItems.length === 0 ? (
                <div className="text-center py-8 text-gray-400 text-sm">Nenhum evento encontrado na timeline.</div>
              ) : (
                <div className="relative">
                  <div className="absolute left-4 top-0 bottom-0 w-0.5 bg-gray-200 dark:bg-gray-700" />
                  <div className="space-y-3">
                    {timelineItems.map((ev) => (
                      <div key={ev.id} className="relative pl-10">
                        <div className={`absolute left-2.5 top-1.5 w-3 h-3 rounded-full border-2 border-white dark:border-gray-800 ${
                          ev.severity === 'critical' ? 'bg-purple-500' :
                          ev.severity === 'error' ? 'bg-red-500' :
                          ev.severity === 'warning' ? 'bg-amber-500' :
                          ev.severity === 'success' ? 'bg-green-500' : 'bg-blue-400'
                        }`} />
                        <div className="bg-white dark:bg-gray-750 border border-gray-100 dark:border-gray-700 rounded-lg p-3">
                          <div className="flex items-start gap-2 flex-wrap">
                            <span className={`px-1.5 py-0.5 rounded text-xs font-medium flex-shrink-0 ${SEVERITY_COLORS[ev.severity] ?? ''}`}>
                              {SEVERITY_LABELS[ev.severity] ?? ev.severity}
                            </span>
                            <span className="text-xs font-medium text-gray-700 dark:text-gray-200 flex-1">{ev.title}</span>
                            <span className="text-xs text-gray-400 flex-shrink-0">{new Date(ev.createdAt).toLocaleString('pt-BR')}</span>
                          </div>
                          {ev.description && <p className="text-xs text-gray-500 mt-1.5">{ev.description}</p>}
                          <div className="flex items-center gap-3 mt-1.5 text-xs text-gray-400">
                            <span className="bg-gray-100 dark:bg-gray-700 px-1.5 py-0.5 rounded">{EVENT_TYPE_LABELS[ev.type] ?? ev.type}</span>
                            {ev.actorEmail && <span>{ev.actorEmail}</span>}
                            {ev.sourceRoute && <span>{ev.sourceRoute}</span>}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Pagination */}
              {timelineTotal > 20 && (
                <div className="flex items-center justify-between pt-2 text-xs text-gray-500">
                  <span>{timelineTotal} evento(s) total</span>
                  <div className="flex gap-1">
                    <button disabled={timelinePage <= 1} onClick={() => loadTimeline(timelinePage - 1)} className="px-2 py-1 border rounded disabled:opacity-40">‹</button>
                    <span className="px-2 py-1">{timelinePage}</span>
                    <button disabled={timelinePage * 20 >= timelineTotal} onClick={() => loadTimeline(timelinePage + 1)} className="px-2 py-1 border rounded disabled:opacity-40">›</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
  };

  // ---- Manual Note Modal ----
  const renderNoteModal = () => {
    if (!noteModal) return null;
    return (
      <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[60] p-4">
        <div className="bg-white dark:bg-gray-800 rounded-xl w-full max-w-md shadow-2xl">
          <div className="p-4 border-b flex items-center gap-2">
            <StickyNote className="h-5 w-5 text-blue-500" />
            <h3 className="font-bold">Adicionar nota manual</h3>
          </div>
          <div className="p-4 space-y-3">
            <div>
              <label className="block text-sm font-medium mb-1">Título <span className="text-red-500">*</span></label>
              <input
                type="text"
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                maxLength={255}
                placeholder="Ex: Cliente ligou sobre erro no caixa"
                className="w-full px-3 py-2 border rounded-lg text-sm dark:bg-gray-700 dark:border-gray-600"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Descrição</label>
              <textarea
                value={noteDesc}
                onChange={(e) => setNoteDesc(e.target.value)}
                maxLength={5000}
                rows={3}
                placeholder="Detalhes adicionais (opcional)"
                className="w-full px-3 py-2 border rounded-lg text-sm resize-none dark:bg-gray-700 dark:border-gray-600"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Severidade</label>
              <select
                value={noteSeverity}
                onChange={(e) => setNoteSeverity(e.target.value as any)}
                className="w-full px-3 py-2 border rounded-lg text-sm dark:bg-gray-700 dark:border-gray-600"
              >
                {(['info','success','warning','error','critical'] as const).map(s => (
                  <option key={s} value={s}>{SEVERITY_LABELS[s]}</option>
                ))}
              </select>
            </div>
            {noteError && <p className="text-sm text-red-600">{noteError}</p>}
            <div className="flex gap-2 pt-1">
              <button onClick={() => { setNoteModal(false); setNoteError(null); }} disabled={noteSaving} className="flex-1 px-4 py-2 border rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50">Cancelar</button>
              <button onClick={handleAddNote} disabled={noteSaving || noteTitle.trim().length < 3} className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 disabled:opacity-50">
                {noteSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <StickyNote className="h-4 w-4" />}
                Salvar nota
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // ---- Confirm Modal Overlay ----
  const renderConfirmModal = () => {
    if (!confirmModal) return null;
    const variantColors: Record<string, string> = {
      danger: 'border-red-400 bg-red-50 dark:bg-red-900/20',
      warning: 'border-amber-400 bg-amber-50 dark:bg-amber-900/20',
      info: 'border-blue-400 bg-blue-50 dark:bg-blue-900/20',
    };
    const btnColors: Record<string, string> = {
      danger: 'bg-red-600 hover:bg-red-700',
      warning: 'bg-amber-600 hover:bg-amber-700',
      info: 'bg-blue-600 hover:bg-blue-700',
    };
    return (
      <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[60] p-4">
        <div className="bg-white dark:bg-gray-800 rounded-xl w-full max-w-md shadow-2xl">
          <div className={`p-4 rounded-t-xl border-l-4 ${variantColors[confirmModal.variant]}`}>
            <h3 className="font-bold text-lg">{confirmModal.title}</h3>
            <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">{confirmModal.description}</p>
          </div>
          <div className="p-4 space-y-3">
            {confirmModal.requireReason && (
              <div>
                <label className="block text-sm font-medium mb-1">Motivo <span className="text-red-500">*</span></label>
                <textarea
                  className="w-full px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600 text-sm resize-none"
                  rows={2}
                  placeholder="Descreva o motivo (mín. 5 caracteres)"
                  value={confirmReason}
                  onChange={(e) => setConfirmReason(e.target.value)}
                />
              </div>
            )}
            {confirmModal.requirePlan && (
              <div>
                <label className="block text-sm font-medium mb-1">Novo Plano <span className="text-red-500">*</span></label>
                <select
                  className="w-full px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600 text-sm"
                  value={confirmPlanInput}
                  onChange={(e) => setConfirmPlanInput(e.target.value)}
                >
                  <option value="">Selecione...</option>
                  {['FREE', 'BASIC', 'PRO', 'ENTERPRISE'].map(p => (
                    <option key={p} value={p} disabled={p === confirmModal.currentPlan}>{p}{p === confirmModal.currentPlan ? ' (atual)' : ''}</option>
                  ))}
                </select>
              </div>
            )}
            {confirmModal.requireSlug && (
              <div>
                <label className="block text-sm font-medium mb-1">
                  Digite o slug do tenant para confirmar: <code className="bg-gray-200 dark:bg-gray-700 px-1 rounded text-red-600">{tenant?.slug}</code>
                </label>
                <input
                  className="w-full px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600 text-sm"
                  placeholder={tenant?.slug}
                  value={confirmSlugInput}
                  onChange={(e) => setConfirmSlugInput(e.target.value)}
                />
              </div>
            )}
            {confirmModal.requireConfirmText && (
              <div>
                <label className="block text-sm font-medium mb-1">
                  Digite exatamente: <code className="bg-gray-200 dark:bg-gray-700 px-1 rounded text-red-600">{confirmModal.requireConfirmText}</code>
                </label>
                <input
                  className="w-full px-3 py-2 border border-red-300 rounded-lg dark:bg-gray-700 dark:border-red-700 text-sm font-mono"
                  placeholder={confirmModal.requireConfirmText}
                  value={confirmTextInput}
                  onChange={(e) => setConfirmTextInput(e.target.value)}
                />
              </div>
            )}
            {confirmModal.requireConfirmText && (
              <label className="flex items-start gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={confirmIrreversible}
                  onChange={(e) => setConfirmIrreversible(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-red-600"
                />
                <span className="text-sm text-red-700 dark:text-red-400 font-medium">
                  Entendo que esta ação é permanente e não pode ser desfeita.
                </span>
              </label>
            )}
            {confirmModalError && (
              <div className="p-3 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 rounded-lg text-sm flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 flex-shrink-0" />
                {confirmModalError}
              </div>
            )}
            <div className="flex gap-2 pt-1">
              <button
                onClick={closeConfirm}
                disabled={confirmModalRunning}
                className="flex-1 px-4 py-2 border rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 text-sm disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                onClick={handleConfirmSubmit}
                disabled={confirmModalRunning}
                className={`flex-1 flex items-center justify-center gap-2 px-4 py-2 text-white rounded-lg text-sm disabled:opacity-50 ${btnColors[confirmModal.variant]}`}
              >
                {confirmModalRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Confirmar
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {renderOriginalModal()}
      {renderNoteModal()}
      {renderConfirmModal()}
    </>
  );
}
