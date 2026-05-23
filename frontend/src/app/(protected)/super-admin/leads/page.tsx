'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'next/navigation';
import {
  getLeads,
  getLeadMetrics,
  getLeadDetail,
  updateLeadStatus,
  CommercialLeadSummary,
  CommercialLeadDetail,
  LeadMetrics,
  LeadStatus,
  LeadListQuery,
  LEAD_STATUS_LABELS,
  LEAD_STATUS_COLORS,
} from '@/services/superAdminLeadService';
import {
  Users,
  Search,
  RefreshCw,
  Loader2,
  Filter,
  ChevronLeft,
  ChevronRight,
  Eye,
  CheckCircle2,
  PhoneCall,
  Star,
  XCircle,
  AlertCircle,
  TrendingUp,
  Clock,
  UserCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

const STATUS_ICON: Record<LeadStatus, React.ReactNode> = {
  new: <AlertCircle className="h-3 w-3" />,
  contacted: <PhoneCall className="h-3 w-3" />,
  qualified: <Star className="h-3 w-3" />,
  trial_started: <TrendingUp className="h-3 w-3" />,
  converted: <CheckCircle2 className="h-3 w-3" />,
  lost: <XCircle className="h-3 w-3" />,
  invalid: <XCircle className="h-3 w-3" />,
};

export default function LeadsPage() {
  const { user } = useAuth();
  const router = useRouter();

  const [leads, setLeads] = useState<CommercialLeadSummary[]>([]);
  const [metrics, setMetrics] = useState<LeadMetrics | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [metricsLoading, setMetricsLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<LeadStatus | 'all'>('all');
  const [filterPlan, setFilterPlan] = useState('all');

  const [selectedLead, setSelectedLead] = useState<CommercialLeadDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);

  const [editStatus, setEditStatus] = useState<LeadStatus | ''>('');
  const [editNotes, setEditNotes] = useState('');
  const [editLostReason, setEditLostReason] = useState('');
  const [saving, setSaving] = useState(false);

  const LIMIT = 20;

  useEffect(() => {
    if (user?.cargo !== 'SUPER_ADMIN') {
      router.push('/dashboard');
    }
  }, [user, router]);

  const loadMetrics = useCallback(async () => {
    try {
      setMetricsLoading(true);
      const m = await getLeadMetrics();
      setMetrics(m);
    } catch {
      toast.error('Erro ao carregar métricas de leads.');
    } finally {
      setMetricsLoading(false);
    }
  }, []);

  const loadLeads = useCallback(async () => {
    try {
      setLoading(true);
      const query: LeadListQuery = {
        page,
        limit: LIMIT,
        search: search || undefined,
        status: filterStatus === 'all' ? undefined : filterStatus,
        planInterest: filterPlan === 'all' ? undefined : (filterPlan as any),
      };
      const result = await getLeads(query);
      setLeads(result.data);
      setTotal(result.total);
    } catch {
      toast.error('Erro ao carregar leads.');
    } finally {
      setLoading(false);
    }
  }, [page, search, filterStatus, filterPlan]);

  useEffect(() => {
    loadMetrics();
  }, [loadMetrics]);

  useEffect(() => {
    loadLeads();
  }, [loadLeads]);

  const openDetail = async (id: string) => {
    try {
      setDetailLoading(true);
      setDetailOpen(true);
      const detail = await getLeadDetail(id);
      setSelectedLead(detail);
      setEditStatus(detail.status);
      setEditNotes(detail.notes ?? '');
      setEditLostReason(detail.lostReason ?? '');
    } catch {
      toast.error('Erro ao carregar detalhe do lead.');
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  };

  const saveLeadUpdate = async () => {
    if (!selectedLead) return;
    try {
      setSaving(true);
      const updated = await updateLeadStatus(selectedLead.id, {
        status: editStatus || undefined,
        notes: editNotes || undefined,
        lostReason: editLostReason || undefined,
      });
      setSelectedLead(updated as any);
      toast.success('Lead atualizado com sucesso.');
      loadLeads();
      loadMetrics();
    } catch {
      toast.error('Não foi possível atualizar o lead agora.');
    } finally {
      setSaving(false);
    }
  };

  const totalPages = Math.ceil(total / LIMIT);

  const formatDate = (d: string | null | undefined) => {
    if (!d) return '—';
    return new Date(d).toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
    });
  };

  if (user?.cargo !== 'SUPER_ADMIN') return null;

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Users className="h-6 w-6 text-amber-500" />
            Leads Comerciais
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Acompanhe e gerencie os leads de cadastro e trial da plataforma.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => { loadLeads(); loadMetrics(); }}>
          <RefreshCw className="h-4 w-4 mr-2" />
          Atualizar
        </Button>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Total', value: metrics?.total ?? '—', icon: <Users className="h-4 w-4 text-gray-500" /> },
          { label: 'Novos (7d)', value: metrics?.newLast7Days ?? '—', icon: <TrendingUp className="h-4 w-4 text-blue-500" /> },
          { label: 'Trial Iniciado', value: metrics?.trialStarted ?? '—', icon: <CheckCircle2 className="h-4 w-4 text-green-500" /> },
          { label: 'Sem contato (3d)', value: metrics?.noContactLast3Days ?? '—', icon: <Clock className="h-4 w-4 text-orange-500" /> },
          { label: 'Convertidos', value: metrics?.byStatus?.converted ?? '—', icon: <UserCheck className="h-4 w-4 text-emerald-500" /> },
          { label: 'Perdidos', value: metrics?.byStatus?.lost ?? '—', icon: <XCircle className="h-4 w-4 text-red-500" /> },
        ].map((m) => (
          <Card key={m.label} className="py-3">
            <CardContent className="px-4 flex flex-col gap-1">
              <div className="flex items-center gap-1.5">
                {m.icon}
                <span className="text-xs text-muted-foreground">{m.label}</span>
              </div>
              <span className="text-2xl font-bold">
                {metricsLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : m.value}
              </span>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Buscar por nome, e-mail ou estabelecimento..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="pl-9"
          />
        </div>
        <Select value={filterStatus} onValueChange={(v) => { setFilterStatus(v as LeadStatus | 'all'); setPage(1); }}>
          <SelectTrigger className="w-44">
            <Filter className="h-3 w-3 mr-1" />
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os status</SelectItem>
            {(Object.entries(LEAD_STATUS_LABELS) as [LeadStatus, string][]).map(([k, v]) => (
              <SelectItem key={k} value={k}>{v}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filterPlan} onValueChange={(v) => { setFilterPlan(v); setPage(1); }}>
          <SelectTrigger className="w-40">
            <SelectValue placeholder="Plano" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os planos</SelectItem>
            {['FREE', 'BASIC', 'PRO', 'ENTERPRISE'].map((p) => (
              <SelectItem key={p} value={p}>{p}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Tabela */}
      <div className="rounded-xl border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="text-left px-4 py-3 font-medium">Estabelecimento</th>
                <th className="text-left px-4 py-3 font-medium">Responsável</th>
                <th className="text-left px-4 py-3 font-medium">Telefone</th>
                <th className="text-left px-4 py-3 font-medium">Plano</th>
                <th className="text-left px-4 py-3 font-medium">Origem</th>
                <th className="text-left px-4 py-3 font-medium">Status</th>
                <th className="text-left px-4 py-3 font-medium">Cadastro</th>
                <th className="text-left px-4 py-3 font-medium">Último contato</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-muted-foreground">
                    <Loader2 className="h-6 w-6 animate-spin mx-auto" />
                  </td>
                </tr>
              ) : leads.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-muted-foreground">
                    Nenhum lead encontrado para os filtros selecionados.
                  </td>
                </tr>
              ) : (
                leads.map((lead) => (
                  <tr key={lead.id} className="border-t hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3 font-medium max-w-[180px] truncate">{lead.businessName}</td>
                    <td className="px-4 py-3 text-muted-foreground max-w-[160px] truncate">{lead.responsibleName}</td>
                    <td className="px-4 py-3 text-muted-foreground font-mono text-xs">{lead.phoneMasked ?? '—'}</td>
                    <td className="px-4 py-3">
                      {lead.planInterest ? (
                        <span className="text-xs font-medium">{lead.planInterest}</span>
                      ) : '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{lead.source ?? '—'}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium ${LEAD_STATUS_COLORS[lead.status]}`}>
                        {STATUS_ICON[lead.status]}
                        {LEAD_STATUS_LABELS[lead.status]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{formatDate(lead.createdAt)}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{formatDate(lead.lastContactAt)}</td>
                    <td className="px-4 py-3">
                      <Button variant="ghost" size="sm" onClick={() => openDetail(lead.id)}>
                        <Eye className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Paginação */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">
            {total} lead{total !== 1 ? 's' : ''} encontrado{total !== 1 ? 's' : ''}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page === 1}
              onClick={() => setPage((p) => p - 1)}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-sm">{page} / {totalPages}</span>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Dialog de Detalhe */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-amber-500" />
              Detalhe do Lead
            </DialogTitle>
          </DialogHeader>

          {detailLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin" />
            </div>
          ) : selectedLead ? (
            <div className="space-y-5">
              {/* Dados principais */}
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">Estabelecimento</p>
                  <p className="font-medium">{selectedLead.businessName}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">Responsável</p>
                  <p className="font-medium">{selectedLead.responsibleName}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">E-mail</p>
                  <p className="font-medium break-all">{selectedLead.email}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">Telefone</p>
                  <p className="font-medium font-mono">{selectedLead.phone ?? selectedLead.phoneMasked ?? '—'}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">Documento</p>
                  <p className="font-medium font-mono">{selectedLead.document ?? selectedLead.documentMasked ?? '—'}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">Cidade / Estado</p>
                  <p className="font-medium">{[selectedLead.city, selectedLead.state].filter(Boolean).join(' / ') || '—'}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">Plano de Interesse</p>
                  <p className="font-medium">{selectedLead.planInterest ?? '—'}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">Origem</p>
                  <p className="font-medium">{selectedLead.source ?? '—'}{selectedLead.campaign ? ` / ${selectedLead.campaign}` : ''}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">Tenant vinculado</p>
                  <p className="font-medium font-mono text-xs">{selectedLead.tenantId ?? '—'}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">Consentimento LGPD</p>
                  <p className="font-medium">
                    {selectedLead.lgpdConsent
                      ? `✅ Aceito em ${formatDate(selectedLead.lgpdConsentAt)} (v${selectedLead.lgpdConsentVersion ?? '?'})`
                      : '❌ Não registrado'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">Cadastro</p>
                  <p className="font-medium">{formatDate(selectedLead.createdAt)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">Último contato</p>
                  <p className="font-medium">{formatDate(selectedLead.lastContactAt)}</p>
                </div>
              </div>

              <hr />

              {/* Editar status */}
              <div className="space-y-3">
                <p className="text-sm font-semibold">Atualizar lead</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs text-muted-foreground mb-1">Status</p>
                    <Select value={editStatus} onValueChange={(v) => setEditStatus(v as LeadStatus)}>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecionar status" />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.entries(LEAD_STATUS_LABELS) as [LeadStatus, string][]).map(([k, v]) => (
                          <SelectItem key={k} value={k}>{v}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {editStatus === 'lost' && (
                    <div>
                      <p className="text-xs text-muted-foreground mb-1">Motivo da perda</p>
                      <Input
                        placeholder="Ex: Preço, concorrente, sem interesse..."
                        value={editLostReason}
                        onChange={(e) => setEditLostReason(e.target.value)}
                      />
                    </div>
                  )}
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-1">Observações internas</p>
                  <Textarea
                    placeholder="Anotações sobre contato, interesse, próximos passos..."
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    rows={3}
                  />
                </div>
                <Button onClick={saveLeadUpdate} disabled={saving} className="w-full">
                  {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  Salvar alterações
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
