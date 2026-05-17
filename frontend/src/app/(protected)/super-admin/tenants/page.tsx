'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'next/navigation';
import superAdminService, { TenantSummary, DeletionReport } from '@/services/superAdminService';
import {
  Building2,
  Search,
  Plus,
  Ban,
  CheckCircle,
  ArrowUpCircle,
  Eye,
  RefreshCw,
  Loader2,
  Filter,
  Shield,
  ShieldOff,
  CalendarPlus,
  XCircle,
  Trash2,
  FileSearch,
  AlertTriangle,
} from 'lucide-react';
import TenantDetailsModal from '@/components/super-admin/TenantDetailsModal';

export default function TenantsPage() {
  const { user } = useAuth();
  const router = useRouter();
  
  const [tenants, setTenants] = useState<TenantSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterPlano, setFilterPlano] = useState<string>('all');
  const [filterLifecycle, setFilterLifecycle] = useState<string>('all');
  const [actionLoading, setActionLoading] = useState(false);
  const [selectedTenantId, setSelectedTenantId] = useState<string | null>(null);
  const [deletionModal, setDeletionModal] = useState<{ tenant: TenantSummary; report: DeletionReport | null } | null>(null);
  const [deletionConfirmToken, setDeletionConfirmToken] = useState('');
  const [deletionReason, setDeletionReason] = useState('');
  const [deletionLoading, setDeletionLoading] = useState(false);

  // Verificar se é SUPER_ADMIN
  useEffect(() => {
    if (user && user.cargo !== 'SUPER_ADMIN') {
      router.push('/dashboard');
    }
  }, [user, router]);

  // Carregar dados
  useEffect(() => {
    loadTenants();
  }, []);

  const loadTenants = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await superAdminService.listTenants();
      setTenants(data);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Erro ao carregar tenants');
    } finally {
      setLoading(false);
    }
  };

  // Helper: verifica se trial está vencido
  const isTrialExpired = (t: TenantSummary): boolean => {
    const dateStr = t.trialEndsAt ?? t.trialExpiresAt;
    if (!dateStr || t.status !== 'TRIAL') return false;
    return new Date(dateStr) <= new Date();
  };

  // Filtrar tenants
  const filteredTenants = tenants.filter((t) => {
    const matchesSearch =
      t.nome.toLowerCase().includes(searchTerm.toLowerCase()) ||
      t.slug.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = filterStatus === 'all' || t.status === filterStatus;
    const matchesPlano = filterPlano === 'all' || t.plano === filterPlano;
    let matchesLifecycle = true;
    if (filterLifecycle === 'DEMO') matchesLifecycle = t.lifecycleType === 'DEMO_INTERNAL';
    else if (filterLifecycle === 'TRIAL_ATIVO') matchesLifecycle = t.status === 'TRIAL' && t.lifecycleType === 'NORMAL' && !isTrialExpired(t);
    else if (filterLifecycle === 'TRIAL_VENCIDO') matchesLifecycle = t.status === 'TRIAL' && t.lifecycleType === 'NORMAL' && isTrialExpired(t);
    else if (filterLifecycle === 'SUSPENSO') matchesLifecycle = t.status === 'SUSPENSO';
    return matchesSearch && matchesStatus && matchesPlano && matchesLifecycle;
  });

  // Suspender tenant
  const handleSuspend = async (tenant: TenantSummary) => {
    const motivo = prompt('Motivo da suspensão:');
    if (!motivo) return;

    try {
      setActionLoading(true);
      await superAdminService.suspendTenant(tenant.id, motivo);
      await loadTenants();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Erro ao suspender tenant');
    } finally {
      setActionLoading(false);
    }
  };

  // Reativar tenant
  const handleReactivate = async (tenant: TenantSummary) => {
    const reason = window.prompt(`Motivo para reativar ${tenant.nome}:`);
    if (!reason || reason.trim().length < 5) return;

    try {
      setActionLoading(true);
      await superAdminService.reactivateTenant(tenant.id, reason.trim());
      await loadTenants();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Erro ao reativar tenant');
    } finally {
      setActionLoading(false);
    }
  };

  // Estender trial
  const handleExtendTrial = async (tenant: TenantSummary) => {
    const daysStr = window.prompt(`Quantos dias deseja adicionar ao trial de "${tenant.nome}"? (1-365)`);
    if (!daysStr) return;
    const days = parseInt(daysStr, 10);
    if (isNaN(days) || days < 1 || days > 365) {
      alert('Número de dias inválido (1-365).');
      return;
    }
    const reason = window.prompt('Motivo para estender o trial (obrigatório):');
    if (!reason || reason.trim().length < 5) return;

    try {
      setActionLoading(true);
      await superAdminService.extendTrial(tenant.id, days, reason.trim());
      await loadTenants();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Erro ao estender trial');
    } finally {
      setActionLoading(false);
    }
  };

  // Encerrar trial manualmente
  const handleEndTrial = async (tenant: TenantSummary) => {
    if (!window.confirm(`Encerrar o trial de "${tenant.nome}" e tornar INATIVO? Esta ação é irreversível.`)) return;
    const reason = window.prompt('Motivo para encerrar o trial (obrigatório):');
    if (!reason || reason.trim().length < 5) return;

    try {
      setActionLoading(true);
      await superAdminService.endTrial(tenant.id, reason.trim());
      await loadTenants();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Erro ao encerrar trial');
    } finally {
      setActionLoading(false);
    }
  };

  // Suspender por trial vencido
  const handleSuspendByTrial = async (tenant: TenantSummary) => {
    if (!window.confirm(`Suspender "${tenant.nome}" por trial vencido?`)) return;
    const reason = window.prompt('Motivo (obrigatório):');
    if (!reason || reason.trim().length < 5) return;

    try {
      setActionLoading(true);
      await superAdminService.suspendByTrial(tenant.id, reason.trim());
      await loadTenants();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Erro ao suspender por trial');
    } finally {
      setActionLoading(false);
    }
  };

  // Marcar como Demo Interno
  const handleMarkAsDemo = async (tenant: TenantSummary) => {
    const reason = window.prompt(`Motivo para marcar "${tenant.nome}" como Demo Interno:`);
    if (!reason || reason.trim().length < 5) return;

    try {
      setActionLoading(true);
      await superAdminService.markAsDemo(tenant.id, reason.trim());
      await loadTenants();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Erro ao marcar tenant como Demo Interno');
    } finally {
      setActionLoading(false);
    }
  };

  // Abrir modal de exclusão (gera dry-run report)
  const handleOpenDeletionModal = async (tenant: TenantSummary) => {
    setDeletionConfirmToken('');
    setDeletionReason('');
    setDeletionModal({ tenant, report: null });
    try {
      const report = await superAdminService.getDeletionReport(tenant.id);
      setDeletionModal({ tenant, report });
    } catch (err: any) {
      alert(err.response?.data?.message || 'Erro ao gerar relatório de exclusão');
      setDeletionModal(null);
    }
  };

  // Executar hard delete após confirmação forte
  const handleHardDelete = async () => {
    if (!deletionModal) return;
    const { tenant } = deletionModal;
    if (deletionConfirmToken !== tenant.slug) {
      alert(`Token incorreto. Digite exatamente: ${tenant.slug}`);
      return;
    }
    if (deletionReason.trim().length < 10) {
      alert('Motivo obrigatório (mínimo 10 caracteres)');
      return;
    }
    if (!window.confirm(`ÚLTIMA CONFIRMAÇÃO: Excluir PERMANENTEMENTE o tenant "${tenant.nome}"? Esta ação é IRREVERSÍVEL.`)) return;

    try {
      setDeletionLoading(true);
      await superAdminService.hardDeleteTenant(tenant.id, deletionConfirmToken, deletionReason.trim());
      setDeletionModal(null);
      await loadTenants();
      alert(`Tenant "${tenant.nome}" excluído permanentemente.`);
    } catch (err: any) {
      alert(err.response?.data?.message || 'Erro ao excluir tenant');
    } finally {
      setDeletionLoading(false);
    }
  };

  // Remover proteção Demo Interno
  const handleUnmarkAsDemo = async (tenant: TenantSummary) => {
    const reason = window.prompt(`Motivo para remover proteção Demo de "${tenant.nome}" (esta ação permite suspend/delete):`);
    if (!reason || reason.trim().length < 5) return;

    try {
      setActionLoading(true);
      await superAdminService.unmarkAsDemo(tenant.id, reason.trim());
      await loadTenants();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Erro ao remover proteção Demo Interno');
    } finally {
      setActionLoading(false);
    }
  };

  // Alterar plano
  const handleChangePlan = async (tenant: TenantSummary) => {
    const planos = ['FREE', 'BASIC', 'PRO', 'ENTERPRISE'];
    const novoPlano = window.prompt(
      `Plano atual: ${tenant.plano}\nNovo plano (${planos.join(', ')}):`
    );
    if (!novoPlano || !planos.includes(novoPlano.toUpperCase())) return;
    const reason = window.prompt('Motivo da alteração de plano (obrigatório):');
    if (!reason || reason.trim().length < 5) return;

    try {
      setActionLoading(true);
      await superAdminService.changePlan(tenant.id, novoPlano.toUpperCase() as any, reason.trim());
      await loadTenants();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Erro ao alterar plano');
    } finally {
      setActionLoading(false);
    }
  };

  const getStatusBadge = (status: string) => {
    const styles: Record<string, string> = {
      ATIVO: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300',
      SUSPENSO: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300',
      TRIAL: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-300',
      INATIVO: 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400',
    };
    return styles[status] || 'bg-gray-100 text-gray-800';
  };

  const formatTrialEndsAt = (tenant: TenantSummary): string | null => {
    const dateStr = tenant.trialEndsAt ?? tenant.trialExpiresAt;
    if (!dateStr || tenant.status !== 'TRIAL') return null;
    const date = new Date(dateStr);
    const now = new Date();
    const daysLeft = Math.ceil((date.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    if (daysLeft < 0) return 'Expirado';
    if (daysLeft === 0) return 'Expira hoje';
    return `${daysLeft}d`;
  };

  const getPlanoBadge = (plano: string) => {
    const styles: Record<string, string> = {
      FREE: 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300',
      BASIC: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300',
      PRO: 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-300',
      ENTERPRISE: 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-300',
    };
    return styles[plano] || 'bg-gray-100 text-gray-800';
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Building2 className="h-6 w-6" />
            Gestão de Empresas (Tenants)
          </h1>
          <p className="text-muted-foreground">
            Gerencie todos os estabelecimentos cadastrados na plataforma
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={loadTenants}
            disabled={loading}
            className="flex items-center gap-2 px-4 py-2 border rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
          <button
            onClick={() => router.push('/super-admin')}
            className="flex items-center gap-2 px-4 py-2 bg-primary text-white rounded-lg hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" />
            Novo Tenant
          </button>
        </div>
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap gap-4 p-4 bg-gray-50 dark:bg-gray-800 rounded-lg">
        <div className="flex-1 min-w-[200px]">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input
              type="text"
              placeholder="Buscar por nome ou slug..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600"
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Filter className="h-4 w-4 text-gray-400" />
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600"
          >
            <option value="all">Todos os Status</option>
            <option value="ATIVO">Ativo</option>
            <option value="SUSPENSO">Suspenso</option>
            <option value="TRIAL">Trial</option>
            <option value="INATIVO">Inativo</option>
          </select>
          <select
            value={filterLifecycle}
            onChange={(e) => setFilterLifecycle(e.target.value)}
            className="px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600"
          >
            <option value="all">Lifecycle: Todos</option>
            <option value="DEMO">🛡 Demo Interno</option>
            <option value="TRIAL_ATIVO">⏳ Trial Ativo</option>
            <option value="TRIAL_VENCIDO">🔴 Trial Vencido</option>
            <option value="SUSPENSO">🚫 Suspensos</option>
          </select>
          <select
            value={filterPlano}
            onChange={(e) => setFilterPlano(e.target.value)}
            className="px-3 py-2 border rounded-lg dark:bg-gray-700 dark:border-gray-600"
          >
            <option value="all">Todos os Planos</option>
            <option value="FREE">Free</option>
            <option value="BASIC">Basic</option>
            <option value="PRO">Pro</option>
            <option value="ENTERPRISE">Enterprise</option>
          </select>
        </div>
      </div>

      {/* Erro */}
      {error && (
        <div className="p-4 bg-red-50 text-red-700 rounded-lg dark:bg-red-900/20 dark:text-red-400">
          {error}
        </div>
      )}

      {/* Tabela */}
      <div className="bg-white dark:bg-gray-800 rounded-lg border overflow-hidden">
        <table className="w-full">
          <thead className="bg-gray-50 dark:bg-gray-700">
            <tr>
              <th className="px-4 py-3 text-left text-sm font-medium text-gray-600 dark:text-gray-300">
                Empresa
              </th>
              <th className="px-4 py-3 text-left text-sm font-medium text-gray-600 dark:text-gray-300">
                Slug
              </th>
              <th className="px-4 py-3 text-left text-sm font-medium text-gray-600 dark:text-gray-300">
                Status
              </th>
              <th className="px-4 py-3 text-left text-sm font-medium text-gray-600 dark:text-gray-300">
                Plano
              </th>
              <th className="px-4 py-3 text-left text-sm font-medium text-gray-600 dark:text-gray-300">
                Trial
              </th>
              <th className="px-4 py-3 text-left text-sm font-medium text-gray-600 dark:text-gray-300">
                Funcionários
              </th>
              <th className="px-4 py-3 text-left text-sm font-medium text-gray-600 dark:text-gray-300">
                Mesas
              </th>
              <th className="px-4 py-3 text-left text-sm font-medium text-gray-600 dark:text-gray-300">
                Criado em
              </th>
              <th className="px-4 py-3 text-right text-sm font-medium text-gray-600 dark:text-gray-300">
                Ações
              </th>
            </tr>
          </thead>
          <tbody className="divide-y dark:divide-gray-700">
            {filteredTenants.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-gray-500">
                  Nenhum tenant encontrado
                </td>
              </tr>
            ) : (
              filteredTenants.map((tenant) => (
                <tr
                  key={tenant.id}
                  className={`hover:bg-gray-50 dark:hover:bg-gray-700/50 ${
                    tenant.lifecycleType === 'DEMO_INTERNAL'
                      ? 'bg-purple-50/50 dark:bg-purple-900/10'
                      : ''
                  }`}
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{tenant.nome}</span>
                      {tenant.lifecycleType === 'DEMO_INTERNAL' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-full bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-300">
                          <Shield className="h-3 w-3" />
                          DEMO
                        </span>
                      )}
                      {tenant.scheduledDeletionAt && (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-full bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300"
                          title={`Exclusão agendada: ${new Date(tenant.scheduledDeletionAt).toLocaleDateString('pt-BR')}`}
                        >
                          <Trash2 className="h-3 w-3" />
                          DEL {new Date(tenant.scheduledDeletionAt).toLocaleDateString('pt-BR')}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-400">
                    {tenant.slug}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-1 text-xs font-medium rounded-full ${getStatusBadge(tenant.status)}`}>
                      {tenant.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-1 text-xs font-medium rounded-full ${getPlanoBadge(tenant.plano)}`}>
                      {tenant.plano}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-sm">
                    {(() => {
                      if (tenant.lifecycleType === 'DEMO_INTERNAL') {
                        return <span className="text-purple-500 text-xs">—</span>;
                      }
                      const label = formatTrialEndsAt(tenant);
                      if (!label) return <span className="text-gray-400 text-xs">—</span>;
                      const isExpired = label === 'Expirado';
                      const isUrgent = label.startsWith('Expira') || (label.endsWith('d') && parseInt(label) <= 3);
                      return (
                        <span className={`text-xs font-medium ${
                          isExpired ? 'text-red-600' : isUrgent ? 'text-orange-500' : 'text-yellow-600'
                        }`}>
                          {label}
                        </span>
                      );
                    })()}
                  </td>
                  <td className="px-4 py-3 text-sm">{tenant.totalFuncionarios}</td>
                  <td className="px-4 py-3 text-sm">{tenant.mesasTotal}</td>

                  <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-400">
                    {new Date(tenant.createdAt).toLocaleDateString('pt-BR')}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        onClick={() => handleChangePlan(tenant)}
                        disabled={actionLoading || tenant.lifecycleType === 'DEMO_INTERNAL'}
                        className="p-2 hover:bg-gray-100 dark:hover:bg-gray-600 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"
                        title={tenant.lifecycleType === 'DEMO_INTERNAL' ? 'Demo Interno — plano não alterável' : 'Alterar Plano'}
                      >
                        <ArrowUpCircle className="h-4 w-4 text-purple-600" />
                      </button>
                      <button
                        onClick={() => setSelectedTenantId(tenant.id)}
                        disabled={actionLoading}
                        className="p-2 hover:bg-gray-100 dark:hover:bg-gray-600 rounded-lg"
                        title="Ver Detalhes"
                      >
                        <Eye className="h-4 w-4 text-blue-600" />
                      </button>
                      {tenant.lifecycleType === 'DEMO_INTERNAL' ? (
                        <button
                          onClick={() => handleUnmarkAsDemo(tenant)}
                          disabled={actionLoading}
                          className="p-2 hover:bg-gray-100 dark:hover:bg-gray-600 rounded-lg"
                          title="Remover proteção Demo Interno"
                        >
                          <ShieldOff className="h-4 w-4 text-orange-500" />
                        </button>
                      ) : (
                        <button
                          onClick={() => handleMarkAsDemo(tenant)}
                          disabled={actionLoading}
                          className="p-2 hover:bg-gray-100 dark:hover:bg-gray-600 rounded-lg"
                          title="Marcar como Demo Interno"
                        >
                          <Shield className="h-4 w-4 text-purple-500" />
                        </button>
                      )}
                      {tenant.status === 'TRIAL' && tenant.lifecycleType === 'NORMAL' && (
                        <>
                          <button
                            onClick={() => handleExtendTrial(tenant)}
                            disabled={actionLoading}
                            className="p-2 hover:bg-gray-100 dark:hover:bg-gray-600 rounded-lg"
                            title="Estender trial"
                          >
                            <CalendarPlus className="h-4 w-4 text-blue-500" />
                          </button>
                          {isTrialExpired(tenant) && (
                            <button
                              onClick={() => handleSuspendByTrial(tenant)}
                              disabled={actionLoading}
                              className="p-2 hover:bg-gray-100 dark:hover:bg-gray-600 rounded-lg"
                              title="Suspender por trial vencido"
                            >
                              <Ban className="h-4 w-4 text-red-500" />
                            </button>
                          )}
                          <button
                            onClick={() => handleEndTrial(tenant)}
                            disabled={actionLoading}
                            className="p-2 hover:bg-gray-100 dark:hover:bg-gray-600 rounded-lg"
                            title="Encerrar trial (→ INATIVO)"
                          >
                            <XCircle className="h-4 w-4 text-gray-500" />
                          </button>
                        </>
                      )}
                      {tenant.status === 'SUSPENSO' && tenant.scheduledDeletionAt && tenant.lifecycleType !== 'DEMO_INTERNAL' && (
                        <button
                          onClick={() => handleOpenDeletionModal(tenant)}
                          disabled={actionLoading}
                          className="p-2 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                          title="Relatório de exclusão / Hard delete"
                        >
                          <FileSearch className="h-4 w-4 text-red-700" />
                        </button>
                      )}
                      {tenant.status === 'ATIVO' || tenant.status === 'TRIAL' ? (
                        <button
                          onClick={() => handleSuspend(tenant)}
                          disabled={actionLoading || tenant.lifecycleType === 'DEMO_INTERNAL'}
                          className="p-2 hover:bg-gray-100 dark:hover:bg-gray-600 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"
                          title={tenant.lifecycleType === 'DEMO_INTERNAL' ? 'Demo Interno — não pode ser suspenso' : 'Suspender'}
                        >
                          <Ban className="h-4 w-4 text-red-600" />
                        </button>
                      ) : (
                        <button
                          onClick={() => handleReactivate(tenant)}
                          disabled={actionLoading}
                          className="p-2 hover:bg-gray-100 dark:hover:bg-gray-600 rounded-lg"
                          title="Reativar"
                        >
                          <CheckCircle className="h-4 w-4 text-green-600" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Resumo */}
      <div className="text-sm text-gray-500 dark:text-gray-400">
        Mostrando {filteredTenants.length} de {tenants.length} tenants
      </div>

      {/* Modal de Detalhes */}
      {selectedTenantId && (
        <TenantDetailsModal
          tenantId={selectedTenantId}
          onClose={() => setSelectedTenantId(null)}
          onUpdate={loadTenants}
        />
      )}

      {/* Modal de Exclusão Controlada */}
      {deletionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 rounded-t-2xl">
              <div className="flex items-center gap-3">
                <AlertTriangle className="h-6 w-6 text-red-600 flex-shrink-0" />
                <div>
                  <h2 className="text-lg font-bold text-red-800 dark:text-red-300">Exclusão Permanente de Tenant</h2>
                  <p className="text-sm text-red-600 dark:text-red-400">{deletionModal.tenant.nome} ({deletionModal.tenant.slug})</p>
                </div>
              </div>
            </div>

            <div className="p-6 space-y-5">
              {/* Relatório dry-run */}
              {!deletionModal.report ? (
                <div className="flex items-center gap-2 text-gray-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span className="text-sm">Gerando relatório...</span>
                </div>
              ) : (
                <>
                  {/* Bloqueio ativo */}
                  {deletionModal.report.blocked && (
                    <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4">
                      <div className="flex items-center gap-2 mb-1">
                        <AlertTriangle className="h-4 w-4 text-yellow-600" />
                        <span className="font-semibold text-yellow-800">Exclusão bloqueada</span>
                      </div>
                      <p className="text-sm text-yellow-700">{deletionModal.report.blockReason}</p>
                    </div>
                  )}

                  {/* Resumo de dados */}
                  <div>
                    <h3 className="font-semibold text-gray-700 dark:text-gray-300 mb-2">
                      Dados que serão excluídos ({deletionModal.report.totalRows} registros totais)
                    </h3>
                    <div className="grid grid-cols-2 gap-2">
                      {deletionModal.report.items.filter(i => i.count > 0).map(item => (
                        <div key={item.table} className="flex justify-between text-sm bg-gray-50 dark:bg-gray-700 rounded px-3 py-1.5">
                          <span className="text-gray-600 dark:text-gray-400 font-mono">{item.table}</span>
                          <span className="font-semibold text-red-600">{item.count}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Formulário de confirmação */}
                  {!deletionModal.report.blocked && (
                    <div className="space-y-4 border-t pt-4">
                      <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-700 rounded-lg p-3 text-sm text-red-700 dark:text-red-300">
                        <strong>Esta ação é IRREVERSÍVEL.</strong> Todos os dados operacionais serão removidos permanentemente.
                        Logs de auditoria serão retidos por 12 meses.
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                          Token de confirmação (digite o slug exato: <code className="bg-gray-100 dark:bg-gray-700 px-1 rounded">{deletionModal.tenant.slug}</code>)
                        </label>
                        <input
                          type="text"
                          value={deletionConfirmToken}
                          onChange={e => setDeletionConfirmToken(e.target.value)}
                          placeholder={deletionModal.tenant.slug}
                          className="w-full px-3 py-2 border rounded-lg text-sm font-mono border-red-300 focus:ring-red-500 focus:border-red-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                          Motivo da exclusão (mín. 10 caracteres)
                        </label>
                        <textarea
                          value={deletionReason}
                          onChange={e => setDeletionReason(e.target.value)}
                          rows={3}
                          placeholder="Descreva o motivo da exclusão permanente..."
                          className="w-full px-3 py-2 border rounded-lg text-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                        />
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Rodapé do modal */}
            <div className="p-6 border-t flex justify-end gap-3">
              <button
                onClick={() => setDeletionModal(null)}
                className="px-4 py-2 text-sm rounded-lg border hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                Cancelar
              </button>
              {deletionModal.report && !deletionModal.report.blocked && (
                <button
                  onClick={handleHardDelete}
                  disabled={deletionLoading || deletionConfirmToken !== deletionModal.tenant.slug || deletionReason.trim().length < 10}
                  className="px-4 py-2 text-sm rounded-lg bg-red-600 text-white font-semibold hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  {deletionLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                  Excluir Permanentemente
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
