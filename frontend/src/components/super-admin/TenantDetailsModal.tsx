'use client';

import { useState, useEffect } from 'react';
import superAdminService, {
  TenantFuncionario,
  TenantDetails,
  TenantEmpresa,
  TenantHealth,
  AlertSeverity,
} from '@/services/superAdminService';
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
} from 'lucide-react';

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
  const [activeTab, setActiveTab] = useState<'info' | 'saude' | 'acoes' | 'empresa' | 'funcionarios' | 'senha'>('info');
  const [empresa, setEmpresa] = useState<TenantEmpresa | null>(null);
  const [empresaForm, setEmpresaForm] = useState({ nomeFantasia: '', razaoSocial: '', cnpj: '', telefone: '', email: '', endereco: '' });
  const [savingEmpresa, setSavingEmpresa] = useState(false);
  const [cepLoading, setCepLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<TenantHealth | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [actionRunning, setActionRunning] = useState<string | null>(null);
  
  // Form states
  const [nome, setNome] = useState('');
  const [cnpj, setCnpj] = useState('');
  
  // Reset password states
  const [novaSenha, setNovaSenha] = useState('');
  const [confirmarSenha, setConfirmarSenha] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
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

  const handleResetPassword = async () => {
    if (!novaSenha || novaSenha !== confirmarSenha) {
      setError('As senhas não coincidem');
      return;
    }
    
    if (novaSenha.length < 6) {
      setError('A senha deve ter pelo menos 6 caracteres');
      return;
    }
    
    try {
      setSaving(true);
      setError(null);
      
      const result = await superAdminService.resetAdminPassword(tenantId, novaSenha);
      
      setResetSuccess(`Senha resetada com sucesso para: ${result.email}`);
      setNovaSenha('');
      setConfirmarSenha('');
    } catch (err: any) {
      setError(err.response?.data?.message || 'Erro ao resetar senha');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!tenant) return;
    
    const confirmText = prompt(`Digite "${tenant.slug}" para confirmar a DESATIVAÇÃO:`);
    if (confirmText !== tenant.slug) {
      alert('Texto de confirmação incorreto');
      return;
    }
    
    try {
      setSaving(true);
      await superAdminService.deleteTenant(tenantId);
      onUpdate();
      onClose();
    } catch (err: any) {
      setError(err.response?.data?.message || 'Erro ao deletar');
      setSaving(false);
    }
  };

  const handleHardDelete = async () => {
    if (!tenant) return;
    
    const expectedText = `DELETAR ${tenant.slug}`;
    const confirmText = prompt(`⚠️ ATENÇÃO: Esta ação é IRREVERSÍVEL!\n\nTodos os dados serão PERMANENTEMENTE removidos:\n- Funcionários\n- Comandas\n- Pedidos\n- Mesas\n- Produtos\n- Ambientes\n- Empresa\n\nDigite "${expectedText}" para confirmar:`);
    
    if (!confirmText || confirmText.trim() !== expectedText) {
      alert(`❌ Texto de confirmação incorreto.\n\nEsperado: "${expectedText}"\nDigitado: "${confirmText || '(vazio)'}"`);
      return;
    }
    
    try {
      setSaving(true);
      const result = await superAdminService.hardDeleteTenant(tenantId);
      alert(`✅ ${result.message}\n\nDados removidos:\n${JSON.stringify(result.deletedData, null, 2)}`);
      onUpdate();
      onClose();
    } catch (err: any) {
      setError(err.response?.data?.message || 'Erro ao deletar permanentemente');
      setSaving(false);
    }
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

  const handleSaveEmpresa = async () => {
    try {
      setSavingEmpresa(true);
      setError(null);
      await superAdminService.updateEmpresaByTenant(tenantId, empresaForm);
      setResetSuccess('Dados da empresa atualizados com sucesso!');
      setTimeout(() => setResetSuccess(null), 3000);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Erro ao salvar empresa');
    } finally {
      setSavingEmpresa(false);
    }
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

  const getStatusBadge = (status: string) => {
    const styles: Record<string, string> = {
      ATIVO: 'bg-green-100 text-green-800',
      SUSPENSO: 'bg-red-100 text-red-800',
      TRIAL: 'bg-yellow-100 text-yellow-800',
      INATIVO: 'bg-gray-100 text-gray-800',
    };
    return styles[status] || 'bg-gray-100 text-gray-800';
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
        <div className="flex overflow-x-auto border-b dark:border-gray-700">
          {([
            { key: 'info', label: 'Informações', icon: Building2 },
            { key: 'saude', label: 'Saúde', icon: Heart },
            { key: 'acoes', label: 'Ações', icon: Zap },
            { key: 'funcionarios', label: `Funcionários (${funcionarios.length})`, icon: Users },
            { key: 'empresa', label: 'Empresa', icon: Building2 },
            { key: 'senha', label: 'Resetar Senha', icon: Key },
          ] as const).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => {
                setActiveTab(key as any);
                if (key === 'saude') loadHealth();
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

              {/* Status e Plano */}
              <div className="flex gap-4">
                <div>
                  <span className="text-sm text-gray-500">Status:</span>
                  <span className={`ml-2 px-2 py-1 text-xs font-medium rounded-full ${getStatusBadge(tenant.status)}`}>
                    {tenant.status}
                  </span>
                </div>
                <div>
                  <span className="text-sm text-gray-500">Plano:</span>
                  <span className="ml-2 px-2 py-1 text-xs font-medium rounded-full bg-purple-100 text-purple-800">
                    {tenant.plano}
                  </span>
                </div>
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
                  <button
                    onClick={handleHardDelete}
                    disabled={saving}
                    className="flex items-center gap-2 px-4 py-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                    title="Remove permanentemente todos os dados (IRREVERSÍVEL)"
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
                  onClick={() => handleAction('resend', () => superAdminService.resetAdminPassword(tenantId, '').catch(() =>
                    fetch(`/api/proxy/super-admin/tenants/${tenantId}/resend-welcome-email`, { method: 'POST', headers: { Authorization: `Bearer ${document.cookie}` } }).then(r => r.json())
                  ))}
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
                  onClick={() => handleAction('link', async () => {
                    const r = await superAdminService.getTenantDetails(tenantId);
                    return { message: `Admin: ${r.admin?.email || 'não encontrado'}` };
                  })}
                  className="w-full flex items-center gap-3 p-3 text-left border rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
                >
                  {actionRunning === 'link' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Link className="h-5 w-5 text-purple-500" />}
                  <div>
                    <p className="font-medium text-sm">Verificar Admin do Tenant</p>
                    <p className="text-xs text-gray-500">Exibe o e-mail do admin atual</p>
                  </div>
                </button>
              </div>

              <div className="space-y-2">
                <h4 className="font-medium text-sm text-gray-500 uppercase tracking-wide">Status</h4>
                {tenant.status !== 'SUSPENSO' ? (
                  <button
                    disabled={!!actionRunning}
                    onClick={() => {
                      const motivo = prompt('Motivo da suspensão:');
                      if (!motivo) return;
                      handleAction('suspend', () => superAdminService.suspendTenant(tenantId, motivo));
                    }}
                    className="w-full flex items-center gap-3 p-3 text-left border border-red-200 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-50"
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
                    onClick={() => handleAction('reactivate', () => superAdminService.reactivateTenant(tenantId))}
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
                  onClick={() => {
                    const planos = ['FREE', 'BASIC', 'PRO', 'ENTERPRISE'];
                    const novo = prompt(`Plano atual: ${tenant.plano}\nNovo plano (${planos.join(', ')}):`)
                    if (!novo || !planos.includes(novo.toUpperCase())) return;
                    handleAction('plan', () => superAdminService.changePlan(tenantId, novo.toUpperCase()));
                  }}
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
                <button
                  disabled={!!actionRunning}
                  onClick={handleHardDelete}
                  className="w-full flex items-center gap-3 p-3 text-left border border-red-300 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-50"
                >
                  <Trash2 className="h-5 w-5 text-red-600" />
                  <div>
                    <p className="font-medium text-sm text-red-700 dark:text-red-400">Deletar Permanentemente</p>
                    <p className="text-xs text-gray-500">⚠️ IRREVERSÍVEL — remove todos os dados</p>
                  </div>
                </button>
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
        </div>
      </div>
    </div>
  );
}
