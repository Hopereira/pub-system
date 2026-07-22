'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { 
  DollarSign, 
  Clock, 
  Package, 
  TrendingUp,
  Users,
  ChefHat,
  RefreshCw,
  Calendar,
  Download,
  BarChart2,
  AlertTriangle,
  CheckCircle,
  Info,
  CreditCard,
  Receipt,
  Search,
  Filter,
  ArrowUpDown,
} from 'lucide-react';
import { getRelatorioGeral } from '@/services/analyticsService';
import { caixaService } from '@/services/caixaService';
import { RelatorioGeral } from '@/types/analytics';
import { 
  RelatorioFinanceiroCompleto, 
  AuditoriaVendasDashboard,
  FiltroRelatorioFinanceiro,
} from '@/types/analytics-financeiro';
import { toast } from 'sonner';
import { logger } from '@/lib/logger';
import usePlanFeatures, { FeatureGate, Feature } from '@/hooks/usePlanFeatures';
import { useAuth } from '@/context/AuthContext';
import { RoleGuard } from '@/components/guards/RoleGuard';

// Types
type PeriodoRelatorio = 'hoje' | 'ontem' | '7d' | '15d' | '30d' | '90d' | 'mes_atual' | 'mes_anterior' | 'ano_atual' | 'personalizado';
type TabAtiva = 'financeiro' | 'operacional' | 'produtos' | 'auditoria';
type Agrupamento = 'hora' | 'dia' | 'semana' | 'mes' | 'formaPagamento' | 'produto' | 'categoria' | 'funcionario' | 'mesa' | 'ambiente' | 'caixa';

const PERIODO_OPTIONS: Record<PeriodoRelatorio, string> = {
  hoje: 'Hoje',
  ontem: 'Ontem',
  '7d': 'Últimos 7 dias',
  '15d': 'Últimos 15 dias',
  '30d': 'Últimos 30 dias',
  '90d': 'Últimos 90 dias',
  mes_atual: 'Mês atual',
  mes_anterior: 'Mês anterior',
  ano_atual: 'Ano atual',
  personalizado: 'Personalizado',
};

const AGRUPAMENTO_OPTIONS: Record<Agrupamento, string> = {
  hora: 'Hora',
  dia: 'Dia',
  semana: 'Semana',
  mes: 'Mês',
  formaPagamento: 'Forma de Pagamento',
  produto: 'Produto',
  categoria: 'Categoria',
  funcionario: 'Funcionário',
  mesa: 'Mesa',
  ambiente: 'Ambiente',
  caixa: 'Caixa',
};

function getPeriodoDates(periodo: PeriodoRelatorio): { dataInicio: string; dataFim: string } {
  const hoje = new Date();
  const fim = new Date();
  const inicio = new Date();

  switch (periodo) {
    case 'hoje':
      inicio.setHours(0, 0, 0, 0);
      break;
    case 'ontem':
      inicio.setDate(inicio.getDate() - 1);
      inicio.setHours(0, 0, 0, 0);
      fim.setDate(fim.getDate() - 1);
      fim.setHours(23, 59, 59, 999);
      break;
    case '7d':
      inicio.setDate(inicio.getDate() - 7);
      break;
    case '15d':
      inicio.setDate(inicio.getDate() - 15);
      break;
    case '30d':
      inicio.setDate(inicio.getDate() - 30);
      break;
    case '90d':
      inicio.setDate(inicio.getDate() - 90);
      break;
    case 'mes_atual':
      inicio.setDate(1);
      inicio.setHours(0, 0, 0, 0);
      break;
    case 'mes_anterior':
      inicio.setMonth(inicio.getMonth() - 1);
      inicio.setDate(1);
      inicio.setHours(0, 0, 0, 0);
      fim.setDate(0);
      fim.setHours(23, 59, 59, 999);
      break;
    case 'ano_atual':
      inicio.setMonth(0, 1);
      inicio.setHours(0, 0, 0, 0);
      break;
    case 'personalizado':
      break;
  }

  return {
    dataInicio: inicio.toISOString().split('T')[0],
    dataFim: fim.toISOString().split('T')[0],
  };
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
}

function formatPercent(value: number): string {
  return `${value.toFixed(1)}%`;
}

function RelatoriosPageContent() {
  const { user } = useAuth();
  const { hasFeature, loading: planLoading } = usePlanFeatures();
  const canUseCaixaAvancado = hasFeature(Feature.CAIXA_AVANCADO);
  const normalizedRole = String(user?.cargo || user?.role || '').toUpperCase();
  const canSeeRankingCta = ['ADMIN', 'GERENTE'].includes(normalizedRole) && hasFeature(Feature.ANALYTICS);
  const [relatorioFinanceiro, setRelatorioFinanceiro] = useState<RelatorioFinanceiroCompleto | null>(null);
  const [relatorioOperacional, setRelatorioOperacional] = useState<RelatorioGeral | null>(null);
  const [auditoria, setAuditoria] = useState<AuditoriaVendasDashboard | null>(null);
  const [activeTab, setActiveTab] = useState<TabAtiva>('operacional');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [erroFinanceiro, setErroFinanceiro] = useState<string | null>(null);
  const [erroOperacional, setErroOperacional] = useState<string | null>(null);
  const [erroAuditoria, setErroAuditoria] = useState<string | null>(null);
  const [periodo, setPeriodo] = useState<PeriodoRelatorio>('hoje');
  const [dataInicioCustom, setDataInicioCustom] = useState('');
  const [dataFimCustom, setDataFimCustom] = useState('');
  const [horaInicio, setHoraInicio] = useState('');
  const [horaFim, setHoraFim] = useState('');
  const [formaPagamento, setFormaPagamento] = useState('');
  const [valorMinimo, setValorMinimo] = useState('');
  const [valorMaximo, setValorMaximo] = useState('');
  const [agruparPor, setAgruparPor] = useState<Agrupamento>('dia');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const carregarRelatorios = useCallback(async () => {
    if (planLoading) return;

    setIsLoading(true);
    setErroFinanceiro(canUseCaixaAvancado ? null : 'Relatórios financeiros exigem caixa_avancado no plano');
    setErroOperacional(null);
    setErroAuditoria(canUseCaixaAvancado ? null : null);
    
    const { dataInicio, dataFim } = getPeriodoDates(periodo);
    const dataInicioFinal = periodo === 'personalizado' && dataInicioCustom ? dataInicioCustom : dataInicio;
    const dataFimFinal = periodo === 'personalizado' && dataFimCustom ? dataFimCustom : dataFim;
    
    try {
      const filtrosFinanceiro: FiltroRelatorioFinanceiro = {
        periodo,
        dataInicio: dataInicioFinal,
        dataFim: dataFimFinal,
        horaInicio: horaInicio || undefined,
        horaFim: horaFim || undefined,
        formaPagamento: formaPagamento || undefined,
        valorMinimo: valorMinimo ? parseFloat(valorMinimo) : undefined,
        valorMaximo: valorMaximo ? parseFloat(valorMaximo) : undefined,
        agruparPor,
        compararComPeriodoAnterior: true,
        limit: 100,
      };
      
      const [financeiroData, operacionalData, auditoriaData] = await Promise.all([
        canUseCaixaAvancado
          ? caixaService.getRelatorioFinanceiro(filtrosFinanceiro).catch((err) => {
              setErroFinanceiro('Erro ao carregar dados financeiros');
              logger.error('Erro financeiro', { error: err });
              return null;
            })
          : Promise.resolve(null),
        getRelatorioGeral({
          dataInicio: new Date(dataInicioFinal),
          dataFim: new Date(dataFimFinal),
          limite: 100,
        }).catch((err) => {
          setErroOperacional('Erro ao carregar dados operacionais');
          logger.error('Erro operacional', { error: err });
          return null;
        }),
        canUseCaixaAvancado
          ? caixaService.getAuditoriaVendasDashboard({
              periodo,
              dataInicio: dataInicioFinal,
              dataFim: dataFimFinal,
              horaInicio: horaInicio || undefined,
              horaFim: horaFim || undefined,
            }).catch((err) => {
              setErroAuditoria('Erro ao carregar auditoria');
              logger.error('Erro auditoria', { error: err });
              return null;
            })
          : Promise.resolve(null),
      ]);
      
      setRelatorioFinanceiro(financeiroData);
      setRelatorioOperacional(operacionalData);
      setAuditoria(auditoriaData);
      
      logger.log('✅ Relatórios V2 carregados', {
        module: 'RelatoriosPage',
        periodo,
        financeiro: financeiroData?.financeiro.totalVendas,
        operacional: operacionalData?.resumo.totalPedidos,
      });
    } catch (error) {
      logger.error('❌ Erro geral ao carregar relatórios', { module: 'RelatoriosPage', error: error as Error });
    } finally {
      setIsLoading(false);
    }
  }, [
    periodo,
    dataInicioCustom,
    dataFimCustom,
    horaInicio,
    horaFim,
    formaPagamento,
    valorMinimo,
    valorMaximo,
    agruparPor,
    canUseCaixaAvancado,
    planLoading,
  ]);

  useEffect(() => {
    carregarRelatorios();
  }, [carregarRelatorios]);

  useEffect(() => {
    if (!canUseCaixaAvancado && activeTab !== 'operacional') {
      setActiveTab('operacional');
    }
  }, [activeTab, canUseCaixaAvancado]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await carregarRelatorios();
    setIsRefreshing(false);
    toast.success('Relatórios atualizados!');
  };

  const handleExportarCSV = () => {
    const escapeCsv = (value: string | number | undefined | null): string => {
      const str = String(value ?? '');
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const rows: string[] = [];
    const { dataInicio, dataFim } = getPeriodoDates(periodo);
    
    rows.push('Pub System - Relatório V2');
    rows.push(`Período,${escapeCsv(dataInicio)} até ${escapeCsv(dataFim)}`);
    rows.push('');
    
    if (relatorioFinanceiro) {
      rows.push('FINANCEIRO - Vendas Recebidas (Caixa)');
      rows.push('Total Vendas (R$),Quantidade Vendas,Ticket Médio (R$),Maior Venda (R$),Menor Venda (R$)');
      rows.push(`${relatorioFinanceiro.financeiro.totalVendas.toFixed(2)},${relatorioFinanceiro.financeiro.quantidadeVendas},${relatorioFinanceiro.financeiro.ticketMedio.toFixed(2)},${relatorioFinanceiro.financeiro.maiorVenda.toFixed(2)},${relatorioFinanceiro.financeiro.menorVenda.toFixed(2)}`);
      rows.push('');
      
      if (relatorioFinanceiro.porFormaPagamento.length > 0) {
        rows.push('Vendas por Forma de Pagamento');
        rows.push('Forma de Pagamento,Quantidade,Total (R$)');
        relatorioFinanceiro.porFormaPagamento.forEach((fp) => {
          rows.push(`${escapeCsv(fp.formaPagamento)},${fp.quantidade},${fp.total.toFixed(2)}`);
        });
        rows.push('');
      }
      
      if (relatorioFinanceiro.produtosMaisVendidos.length > 0) {
        rows.push('Produtos Vendidos (Financeiro)');
        rows.push('Produto,Quantidade,Total (R$),Participação (%)');
        relatorioFinanceiro.produtosMaisVendidos.forEach((p) => {
          rows.push(`${escapeCsv(p.nome)},${p.quantidadeVendida},${p.totalVendido.toFixed(2)},${p.participacaoPercentual.toFixed(2)}`);
        });
        rows.push('');
      }
    }
    
    if (relatorioOperacional) {
      rows.push('OPERACIONAL - Pedidos Lançados');
      rows.push('Total Pedidos,Total Itens,Valor Total (R$),Tempo Médio Preparo (min)');
      rows.push(`${relatorioOperacional.resumo.totalPedidos},${relatorioOperacional.resumo.totalItens},${relatorioOperacional.resumo.valorTotal.toFixed(2)},${relatorioOperacional.resumo.tempoMedioPreparo}`);
      rows.push('');
      
      if (relatorioOperacional.produtosMaisVendidos.length > 0) {
        rows.push('Produtos Lançados (Operacional)');
        rows.push('Produto,Quantidade,Valor Total (R$)');
        relatorioOperacional.produtosMaisVendidos.forEach((p) => {
          rows.push(`${escapeCsv(p.produtoNome)},${p.quantidadeVendida},${p.valorTotal.toFixed(2)}`);
        });
        rows.push('');
      }
    }
    
    if (auditoria) {
      rows.push('AUDITORIA');
      rows.push('Total Caixa (R$),Total Pedidos Criados (R$),Diferença (R$),Tem Divergência');
      rows.push(`${auditoria.caixa.totalVendas.toFixed(2)},${auditoria.operacional.totalPedidosCriados.toFixed(2)},${auditoria.divergencias.valorDiferencaCaixaVsPedidosCriados.toFixed(2)},${auditoria.divergencias.temDivergencia ? 'Sim' : 'Não'}`);
      rows.push('');
      
      if (auditoria.diagnostico.length > 0) {
        rows.push('Diagnósticos');
        rows.push('Código,Severidade,Mensagem');
        auditoria.diagnostico.forEach((d) => {
          rows.push(`${escapeCsv(d.codigo)},${escapeCsv(d.severidade)},${escapeCsv(d.mensagem)}`);
        });
        rows.push('');
      }
    }

    const csvContent = '\uFEFF' + rows.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `relatorio-v2-${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success('Relatório V2 exportado com sucesso!');
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-[calc(100vh-200px)]">
        <div className="text-center space-y-4">
          <RefreshCw className="h-8 w-8 animate-spin mx-auto text-primary" />
          <p className="text-muted-foreground">Carregando relatórios...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Relatórios e Analytics V2</h1>
          <p className="text-muted-foreground">Análise detalhada de vendas recebidas, pedidos lançados e auditoria</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={isRefreshing}>
            <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportarCSV}>
            <Download className="h-4 w-4 mr-2" />
            Exportar CSV
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-lg flex items-center gap-2">
              <Filter className="h-5 w-5" />
              Filtros
            </CardTitle>
            <Button variant="ghost" size="sm" onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}>
              {showAdvancedFilters ? 'Ocultar Avançados' : 'Mostrar Avançados'}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-2">
              <Label>Período</Label>
              <Select value={periodo} onValueChange={(v) => setPeriodo(v as PeriodoRelatorio)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(PERIODO_OPTIONS).map(([key, label]) => (
                    <SelectItem key={key} value={key}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {periodo === 'personalizado' && (
              <>
                <div className="space-y-2">
                  <Label>Data Início</Label>
                  <Input type="date" value={dataInicioCustom} onChange={(e) => setDataInicioCustom(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Data Fim</Label>
                  <Input type="date" value={dataFimCustom} onChange={(e) => setDataFimCustom(e.target.value)} />
                </div>
              </>
            )}
            <div className="space-y-2">
              <Label>Agrupar Por</Label>
              <Select value={agruparPor} onValueChange={(v) => setAgruparPor(v as Agrupamento)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(AGRUPAMENTO_OPTIONS).map(([key, label]) => (
                    <SelectItem key={key} value={key}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {showAdvancedFilters && (
            <>
              <Separator />
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-2"><Label>Hora Início</Label><Input type="time" value={horaInicio} onChange={(e) => setHoraInicio(e.target.value)} /></div>
                <div className="space-y-2"><Label>Hora Fim</Label><Input type="time" value={horaFim} onChange={(e) => setHoraFim(e.target.value)} /></div>
                <div className="space-y-2"><Label>Forma de Pagamento</Label><Input value={formaPagamento} onChange={(e) => setFormaPagamento(e.target.value)} placeholder="Ex: DINHEIRO, CARTAO" /></div>
                <div className="space-y-2"><Label>Valor Mínimo (R$)</Label><Input type="number" value={valorMinimo} onChange={(e) => setValorMinimo(e.target.value)} placeholder="0,00" /></div>
                <div className="space-y-2"><Label>Valor Máximo (R$)</Label><Input type="number" value={valorMaximo} onChange={(e) => setValorMaximo(e.target.value)} placeholder="Ilimitado" /></div>
              </div>
            </>
          )}
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Calendar className="h-4 w-4" />
            <span>
              {(() => {
                const { dataInicio, dataFim } = getPeriodoDates(periodo);
                const inicio = periodo === 'personalizado' && dataInicioCustom ? dataInicioCustom : dataInicio;
                const fim = periodo === 'personalizado' && dataFimCustom ? dataFimCustom : dataFim;
                return `${new Date(inicio).toLocaleDateString('pt-BR')} até ${new Date(fim).toLocaleDateString('pt-BR')}`;
              })()}
            </span>
          </div>
        </CardContent>
      </Card>

      {(canUseCaixaAvancado && (erroFinanceiro || erroAuditoria) || erroOperacional) && (
        <div className="space-y-2">
          {canUseCaixaAvancado && erroFinanceiro && <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-sm">{erroFinanceiro}</div>}
          {erroOperacional && <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-sm">{erroOperacional}</div>}
          {canUseCaixaAvancado && erroAuditoria && <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-sm">{erroAuditoria}</div>}
        </div>
      )}

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as TabAtiva)}>
        <TabsList className={`grid w-full ${canUseCaixaAvancado ? 'grid-cols-4' : 'grid-cols-1'} lg:w-auto`}>
          {canUseCaixaAvancado && (
            <TabsTrigger value="financeiro" className="flex items-center gap-2">
              <DollarSign className="h-4 w-4" />
              <span className="hidden sm:inline">Financeiro</span>
            </TabsTrigger>
          )}
          <TabsTrigger value="operacional" className="flex items-center gap-2">
            <Package className="h-4 w-4" />
            <span className="hidden sm:inline">Operacional</span>
          </TabsTrigger>
          {canUseCaixaAvancado && (
            <>
              <TabsTrigger value="produtos" className="flex items-center gap-2">
                <BarChart2 className="h-4 w-4" />
                <span className="hidden sm:inline">Produtos</span>
              </TabsTrigger>
              <TabsTrigger value="auditoria" className="flex items-center gap-2">
                <Search className="h-4 w-4" />
                <span className="hidden sm:inline">Auditoria</span>
              </TabsTrigger>
            </>
          )}
        </TabsList>

        {/* Financeiro Tab */}
        <TabsContent value="financeiro" className="space-y-4">
          {!relatorioFinanceiro ? (
            <div className="p-8 text-center text-muted-foreground">
              Nenhum dado financeiro disponível para o período selecionado.
            </div>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Vendas Recebidas</CardTitle>
                    <CreditCard className="h-4 w-4 text-emerald-500" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{formatCurrency(relatorioFinanceiro.financeiro.totalVendas)}</div>
                    <p className="text-xs text-muted-foreground">{relatorioFinanceiro.financeiro.quantidadeVendas} vendas no caixa</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Ticket Médio</CardTitle>
                    <Receipt className="h-4 w-4 text-blue-500" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{formatCurrency(relatorioFinanceiro.financeiro.ticketMedio)}</div>
                    <p className="text-xs text-muted-foreground">Média por venda recebida</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Maior Venda</CardTitle>
                    <TrendingUp className="h-4 w-4 text-green-500" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{formatCurrency(relatorioFinanceiro.financeiro.maiorVenda)}</div>
                    <p className="text-xs text-muted-foreground">Maior valor no período</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Última Venda</CardTitle>
                    <Clock className="h-4 w-4 text-purple-500" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-lg font-bold">
                      {relatorioFinanceiro.financeiro.ultimaVendaEm 
                        ? new Date(relatorioFinanceiro.financeiro.ultimaVendaEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
                        : 'N/A'}
                    </div>
                    <p className="text-xs text-muted-foreground">Horário da última movimentação</p>
                  </CardContent>
                </Card>
              </div>

              {relatorioFinanceiro.comparativo && (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Comparativo com Período Anterior</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="flex items-center gap-4">
                      <div className="flex-1">
                        <p className="text-sm text-muted-foreground">Período Anterior</p>
                        <p className="text-xl font-semibold">{formatCurrency(relatorioFinanceiro.comparativo.periodoAnteriorTotal)}</p>
                      </div>
                      <div className="text-2xl">{relatorioFinanceiro.comparativo.variacaoPercentual >= 0 ? '↑' : '↓'}</div>
                      <div className="flex-1 text-right">
                        <p className="text-sm text-muted-foreground">Variação</p>
                        <p className={`text-xl font-semibold ${relatorioFinanceiro.comparativo.variacaoPercentual >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                          {relatorioFinanceiro.comparativo.variacaoPercentual.toFixed(1)}%
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}

              <div className="grid gap-4 md:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Vendas por Forma de Pagamento</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {relatorioFinanceiro.porFormaPagamento.length === 0 ? (
                      <p className="text-muted-foreground text-center py-4">Nenhuma venda por forma de pagamento.</p>
                    ) : (
                      <div className="space-y-2">
                        {relatorioFinanceiro.porFormaPagamento.map((fp) => (
                          <div key={fp.formaPagamento} className="flex justify-between items-center p-2 bg-muted rounded-md">
                            <span className="font-medium">{fp.formaPagamento}</span>
                            <div className="text-right">
                              <div className="font-semibold">{formatCurrency(fp.total)}</div>
                              <div className="text-xs text-muted-foreground">{fp.quantidade} vendas</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Vendas por Dia</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {relatorioFinanceiro.porDia.length === 0 ? (
                      <p className="text-muted-foreground text-center py-4">Nenhuma venda no período.</p>
                    ) : (
                      <div className="space-y-2 max-h-64 overflow-y-auto">
                        {relatorioFinanceiro.porDia.map((p) => (
                          <div key={p.data} className="flex justify-between items-center p-2 bg-muted rounded-md">
                            <span className="font-medium">{new Date(p.data).toLocaleDateString('pt-BR')}</span>
                            <div className="text-right">
                              <div className="font-semibold">{formatCurrency(p.total)}</div>
                              <div className="text-xs text-muted-foreground">{p.quantidade} vendas</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            </>
          )}
        </TabsContent>

        {/* Operacional Tab */}
        <TabsContent value="operacional" className="space-y-4">
          {!relatorioOperacional ? (
            <div className="p-8 text-center text-muted-foreground">
              Nenhum dado operacional disponível para o período selecionado.
            </div>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Pedidos Lançados</CardTitle>
                    <Package className="h-4 w-4 text-blue-500" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{relatorioOperacional.resumo.totalPedidos}</div>
                    <p className="text-xs text-muted-foreground">{relatorioOperacional.resumo.totalItens} itens</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Valor Pedidos</CardTitle>
                    <DollarSign className="h-4 w-4 text-green-500" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{formatCurrency(relatorioOperacional.resumo.valorTotal)}</div>
                    <p className="text-xs text-muted-foreground">Valor de pedidos lançados</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Tempo Médio Preparo</CardTitle>
                    <Clock className="h-4 w-4 text-orange-500" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{relatorioOperacional.resumo.tempoMedioPreparo} min</div>
                    <p className="text-xs text-muted-foreground">Tempo médio de preparo</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Tempo Médio Entrega</CardTitle>
                    <Users className="h-4 w-4 text-purple-500" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{relatorioOperacional.resumo.tempoMedioEntrega} min</div>
                    <p className="text-xs text-muted-foreground">Do pedido à entrega</p>
                  </CardContent>
                </Card>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Produtos Lançados</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {relatorioOperacional.produtosMaisVendidos.length === 0 ? (
                      <p className="text-muted-foreground text-center py-4">Nenhum produto lançado.</p>
                    ) : (
                      <div className="space-y-2 max-h-64 overflow-y-auto">
                        {relatorioOperacional.produtosMaisVendidos.map((p, i) => (
                          <div key={i} className="flex justify-between items-center p-2 bg-muted rounded-md">
                            <span className="font-medium">{p.produtoNome}</span>
                            <div className="text-right">
                              <div className="font-semibold">{p.quantidadeVendida} un</div>
                              <div className="text-xs text-muted-foreground">{formatCurrency(p.valorTotal)}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <div className="flex items-center justify-between gap-3">
                      <CardTitle className="text-lg">Performance de Garçons</CardTitle>
                      {canSeeRankingCta && (
                        <Button asChild variant="outline" size="sm">
                          <Link href="/garcom/ranking">Ver ranking completo</Link>
                        </Button>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent>
                    {relatorioOperacional.garcons.length === 0 ? (
                      <p className="text-muted-foreground text-center py-4">Nenhum dado de garçons.</p>
                    ) : (
                      <div className="space-y-2 max-h-64 overflow-y-auto">
                        {relatorioOperacional.garcons.map((g, i) => (
                          <div key={i} className="flex justify-between items-center p-2 bg-muted rounded-md">
                            <span className="font-medium">{g.funcionarioNome}</span>
                            <div className="text-right">
                              <div className="font-semibold">{g.totalPedidosEntregues} entregas</div>
                              <div className="text-xs text-muted-foreground">{g.tempoMedioEntregaMinutos} min média</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            </>
          )}
        </TabsContent>

        {/* Produtos Tab */}
        <TabsContent value="produtos" className="space-y-4">
          {!relatorioFinanceiro || relatorioFinanceiro.produtosMaisVendidos.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground">
              Nenhum dado de produtos vendidos disponível para o período selecionado.
            </div>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-3">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Total Produtos Vendidos</CardTitle>
                    <BarChart2 className="h-4 w-4 text-blue-500" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">
                      {relatorioFinanceiro.produtosMaisVendidos.reduce((acc, p) => acc + p.quantidadeVendida, 0)}
                    </div>
                    <p className="text-xs text-muted-foreground">Unidades vendidas</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Valor Total</CardTitle>
                    <DollarSign className="h-4 w-4 text-green-500" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">
                      {formatCurrency(relatorioFinanceiro.produtosMaisVendidos.reduce((acc, p) => acc + p.totalVendido, 0))}
                    </div>
                    <p className="text-xs text-muted-foreground">Receita de produtos vendidos</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Produtos Diferentes</CardTitle>
                    <Package className="h-4 w-4 text-purple-500" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{relatorioFinanceiro.produtosMaisVendidos.length}</div>
                    <p className="text-xs text-muted-foreground">Variedades vendidas</p>
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Produtos Vendidos (Financeiro)</CardTitle>
                  <CardDescription>Baseado em vendas recebidas no caixa</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b">
                          <th className="text-left p-2">Produto</th>
                          <th className="text-left p-2">Categoria</th>
                          <th className="text-right p-2">Qtd</th>
                          <th className="text-right p-2">Total</th>
                          <th className="text-right p-2">Preço Médio</th>
                          <th className="text-right p-2">Participação</th>
                        </tr>
                      </thead>
                      <tbody>
                        {relatorioFinanceiro.produtosMaisVendidos.map((p, i) => (
                          <tr key={i} className="border-b hover:bg-muted/50">
                            <td className="p-2 font-medium">{p.nome}</td>
                            <td className="p-2 text-muted-foreground">{p.categoriaNome}</td>
                            <td className="p-2 text-right">{p.quantidadeVendida}</td>
                            <td className="p-2 text-right">{formatCurrency(p.totalVendido)}</td>
                            <td className="p-2 text-right">{formatCurrency(p.precoMedio)}</td>
                            <td className="p-2 text-right">{formatPercent(p.participacaoPercentual)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            </>
          )}
        </TabsContent>

        {/* Auditoria Tab */}
        <TabsContent value="auditoria" className="space-y-4">
          {!auditoria ? (
            <div className="p-8 text-center text-muted-foreground">
              Nenhum dado de auditoria disponível para o período selecionado.
            </div>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-3">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Total Caixa</CardTitle>
                    <CreditCard className="h-4 w-4 text-blue-500" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{formatCurrency(auditoria.caixa.totalVendas)}</div>
                    <p className="text-xs text-muted-foreground">Vendas recebidas</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Total Pedidos Criados</CardTitle>
                    <Package className="h-4 w-4 text-green-500" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">{formatCurrency(auditoria.operacional.totalPedidosCriados)}</div>
                    <p className="text-xs text-muted-foreground">{auditoria.operacional.quantidadePedidosCriados} pedidos</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">Diferença</CardTitle>
                    <ArrowUpDown className="h-4 w-4 text-orange-500" />
                  </CardHeader>
                  <CardContent>
                    <div className={`text-2xl font-bold ${auditoria.divergencias.temDivergencia ? 'text-red-600' : 'text-green-600'}`}>
                      {formatCurrency(Math.abs(auditoria.divergencias.valorDiferencaCaixaVsPedidosCriados))}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {auditoria.divergencias.temDivergencia ? 'Divergência encontrada' : 'Sem divergências'}
                    </p>
                  </CardContent>
                </Card>
              </div>

              {auditoria.diagnostico.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Diagnósticos</CardTitle>
                    <CardDescription>Problemas identificados na auditoria</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2">
                      {auditoria.diagnostico.map((d, i) => (
                        <div key={i} className={`p-3 rounded-md border ${d.severidade === 'error' ? 'bg-red-50 border-red-200 text-red-700' : d.severidade === 'warning' ? 'bg-yellow-50 border-yellow-200 text-yellow-700' : 'bg-blue-50 border-blue-200 text-blue-700'}`}>
                          <div className="flex items-center gap-2">
                            {d.severidade === 'error' ? <AlertTriangle className="h-4 w-4" /> : d.severidade === 'warning' ? <AlertTriangle className="h-4 w-4" /> : <Info className="h-4 w-4" />}
                            <span className="font-semibold">{d.codigo}</span>
                          </div>
                          <p className="text-sm mt-1">{d.mensagem}</p>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {auditoria.divergencias.vendasNoCaixaSemComanda.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">Vendas no Caixa sem Comanda</CardTitle>
                    <Badge variant="destructive">{auditoria.divergencias.vendasNoCaixaSemComanda.length} registros</Badge>
                  </CardHeader>
                  <CardContent>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b">
                            <th className="text-left p-2">Data</th>
                            <th className="text-left p-2">Hora</th>
                            <th className="text-right p-2">Valor</th>
                            <th className="text-left p-2">Forma Pagamento</th>
                          </tr>
                        </thead>
                        <tbody>
                          {auditoria.divergencias.vendasNoCaixaSemComanda.map((v, i) => (
                            <tr key={i} className="border-b hover:bg-muted/50">
                              <td className="p-2">{v.data}</td>
                              <td className="p-2">{v.hora}</td>
                              <td className="p-2 text-right">{formatCurrency(v.valor)}</td>
                              <td className="p-2">{v.formaPagamento}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function RelatoriosPage() {
  return (
    <RoleGuard allowedRoles={['ADMIN']}>
      <FeatureGate feature={Feature.ANALYTICS}>
        <RelatoriosPageContent />
      </FeatureGate>
    </RoleGuard>
  );
}
