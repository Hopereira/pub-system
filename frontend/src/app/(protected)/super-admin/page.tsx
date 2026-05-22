'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import superAdminService, { PlatformMetrics, TenantSummary, CreateTenantDto, BackupStatus } from '@/services/superAdminService';
import {
  getTenantDisplayStatus,
  getTenantTrialDisplay,
  getTrialLabelClass,
  getTenantRowClassName,
  applyLifecycleFilter,
} from '@/lib/tenantLifecycle';
import TenantDetailsModal from '@/components/super-admin/TenantDetailsModal';
import {
  Building2,
  Users,
  CreditCard,
  BarChart2,
  Plus,
  Crown,
  TrendingUp,
  DollarSign,
  RefreshCw,
  Loader2,
  Search,
  MoreVertical,
  Ban,
  CheckCircle,
  Eye,
  Edit,
  AlertTriangle,
  ShoppingCart,
  Zap,
  X,
  HardDrive,
  Filter,
} from 'lucide-react';

type QuickActionModal = {
  title: string;
  description: string;
  variant: 'danger' | 'warning';
  requirePlan?: boolean;
  currentPlan?: string;
  onConfirm: (reason: string, plan?: string) => Promise<void>;
};

export default function SuperAdminPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [metrics, setMetrics] = useState<PlatformMetrics | null>(null);
  const [tenants, setTenants] = useState<TenantSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [filterLifecycle, setFilterLifecycle] = useState<string>('');
  const [filterPlano, setFilterPlano] = useState<string>('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [selectedTenantId, setSelectedTenantId] = useState<string | null>(null);
  const [backup, setBackup] = useState<BackupStatus | null>(null);

  const [quickModal, setQuickModal] = useState<QuickActionModal | null>(null);
  const [quickReason, setQuickReason] = useState('');
  const [quickPlan, setQuickPlan] = useState('');
  const [quickRunning, setQuickRunning] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);

  const openQuickModal = (cfg: QuickActionModal) => {
    setQuickModal(cfg);
    setQuickReason('');
    setQuickPlan(cfg.currentPlan || '');
    setQuickRunning(false);
    setQuickError(null);
  };

  const closeQuickModal = () => {
    setQuickModal(null);
    setQuickError(null);
  };

  const handleQuickSubmit = async () => {
    if (!quickModal) return;
    if (quickReason.trim().length < 5) {
      setQuickError('O motivo deve ter pelo menos 5 caracteres.');
      return;
    }
    if (quickModal.requirePlan) {
      const planos = ['FREE', 'BASIC', 'PRO', 'ENTERPRISE'];
      if (!planos.includes(quickPlan.toUpperCase())) {
        setQuickError(`Plano inválido. Opções: ${planos.join(', ')}`);
        return;
      }
    }
    setQuickRunning(true);
    setQuickError(null);
    try {
      await quickModal.onConfirm(quickReason.trim(), quickPlan.toUpperCase());
      closeQuickModal();
    } catch (err: any) {
      setQuickError(err?.response?.data?.message || err?.message || 'Erro ao executar ação');
    } finally {
      setQuickRunning(false);
    }
  };

  useEffect(() => {
    if (user && user.cargo !== 'SUPER_ADMIN') {
      router.push('/dashboard');
    }
  }, [user, router]);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      const [metricsData, tenantsData, backupData] = await Promise.all([
        superAdminService.getMetrics(),
        superAdminService.listTenants(),
        superAdminService.getBackupStatus().catch(() => null),
      ]);
      setMetrics(metricsData);
      setTenants(tenantsData);
      setBackup(backupData);
    } catch (err) {
      console.error('Erro ao carregar dados:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleSuspend = (tenant: TenantSummary) => {
    openQuickModal({
      title: `Suspender "${tenant.nome}"`,
      description: `O tenant será marcado como SUSPENSO. Todos os usuários perderão acesso até reativação. A ação será registrada no log de auditoria.`,
      variant: 'danger',
      onConfirm: async (reason) => {
        setActionLoading(tenant.id);
        try {
          await superAdminService.suspendTenant(tenant.id, reason);
          await loadData();
        } finally {
          setActionLoading(null);
        }
      },
    });
  };

  const handleReactivate = (tenant: TenantSummary) => {
    openQuickModal({
      title: `Reativar "${tenant.nome}"`,
      description: `O tenant voltará ao status ATIVO e os usuários recuperarão acesso. A ação será registrada no log de auditoria.`,
      variant: 'warning',
      onConfirm: async (reason) => {
        setActionLoading(tenant.id);
        try {
          await superAdminService.reactivateTenant(tenant.id, reason);
          await loadData();
        } finally {
          setActionLoading(null);
        }
      },
    });
  };

  const handleChangePlan = (tenant: TenantSummary) => {
    openQuickModal({
      title: `Alterar Plano de "${tenant.nome}"`,
      description: `Plano atual: ${tenant.plano}. Selecione o novo plano e informe o motivo. A ação será registrada no log de auditoria.`,
      variant: 'warning',
      requirePlan: true,
      currentPlan: tenant.plano,
      onConfirm: async (reason, plan) => {
        setActionLoading(tenant.id);
        try {
          await superAdminService.changePlan(tenant.id, plan!, reason);
          await loadData();
        } finally {
          setActionLoading(null);
        }
      },
    });
  };

  const filteredTenants = (() => {
    const bySearch = tenants.filter((t) =>
      t.nome.toLowerCase().includes(searchTerm.toLowerCase()) ||
      t.slug.toLowerCase().includes(searchTerm.toLowerCase())
    );
    const byStatus = !filterStatus ? bySearch : bySearch.filter((t) => t.status === filterStatus);
    const byPlano = !filterPlano ? byStatus : byStatus.filter((t) => t.plano === filterPlano);
    return applyLifecycleFilter(byPlano, filterLifecycle || 'all') as TenantSummary[];
  })();

  const getPlanoBadge = (plano: string) => {
    const styles: Record<string, string> = {
      FREE: 'bg-gray-100 text-gray-600',
      BASIC: 'bg-blue-100 text-blue-600',
      PRO: 'bg-purple-100 text-purple-600',
      ENTERPRISE: 'bg-amber-100 text-amber-600',
    };
    return styles[plano] || 'bg-gray-100 text-gray-600';
  };

  const statsCards = [
    {
      title: 'Total de Empresas',
      value: loading ? '...' : String(metrics?.totalTenants || 0),
      subtitle: 'Bares cadastrados',
      icon: Building2,
      color: 'text-blue-500',
      bgColor: 'bg-blue-50',
    },
    {
      title: 'MRR (Faturamento)',
      value: loading ? '...' : `R$ ${(metrics?.mrr || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
      subtitle: 'Receita mensal recorrente',
      icon: DollarSign,
      color: 'text-green-500',
      bgColor: 'bg-green-50',
    },
    {
      title: 'Pedidos (24h)',
      value: loading ? '...' : String(metrics?.pedidos24h || 0),
      subtitle: 'Volume em toda a rede',
      icon: ShoppingCart,
      color: 'text-purple-500',
      bgColor: 'bg-purple-50',
    },
    {
      title: 'Novos Trials',
      value: loading ? '...' : String(metrics?.novosTrials7dias || 0),
      subtitle: 'Últimos 7 dias',
      icon: Zap,
      color: 'text-amber-500',
      bgColor: 'bg-amber-50',
    },
  ];

  const quickActions = [
    {
      title: 'Novo Estabelecimento',
      description: 'Provisionar novo bar na plataforma',
      icon: Plus,
      onClick: () => setShowCreateModal(true),
      color: 'bg-green-500 hover:bg-green-600',
    },
    {
      title: 'Configurar Pagamentos',
      description: 'Gerenciar gateways por tenant',
      icon: CreditCard,
      href: '/super-admin/pagamentos',
      color: 'bg-purple-500 hover:bg-purple-600',
    },
    {
      title: 'Planos e Billing',
      description: 'Controle de assinaturas',
      icon: DollarSign,
      href: '/super-admin/planos',
      color: 'bg-amber-500 hover:bg-amber-600',
    },
  ];

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="p-3 bg-amber-100 dark:bg-amber-900/30 rounded-xl">
            <Crown className="h-8 w-8 text-amber-600" />
          </div>
          <div>
            <h1 className="text-2xl font-bold">Dashboard SaaS</h1>
            <p className="text-muted-foreground">
              Bem-vindo, {user?.nome || 'Super Admin'}!
            </p>
          </div>
        </div>
        <button
          onClick={loadData}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-2 border rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Atualizar
        </button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {statsCards.map((stat) => {
          const IconComponent = stat.icon;
          return (
            <div key={stat.title} className="bg-white dark:bg-gray-800 rounded-xl border p-5">
              <div className="flex items-center justify-between mb-3">
                <div className={`p-2 rounded-lg ${stat.bgColor}`}>
                  <IconComponent className={`h-5 w-5 ${stat.color}`} />
                </div>
              </div>
              <p className="text-2xl font-bold">{stat.value}</p>
              <p className="text-sm text-gray-500">{stat.title}</p>
              <p className="text-xs text-gray-400 mt-1">{stat.subtitle}</p>
            </div>
          );
        })}
      </div>

      {/* Backup Status Card */}
      {backup && (
        <div className={`flex items-center gap-4 p-4 rounded-xl border ${
          backup.status === 'ok' ? 'bg-green-50 border-green-200 dark:bg-green-900/20 dark:border-green-800'
          : backup.status === 'warning' ? 'bg-amber-50 border-amber-200 dark:bg-amber-900/20 dark:border-amber-800'
          : backup.status === 'critical' ? 'bg-red-50 border-red-200 dark:bg-red-900/20 dark:border-red-800'
          : 'bg-gray-50 border-gray-200 dark:bg-gray-800'
        }`}>
          <div className={`p-2 rounded-lg ${
            backup.status === 'ok' ? 'bg-green-100' : backup.status === 'warning' ? 'bg-amber-100' : 'bg-red-100'
          }`}>
            <HardDrive className={`h-5 w-5 ${
              backup.status === 'ok' ? 'text-green-600' : backup.status === 'warning' ? 'text-amber-600' : 'text-red-600'
            }`} />
          </div>
          <div className="flex-1">
            <p className="font-medium text-sm">
              Backup — <span className="capitalize">{backup.status}</span>
            </p>
            <p className="text-xs text-gray-500">{backup.message}</p>
          </div>
          {backup.latestBackup && (
            <div className="text-right text-xs text-gray-500">
              <p>{backup.latestBackup}</p>
              <p>{backup.totalBackups} arquivo(s)</p>
            </div>
          )}
        </div>
      )}

      {/* Quick Actions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {quickActions.map((action) => {
          const IconComponent = action.icon;
          const content = (
            <div className="flex items-center gap-4 p-4 bg-white dark:bg-gray-800 rounded-xl border hover:shadow-md transition-all cursor-pointer">
              <div className={`p-3 rounded-lg ${action.color} text-white`}>
                <IconComponent className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-semibold">{action.title}</h3>
                <p className="text-sm text-gray-500">{action.description}</p>
              </div>
            </div>
          );
          if (action.href) {
            return <Link key={action.title} href={action.href}>{content}</Link>;
          }
          return <div key={action.title} onClick={action.onClick}>{content}</div>;
        })}
      </div>

      {/* Tenants Table */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border">
        <div className="p-4 border-b">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <Building2 className="h-5 w-5" />
              Gestão de Empresas
              <span className="text-sm font-normal text-gray-500">({filteredTenants.length}/{tenants.length})</span>
            </h2>
            <button
              onClick={() => setShowCreateModal(true)}
              className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
            >
              <Plus className="h-4 w-4" />
              Novo Bar
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
              <input
                type="text"
                placeholder="Buscar por nome ou slug..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10 pr-4 py-2 border rounded-lg w-56 text-sm"
              />
            </div>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-3 py-2 border rounded-lg text-sm"
            >
              <option value="">Todos os Status</option>
              <option value="ATIVO">Ativo</option>
              <option value="TRIAL">Trial</option>
              <option value="SUSPENSO">Suspenso</option>
              <option value="INATIVO">Inativo</option>
            </select>
            <select
              value={filterLifecycle}
              onChange={(e) => setFilterLifecycle(e.target.value)}
              className="px-3 py-2 border rounded-lg text-sm"
            >
              <option value="">Lifecycle: Todos</option>
              <option value="DEMO">🛡 Demo Interno</option>
              <option value="TRIAL_ATIVO">⏳ Trial Ativo</option>
              <option value="TRIAL_VENCIDO">🔴 Trial Vencido</option>
              <option value="SUSPENSO">🚫 Suspenso</option>
              <option value="INATIVO">⚫ Inativo</option>
              <option value="PENDENTE_EXCLUSAO">🗑️ Pendente Exclusão</option>
            </select>
            <select
              value={filterPlano}
              onChange={(e) => setFilterPlano(e.target.value)}
              className="px-3 py-2 border rounded-lg text-sm"
            >
              <option value="">Todos os Planos</option>
              <option value="FREE">Free</option>
              <option value="BASIC">Basic</option>
              <option value="PRO">Pro</option>
              <option value="ENTERPRISE">Enterprise</option>
            </select>
            {(filterStatus || filterPlano || filterLifecycle || searchTerm) && (
              <button
                onClick={() => { setFilterStatus(''); setFilterPlano(''); setFilterLifecycle(''); setSearchTerm(''); }}
                className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
              >
                <X className="h-3.5 w-3.5" /> Limpar
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 dark:bg-gray-700">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Estabelecimento</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Plano</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Gateways</th>
                <th className="px-4 py-3 text-center text-xs font-medium text-gray-500 uppercase">Pedidos 24h</th>
                <th className="px-4 py-3 text-center text-xs font-medium text-gray-500 uppercase">Comandas</th>
                <th className="px-4 py-3 text-center text-xs font-medium text-gray-500 uppercase">Detalhes</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center">
                    <Loader2 className="h-6 w-6 animate-spin mx-auto text-gray-400" />
                  </td>
                </tr>
              ) : filteredTenants.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-500">
                    Nenhum estabelecimento encontrado
                  </td>
                </tr>
              ) : (
                filteredTenants.map((tenant) => (
                  <tr key={tenant.id} className={`hover:bg-gray-50 dark:hover:bg-gray-700/50 ${getTenantRowClassName(tenant)}`}>
                    <td className="px-4 py-3">
                      <div>
                        <p className="font-medium">{tenant.nome}</p>
                        <p className="text-xs text-gray-500">{tenant.slug}.pubsystem.com.br</p>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-1 rounded-full text-xs font-medium ${getPlanoBadge(tenant.plano)}`}>
                        {tenant.plano}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {(() => {
                        const ds = getTenantDisplayStatus(tenant);
                        const trialLabel = getTenantTrialDisplay(tenant);
                        return (
                          <div className="flex items-center gap-2">
                            <span className={`px-2 py-1 rounded-full text-xs font-medium ${ds.badgeClass}`}>
                              {ds.label}
                            </span>
                            {ds.showTrialDays && trialLabel !== '—' && (
                              <span className={getTrialLabelClass(tenant)}>
                                {trialLabel}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-3">
                      {tenant.gatewaysAtivos.length > 0 ? (
                        <div className="flex gap-1">
                          {tenant.gatewaysAtivos.map((gw) => (
                            <span key={gw} className="px-2 py-0.5 bg-green-100 text-green-700 rounded text-xs">
                              {gw}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-gray-400">Nenhum</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center font-medium">{tenant.pedidos24h}</td>
                    <td className="px-4 py-3 text-center">
                      <span className={tenant.comandasAbertas > 0 ? 'text-green-600 font-medium' : 'text-gray-400'}>
                        {tenant.comandasAbertas}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <button
                        onClick={() => setSelectedTenantId(tenant.id)}
                        className="p-1.5 hover:bg-blue-100 dark:hover:bg-blue-900/30 rounded"
                        title="Ver Detalhes"
                      >
                        <Eye className="h-4 w-4 text-blue-500" />
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        {actionLoading === tenant.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <>
                            <button
                              onClick={() => handleChangePlan(tenant)}
                              className="p-1.5 hover:bg-gray-100 rounded"
                              title="Alterar Plano"
                            >
                              <Edit className="h-4 w-4 text-gray-500" />
                            </button>
                            {tenant.status === 'SUSPENSO' ? (
                              <button
                                onClick={() => handleReactivate(tenant)}
                                className="p-1.5 hover:bg-green-100 rounded"
                                title="Reativar"
                              >
                                <CheckCircle className="h-4 w-4 text-green-500" />
                              </button>
                            ) : (
                              <button
                                onClick={() => handleSuspend(tenant)}
                                className="p-1.5 hover:bg-red-100 rounded"
                                title="Suspender"
                              >
                                <Ban className="h-4 w-4 text-red-500" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Quick Action Modal */}
      {quickModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl w-full max-w-md shadow-xl">
            <div className={`p-4 rounded-t-xl ${
              quickModal.variant === 'danger'
                ? 'bg-red-50 dark:bg-red-900/20 border-b border-red-200 dark:border-red-800'
                : 'bg-amber-50 dark:bg-amber-900/20 border-b border-amber-200 dark:border-amber-800'
            }`}>
              <div className="flex items-center gap-3">
                <AlertTriangle className={`h-5 w-5 ${quickModal.variant === 'danger' ? 'text-red-600' : 'text-amber-600'}`} />
                <h3 className="font-semibold text-gray-900 dark:text-gray-100">{quickModal.title}</h3>
              </div>
              <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">{quickModal.description}</p>
            </div>
            <div className="p-4 space-y-4">
              {quickModal.requirePlan && (
                <div>
                  <label className="block text-sm font-medium mb-1">Novo Plano *</label>
                  <select
                    value={quickPlan}
                    onChange={(e) => setQuickPlan(e.target.value)}
                    className="w-full px-3 py-2 border rounded-lg text-sm"
                  >
                    {['FREE', 'BASIC', 'PRO', 'ENTERPRISE'].map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-sm font-medium mb-1">Motivo / Justificativa *</label>
                <textarea
                  value={quickReason}
                  onChange={(e) => setQuickReason(e.target.value)}
                  placeholder="Mínimo 5 caracteres — será registrado no log de auditoria"
                  rows={3}
                  className="w-full px-3 py-2 border rounded-lg text-sm resize-none"
                  maxLength={500}
                />
                <p className="text-xs text-gray-400 mt-1">{quickReason.length}/500</p>
              </div>
              {quickError && (
                <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 flex-shrink-0" />
                  {quickError}
                </div>
              )}
              <div className="flex gap-3 pt-2">
                <button
                  onClick={closeQuickModal}
                  disabled={quickRunning}
                  className="flex-1 px-4 py-2 border rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50 text-sm"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleQuickSubmit}
                  disabled={quickRunning || quickReason.trim().length < 5}
                  className={`flex-1 px-4 py-2 text-white rounded-lg disabled:opacity-50 text-sm flex items-center justify-center gap-2 ${
                    quickModal.variant === 'danger'
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-amber-600 hover:bg-amber-700'
                  }`}
                >
                  {quickRunning && <Loader2 className="h-4 w-4 animate-spin" />}
                  Confirmar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tenant Details Modal */}
      {selectedTenantId && (
        <TenantDetailsModal
          tenantId={selectedTenantId}
          onClose={() => setSelectedTenantId(null)}
          onUpdate={() => { setSelectedTenantId(null); loadData(); }}
        />
      )}

      {/* Create Modal */}
      {showCreateModal && (
        <CreateTenantModal
          onClose={() => setShowCreateModal(false)}
          onSuccess={() => {
            setShowCreateModal(false);
            loadData();
          }}
        />
      )}
    </div>
  );
}

function CreateTenantModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const [loading, setLoading] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [form, setForm] = useState<CreateTenantDto>({
    nome: '',
    slug: '',
    nomeFantasia: '',
    plano: 'FREE',
    adminNome: '',
    adminEmail: '',
    adminSenha: '',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    try {
      setLoading(true);
      await superAdminService.createTenant(form);
      onSuccess();
    } catch (err: any) {
      setCreateError(err.response?.data?.message || 'Erro ao criar estabelecimento');
    } finally {
      setLoading(false);
    }
  };

  const generateSlug = (nome: string) => {
    return nome
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-white dark:bg-gray-800 rounded-xl w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto">
        <div className="p-4 border-b flex items-center justify-between">
          <h2 className="text-lg font-semibold">Novo Estabelecimento</h2>
          <button onClick={onClose} className="p-1 hover:bg-gray-100 rounded">
            <X className="h-5 w-5" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          {createError && (
            <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 flex-shrink-0" />
              {createError}
            </div>
          )}
          <div>
            <label className="block text-sm font-medium mb-1">Nome do Bar *</label>
            <input
              type="text"
              value={form.nome}
              onChange={(e) => {
                setForm({ ...form, nome: e.target.value, slug: generateSlug(e.target.value), nomeFantasia: e.target.value });
              }}
              className="w-full px-3 py-2 border rounded-lg"
              required
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Slug (Subdomínio) *</label>
            <div className="flex items-center">
              <input
                type="text"
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
                className="flex-1 px-3 py-2 border rounded-l-lg"
                required
              />
              <span className="px-3 py-2 bg-gray-100 border border-l-0 rounded-r-lg text-sm text-gray-500">
                .pubsystem.com.br
              </span>
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Plano Inicial</label>
            <select
              value={form.plano}
              onChange={(e) => setForm({ ...form, plano: e.target.value as any })}
              className="w-full px-3 py-2 border rounded-lg"
            >
              <option value="FREE">FREE - Gratuito</option>
              <option value="BASIC">BASIC - R$ 99/mês</option>
              <option value="PRO">PRO - R$ 199/mês</option>
              <option value="ENTERPRISE">ENTERPRISE - R$ 499/mês</option>
            </select>
          </div>
          <hr />
          <p className="text-sm font-medium text-gray-600">Administrador do Bar</p>
          <div>
            <label className="block text-sm font-medium mb-1">Nome do Admin *</label>
            <input
              type="text"
              value={form.adminNome}
              onChange={(e) => setForm({ ...form, adminNome: e.target.value })}
              className="w-full px-3 py-2 border rounded-lg"
              required
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">E-mail do Admin *</label>
            <input
              type="email"
              value={form.adminEmail}
              onChange={(e) => setForm({ ...form, adminEmail: e.target.value })}
              className="w-full px-3 py-2 border rounded-lg"
              required
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Senha Inicial *</label>
            <input
              type="password"
              value={form.adminSenha}
              onChange={(e) => setForm({ ...form, adminSenha: e.target.value })}
              className="w-full px-3 py-2 border rounded-lg"
              required
              minLength={6}
            />
          </div>
          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2 border rounded-lg hover:bg-gray-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Criar Infraestrutura
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
