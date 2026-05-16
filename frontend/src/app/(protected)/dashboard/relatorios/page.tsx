'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { MetricCard } from '@/components/analytics/MetricCard';
import { Button } from '@/components/ui/button';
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
} from 'lucide-react';
import { getRelatorioGeral } from '@/services/analyticsService';
import { RelatorioGeral } from '@/types/analytics';
import { toast } from 'sonner';
import { logger } from '@/lib/logger';
import { FeatureGate, Feature } from '@/hooks/usePlanFeatures';

type PeriodoSelecionado = 'hoje' | '7d' | '30d' | 'mesAtual';

const PERIODO_LABELS: Record<PeriodoSelecionado, string> = {
  hoje: 'Hoje',
  '7d': 'Últimos 7 dias',
  '30d': 'Últimos 30 dias',
  mesAtual: 'Mês atual',
};

function getPeriodoRange(periodo: PeriodoSelecionado): { dataInicio: Date; dataFim: Date } {
  const fim = new Date();
  const inicio = new Date();

  switch (periodo) {
    case 'hoje':
      inicio.setHours(0, 0, 0, 0);
      break;
    case '7d':
      inicio.setDate(inicio.getDate() - 7);
      break;
    case '30d':
      inicio.setDate(inicio.getDate() - 30);
      break;
    case 'mesAtual':
      inicio.setDate(1);
      inicio.setHours(0, 0, 0, 0);
      break;
  }

  return { dataInicio: inicio, dataFim: fim };
}

function RelatoriosPageContent() {
  const [relatorio, setRelatorio] = useState<RelatorioGeral | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [periodoSelecionado, setPeriodoSelecionado] = useState<PeriodoSelecionado>('30d');

  useEffect(() => {
    loadRelatorio(periodoSelecionado);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodoSelecionado]);

  const loadRelatorio = async (periodo: PeriodoSelecionado) => {
    try {
      setIsLoading(true);
      
      const { dataInicio, dataFim } = getPeriodoRange(periodo);
      
      const data = await getRelatorioGeral({
        dataInicio,
        dataFim,
        limite: 10,
      });
      
      setRelatorio(data);
      logger.log('✅ Relatório carregado', { module: 'RelatoriosPage' });
    } catch (error) {
      logger.error('❌ Erro ao carregar relatório', {
        module: 'RelatoriosPage',
        error: error as Error,
      });
      toast.error('Erro ao carregar relatório');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadRelatorio(periodoSelecionado);
    setIsRefreshing(false);
    toast.success('Relatório atualizado!');
  };

  const handleExportar = () => {
    if (!relatorio) {
      toast.warning('Nenhum relatório carregado para exportar.');
      return;
    }

    const escapeCsv = (value: string | number | undefined | null): string => {
      const str = String(value ?? '');
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const rows: string[] = [];

    rows.push('Seção,Campo,Valor');
    rows.push(`Resumo,Período início,${escapeCsv(new Date(relatorio.periodo.inicio).toLocaleDateString('pt-BR'))}`);
    rows.push(`Resumo,Período fim,${escapeCsv(new Date(relatorio.periodo.fim).toLocaleDateString('pt-BR'))}`);
    rows.push(`Resumo,Total de Pedidos,${relatorio.resumo.totalPedidos}`);
    rows.push(`Resumo,Total de Itens,${relatorio.resumo.totalItens}`);
    rows.push(`Resumo,Vendas do Período,${relatorio.resumo.valorTotal.toFixed(2)}`);
    rows.push(`Resumo,Tempo Médio de Preparo (min),${relatorio.resumo.tempoMedioPreparo}`);
    rows.push(`Resumo,Tempo Médio de Entrega (min),${relatorio.resumo.tempoMedioEntrega}`);

    rows.push('');
    rows.push('Produtos Mais Vendidos,Produto,Quantidade,Valor Total (R$)');
    relatorio.produtosMaisVendidos.forEach((p) => {
      rows.push(`Produtos Mais Vendidos,${escapeCsv(p.produtoNome)},${p.quantidadeVendida},${p.valorTotal.toFixed(2)}`);
    });

    rows.push('');
    rows.push('Produtos Menos Vendidos,Produto,Quantidade,Valor Total (R$)');
    relatorio.produtosMenosVendidos.forEach((p) => {
      rows.push(`Produtos Menos Vendidos,${escapeCsv(p.produtoNome)},${p.quantidadeVendida},${p.valorTotal.toFixed(2)}`);
    });

    rows.push('');
    rows.push('Performance de Garçons,Nome,Total Entregas,Tempo Médio (min)');
    if (relatorio.garcons.length === 0) {
      rows.push('Performance de Garçons,Sem dados no período,,');
    } else {
      relatorio.garcons.forEach((g) => {
        rows.push(`Performance de Garçons,${escapeCsv(g.funcionarioNome)},${g.totalPedidosEntregues},${g.tempoMedioEntregaMinutos}`);
      });
    }

    rows.push('');
    rows.push('Performance de Ambientes,Ambiente,Total Preparados,Tempo Médio (min),Em Preparo');
    relatorio.ambientes.forEach((a) => {
      rows.push(`Performance de Ambientes,${escapeCsv(a.ambienteNome)},${a.totalPedidosPreparados},${a.tempoMedioPreparoMinutos},${a.pedidosEmPreparo}`);
    });

    rows.push('');
    rows.push('Pedidos por Hora,Hora,Quantidade');
    relatorio.pedidosPorHora.forEach((h) => {
      rows.push(`Pedidos por Hora,${String(h.hora).padStart(2, '0')}h,${h.quantidade}`);
    });

    rows.push('');
    rows.push('Pedidos por Dia da Semana,Dia,Quantidade');
    relatorio.pedidosPorDiaSemana.forEach((d) => {
      rows.push(`Pedidos por Dia da Semana,${escapeCsv(d.dia)},${d.quantidade}`);
    });

    const csvContent = '\uFEFF' + rows.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dataStr = new Date().toISOString().split('T')[0];
    link.href = url;
    link.setAttribute('download', `relatorio-admin-${dataStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast.success('Relatório exportado com sucesso!');
  };

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    }).format(value);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-[calc(100vh-200px)]">
        <div className="text-center space-y-4">
          <RefreshCw className="h-8 w-8 animate-spin mx-auto text-primary" />
          <p className="text-muted-foreground">Carregando relatório...</p>
        </div>
      </div>
    );
  }

  if (!relatorio) {
    return (
      <div className="flex items-center justify-center h-[calc(100vh-200px)]">
        <div className="text-center space-y-4">
          <p className="text-destructive font-medium">Erro ao carregar relatório</p>
          <Button onClick={() => loadRelatorio(periodoSelecionado)}>Tentar Novamente</Button>
        </div>
      </div>
    );
  }

  const maxPedidosPorHora = Math.max(...relatorio.pedidosPorHora.map((h) => h.quantidade), 1);
  const maxPedidosPorDia = Math.max(...relatorio.pedidosPorDiaSemana.map((d) => d.quantidade), 1);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Relatórios e Analytics</h1>
          <p className="text-muted-foreground">
            Análise detalhada de pedidos, vendas e performance
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isRefreshing}
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportar}>
            <Download className="h-4 w-4 mr-2" />
            Exportar
          </Button>
        </div>
      </div>

      {/* Filtro de período */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Calendar className="h-4 w-4 flex-shrink-0" />
              <span>
                {new Date(relatorio.periodo.inicio).toLocaleDateString('pt-BR')} até{' '}
                {new Date(relatorio.periodo.fim).toLocaleDateString('pt-BR')}
              </span>
            </div>
            <div className="flex gap-1 flex-wrap ml-auto">
              {(Object.keys(PERIODO_LABELS) as PeriodoSelecionado[]).map((p) => (
                <Button
                  key={p}
                  variant={periodoSelecionado === p ? 'default' : 'outline'}
                  size="sm"
                  className="text-xs h-7 px-2"
                  onClick={() => setPeriodoSelecionado(p)}
                >
                  {PERIODO_LABELS[p]}
                </Button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Cards de Métricas Principais */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          title="Vendas do Período"
          value={formatCurrency(relatorio.resumo.valorTotal)}
          subtitle="Total em vendas"
          icon={DollarSign}
          iconColor="text-green-600"
          iconBgColor="bg-green-100"
        />
        
        <MetricCard
          title="Total de Pedidos"
          value={relatorio.resumo.totalPedidos}
          subtitle={`${relatorio.resumo.totalItens} itens`}
          icon={Package}
          iconColor="text-blue-600"
          iconBgColor="bg-blue-100"
        />
        
        <MetricCard
          title="Tempo Médio de Preparo"
          value={`${relatorio.resumo.tempoMedioPreparo} min`}
          subtitle="Baseado em itens com registro"
          icon={Clock}
          iconColor="text-orange-600"
          iconBgColor="bg-orange-100"
        />
        
        <MetricCard
          title="Tempo Médio de Entrega"
          value={`${relatorio.resumo.tempoMedioEntrega} min`}
          subtitle="Do pedido à entrega"
          icon={TrendingUp}
          iconColor="text-purple-600"
          iconBgColor="bg-purple-100"
        />
      </div>

      {/* Movimento por Hora e por Dia da Semana */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Pedidos por Hora */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BarChart2 className="h-5 w-5" />
              Pedidos por Hora
            </CardTitle>
            <CardDescription>Distribuição dos pedidos no período</CardDescription>
          </CardHeader>
          <CardContent>
            {relatorio.pedidosPorHora.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4 text-center">
                Nenhum pedido registrado por hora neste período.
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {relatorio.pedidosPorHora.map((item) => (
                  <div key={item.hora} className="space-y-1">
                    <div className="flex justify-between text-sm">
                      <span className="font-mono text-muted-foreground">
                        {String(item.hora).padStart(2, '0')}h
                      </span>
                      <span className="font-medium">{item.quantidade} pedido{item.quantidade !== 1 ? 's' : ''}</span>
                    </div>
                    <div className="h-2 rounded-full bg-secondary">
                      <div
                        className="h-2 rounded-full bg-primary transition-all"
                        style={{ width: `${(item.quantidade / maxPedidosPorHora) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Pedidos por Dia da Semana */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BarChart2 className="h-5 w-5" />
              Pedidos por Dia da Semana
            </CardTitle>
            <CardDescription>Distribuição dos pedidos no período</CardDescription>
          </CardHeader>
          <CardContent>
            {relatorio.pedidosPorDiaSemana.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4 text-center">
                Nenhum pedido registrado por dia da semana neste período.
              </p>
            ) : (
              <div className="space-y-3">
                {relatorio.pedidosPorDiaSemana.map((item) => (
                  <div key={item.dia} className="space-y-1">
                    <div className="flex justify-between text-sm">
                      <span className="font-medium">{item.dia}</span>
                      <span className="text-muted-foreground">{item.quantidade} pedido{item.quantidade !== 1 ? 's' : ''}</span>
                    </div>
                    <div className="h-2 rounded-full bg-secondary">
                      <div
                        className="h-2 rounded-full bg-blue-500 transition-all"
                        style={{ width: `${(item.quantidade / maxPedidosPorDia) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Produtos Mais Vendidos */}
      <Card>
        <CardHeader>
          <CardTitle>Produtos Mais Vendidos</CardTitle>
          <CardDescription>Top {relatorio.produtosMaisVendidos.length} do período</CardDescription>
        </CardHeader>
        <CardContent>
          {relatorio.produtosMaisVendidos.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">
              Nenhum produto vendido neste período.
            </p>
          ) : (
            <div className="space-y-4">
              {relatorio.produtosMaisVendidos.map((produto, index) => (
                <div key={produto.produtoId} className="flex items-center gap-4">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center font-bold text-primary">
                    {index + 1}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <p className="font-medium truncate">{produto.produtoNome}</p>
                      <p className="text-sm font-medium ml-2 flex-shrink-0">{produto.quantidadeVendida} un</p>
                    </div>
                    <div className="w-full bg-secondary rounded-full h-2">
                      <div
                        className="bg-primary h-2 rounded-full transition-all"
                        style={{
                          width: `${(produto.quantidadeVendida / relatorio.produtosMaisVendidos[0].quantidadeVendida) * 100}%`,
                        }}
                      />
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="text-sm font-medium text-muted-foreground">
                      {formatCurrency(produto.valorTotal)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Performance de Garçons e Ambientes */}
      <div className="grid gap-4 md:grid-cols-2">
        {/* Garçons */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5" />
              Performance de Garçons
            </CardTitle>
            <CardDescription>Entregas realizadas no período</CardDescription>
          </CardHeader>
          <CardContent>
            {relatorio.garcons.length === 0 ? (
              <div className="py-6 text-center space-y-2">
                <Users className="h-8 w-8 mx-auto text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">
                  Nenhuma entrega de garçom encontrada no período.
                </p>
                <p className="text-xs text-muted-foreground/70">
                  Os dados de performance dependem de pedidos entregues com garçom responsável registrado.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {relatorio.garcons.slice(0, 5).map((garcom, index) => (
                  <div key={garcom.funcionarioId} className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0 ${
                        index === 0 ? 'bg-yellow-100 text-yellow-700' :
                        index === 1 ? 'bg-gray-100 text-gray-700' :
                        index === 2 ? 'bg-orange-100 text-orange-700' :
                        'bg-secondary text-secondary-foreground'
                      }`}>
                        {index + 1}
                      </div>
                      <div>
                        <p className="font-medium">{garcom.funcionarioNome}</p>
                        <p className="text-xs text-muted-foreground">
                          Tempo médio: {garcom.tempoMedioEntregaMinutos} min
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-primary">{garcom.totalPedidosEntregues}</p>
                      <p className="text-xs text-muted-foreground">entregas</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Ambientes */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ChefHat className="h-5 w-5" />
              Performance de Ambientes
            </CardTitle>
            <CardDescription>Pedidos preparados no período</CardDescription>
          </CardHeader>
          <CardContent>
            {relatorio.ambientes.length === 0 ? (
              <div className="py-6 text-center">
                <p className="text-sm text-muted-foreground">
                  Nenhum ambiente com pedidos preparados no período.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {relatorio.ambientes.map((ambiente, index) => (
                  <div key={ambiente.ambienteId} className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0 ${
                        index === 0 ? 'bg-green-100 text-green-700' :
                        'bg-secondary text-secondary-foreground'
                      }`}>
                        {index + 1}
                      </div>
                      <div>
                        <p className="font-medium">{ambiente.ambienteNome}</p>
                        <p className="text-xs text-muted-foreground">
                          Tempo médio: {ambiente.tempoMedioPreparoMinutos} min
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-primary">{ambiente.totalPedidosPreparados}</p>
                      <p className="text-xs text-muted-foreground">preparados</p>
                      {ambiente.pedidosEmPreparo > 0 && (
                        <p className="text-xs text-orange-600 font-medium">
                          {ambiente.pedidosEmPreparo} em preparo
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Produtos Menos Vendidos */}
      {relatorio.produtosMenosVendidos.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Produtos Menos Vendidos</CardTitle>
            <CardDescription>Produtos com menor saída no período</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {relatorio.produtosMenosVendidos.map((produto) => (
                <div
                  key={produto.produtoId}
                  className="flex items-center justify-between p-3 rounded-lg border"
                >
                  <div className="min-w-0 flex-1 mr-2">
                    <p className="font-medium text-sm truncate">{produto.produtoNome}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatCurrency(produto.valorTotal)}
                    </p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="text-lg font-bold text-muted-foreground">
                      {produto.quantidadeVendida}
                    </p>
                    <p className="text-xs text-muted-foreground">vendidos</p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function RelatoriosPage() {
  return (
    <FeatureGate feature={Feature.ANALYTICS}>
      <RelatoriosPageContent />
    </FeatureGate>
  );
}
