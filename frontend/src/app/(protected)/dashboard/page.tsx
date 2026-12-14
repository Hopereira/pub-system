"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BentoGrid, BentoGridItem } from "@/components/dashboard/BentoGrid";
import { MetricCard, LockedCard } from "@/components/dashboard/MetricCard";
import { ChartCard, LockedChartCard, MiniBarChart } from "@/components/dashboard/ChartCard";
import { RoleGuard } from "@/components/guards/RoleGuard";
import { useAuth } from "@/context/AuthContext";
import { 
  Users, 
  UtensilsCrossed, 
  Clock, 
  DollarSign,
  ShoppingBag,
  AlertCircle,
  CheckCircle2,
  TrendingUp,
  CreditCard,
  Receipt,
  Trophy,
} from "lucide-react";
import { getRelatorioGeral } from "@/services/analyticsService";
import { caixaService } from "@/services/caixaService";
import { getComandasAbertas } from "@/services/comandaService";
import { getMesas } from "@/services/mesaService";
import { getPedidos } from "@/services/pedidoService";
import { getEstatisticasDoDia } from "@/services/avaliacaoService";
import { RelatorioFinanceiroCompleto } from "@/types/analytics-financeiro";
import { Comanda, ComandaStatus } from "@/types/comanda";
import { Mesa } from "@/types/mesa";
import { Pedido } from "@/types/pedido";
import { logger } from "@/lib/logger";
import { useSocket } from "@/context/SocketContext";
import { PedidoItemStatusAtualizado } from "@/types/pedido-realtime";
import { toast } from "sonner";
import usePlanFeatures, { Feature } from "@/hooks/usePlanFeatures";
import { HowToUseButton } from "@/components/help/HowToUseButton";
import { TenantSetupChecklist } from "@/components/help/TenantSetupChecklist";

export default function DashboardPage() {
  const { user } = useAuth();
  const router = useRouter();
  const { hasFeature, loading: planLoading } = usePlanFeatures();
  const { subscribe, unsubscribe } = useSocket();
  const normalizedRole = String(user?.cargo || user?.role || '').toUpperCase();
  // Redirecionar SUPER_ADMIN para /super-admin
  useEffect(() => {
    if (user?.cargo === 'SUPER_ADMIN') {
      router.replace('/super-admin');
    }
  }, [user, router]);

  // Redirecionar COZINHEIRO/BARTENDER para painel operacional
  useEffect(() => {
    if (!user) return;
    const cargoOperacional = ['COZINHEIRO', 'COZINHA', 'BARTENDER'];
    if (cargoOperacional.includes(user.cargo)) {
      const ambienteId = (user as any).ambienteId;
      if (ambienteId) {
        router.replace(`/dashboard/operacional/${ambienteId}`);
      } else {
        router.replace('/cozinha');
      }
    }
    // Redirecionar GARCOM para /garcom
    if (user.cargo === 'GARCOM') {
      router.replace('/garcom');
    }
    // Redirecionar CAIXA para /caixa
    if (user.cargo === 'CAIXA') {
      router.replace('/caixa');
    }
  }, [user, router]);

  const [metricas, setMetricas] = useState({
    vendasDia: 0,
    vendasTrend: 0,
    mesasOcupadas: 0,
    totalMesas: 0,
    tempoMedioPreparo: 0,
    tempoPreparoStatus: 'neutral' as const,
    pedidosPendentes: 0,
    comandasAbertas: 0,
    taxaSatisfacao: 0,
    mediaSatisfacao: 0,
    totalAvaliacoes: 0,
  });

  const [dadosFinanceiros, setDadosFinanceiros] = useState<RelatorioFinanceiroCompleto | null>(null);
  const [carregandoFinanceiro, setCarregandoFinanceiro] = useState(false);

  const [produtosMaisVendidos, setProdutosMaisVendidos] = useState<Array<{label: string, value: number, color: string}>>([]);
  const [produtosFinanceiros, setProdutosFinanceiros] = useState<Array<{label: string, value: number, color: string}>>([]);

  const loadDashboardData = useCallback(async () => {
    try {
      const hasAnalytics = hasFeature(Feature.ANALYTICS);
      const hasCaixaAvancado = hasFeature(Feature.CAIXA_AVANCADO);
      const canLoadFullAnalytics = ['ADMIN', 'GERENTE'].includes(normalizedRole) && hasAnalytics;
      // Busca dados do dia atual
      const hoje = new Date();
      hoje.setHours(0, 0, 0, 0);

      // Carrega dados financeiros (V2 - MovimentacaoCaixa)
      setCarregandoFinanceiro(true);

      const financeiroPromise = hasCaixaAvancado
        ? caixaService.getRelatorioFinanceiro({ periodo: 'hoje', limit: 5 }).catch((err) => {
            logger.warn('Erro ao carregar dados financeiros', { module: 'Dashboard', error: err });
            return null;
          })
        : Promise.resolve(null);

      const relatorioFallback = { resumo: { valorTotal: 0, tempoMedioPreparo: 0 }, produtosMaisVendidos: [] };

      const relatorioPromise = canLoadFullAnalytics
        ? getRelatorioGeral({ dataInicio: hoje, dataFim: new Date(), limite: 5 }).catch((err) => {
            logger.warn('Erro ao carregar relatório geral', { module: 'Dashboard', error: err });
            return relatorioFallback;
          })
        : Promise.resolve(relatorioFallback);

      const comandasPromise = getComandasAbertas().catch((err) => {
        logger.warn('Erro ao carregar comandas abertas', { module: 'Dashboard', error: err });
        return [] as Comanda[];
      });

      const mesasPromise = getMesas().catch((err) => {
        logger.warn('Erro ao carregar mesas', { module: 'Dashboard', error: err });
        return [] as Mesa[];
      });

      const pedidosPromise = getPedidos().catch((err) => {
        logger.warn('Erro ao carregar pedidos', { module: 'Dashboard', error: err });
        return [] as Pedido[];
      });

      const estatisticasFallback = {
        mediaSatisfacao: 0,
        totalAvaliacoes: 0,
        taxaSatisfacao: 0,
        distribuicao: { nota1: 0, nota2: 0, nota3: 0, nota4: 0, nota5: 0 },
        tempoMedioEstadia: 0,
        valorMedioGasto: 0,
      };

      const estatisticasPromise = hasFeature(Feature.AVALIACOES)
        ? getEstatisticasDoDia().catch((err) => {
            logger.warn('Erro ao carregar estatísticas de satisfação', { module: 'Dashboard', error: err });
            return estatisticasFallback;
          })
        : Promise.resolve(estatisticasFallback);

      const [relatorio, comandas, mesas, pedidos, estatisticasSatisfacao, financeiro] = await Promise.all([
        relatorioPromise,
        comandasPromise,
        mesasPromise,
        pedidosPromise,
        estatisticasPromise,
        financeiroPromise,
      ]);
      setCarregandoFinanceiro(false);

      // Conta mesas ocupadas (com comanda aberta)
      const mesasOcupadas = mesas.filter((m: Mesa) =>
        comandas.some((c: Comanda) => c.mesa?.id === m.id && c.status === ComandaStatus.ABERTA)
      ).length;

      // Conta pedidos pendentes (FEITO ou EM_PREPARO)
      const pedidosPendentes = pedidos.filter((p: Pedido) =>
        p.itens.some((i) => i.status === 'FEITO' || i.status === 'EM_PREPARO')
      ).length;

      // Atualiza métricas com dados reais
      // vendasDia: prefere fonte financeira (MovimentacaoCaixa) sobre operacional (Pedido)
      const vendasRecebidasHoje = hasCaixaAvancado && financeiro
        ? financeiro.financeiro.totalVendas
        : relatorio.resumo.valorTotal;
      setMetricas(prev => ({
        ...prev,
        vendasDia: canLoadFullAnalytics || hasCaixaAvancado ? vendasRecebidasHoje : relatorio.resumo.valorTotal,
        tempoMedioPreparo: relatorio.resumo.tempoMedioPreparo,
        mesasOcupadas,
        totalMesas: mesas.length,
        pedidosPendentes,
        comandasAbertas: comandas.length,
        taxaSatisfacao: estatisticasSatisfacao.taxaSatisfacao,
        mediaSatisfacao: estatisticasSatisfacao.mediaSatisfacao,
        totalAvaliacoes: estatisticasSatisfacao.totalAvaliacoes,
      }));

      // Atualiza produtos mais vendidos (operacional)
      if (relatorio.produtosMaisVendidos.length > 0) {
        const cores = ['bg-emerald-500', 'bg-blue-500', 'bg-amber-500', 'bg-orange-500', 'bg-purple-500'];
        setProdutosMaisVendidos(
          relatorio.produtosMaisVendidos.slice(0, 5).map((p: any, i: number) => ({
            label: p.produtoNome,
            value: p.quantidadeVendida,
            color: cores[i] || 'bg-gray-500',
          }))
        );
      }

      // Atualiza dados financeiros (V2)
      if (financeiro) {
        setDadosFinanceiros(financeiro);

        // Produtos mais vendidos financeiramente
        if (financeiro.produtosMaisVendidos?.length > 0) {
          const cores = ['bg-emerald-500', 'bg-blue-500', 'bg-amber-500', 'bg-orange-500', 'bg-purple-500'];
          setProdutosFinanceiros(
            financeiro.produtosMaisVendidos.slice(0, 5).map((p, i) => ({
              label: p.nome,
              value: p.quantidadeVendida,
              color: cores[i] || 'bg-gray-500',
            }))
          );
        }
      } else {
        setDadosFinanceiros(null);
        setProdutosFinanceiros([]);
      }

      logger.log('✅ Dados do dashboard carregados', { module: 'Dashboard' });
    } catch (error) {
      logger.error('❌ Erro inesperado ao carregar dados do dashboard', {
        module: 'Dashboard',
        error: error as Error,
      });
      toast.error('Erro ao carregar dados do dashboard');
      setCarregandoFinanceiro(false);
    }
  }, [hasFeature, normalizedRole]);

  useEffect(() => {
    // Não carregar dados se o usuário será redirecionado
    const cargosRedirecionados = ['COZINHEIRO', 'COZINHA', 'BARTENDER', 'GARCOM', 'CAIXA', 'SUPER_ADMIN'];
    if (!user || cargosRedirecionados.includes(user.cargo)) return;

    if (!planLoading) loadDashboardData();

    // Atualiza a cada 30 segundos
    const interval = setInterval(loadDashboardData, 30000);

    return () => clearInterval(interval);
  }, [planLoading, user, loadDashboardData]);

  useEffect(() => {
    const handleNovoPedido = () => {
      logger.debug('Novo pedido recebido, atualizando dashboard', { module: 'Dashboard' });
      loadDashboardData();
    };

    const handleStatusAtualizado = () => {
      logger.debug('Status atualizado, atualizando dashboard', { module: 'Dashboard' });
      loadDashboardData();
    };

    const handleComandaAberta = () => {
      logger.debug('Comanda aberta, atualizando dashboard', { module: 'Dashboard' });
      loadDashboardData();
    };

    const handleComandaFechada = () => {
      logger.debug('Comanda fechada, atualizando dashboard', { module: 'Dashboard' });
      loadDashboardData();
    };

    const handleItemStatusAtualizado = (evento: PedidoItemStatusAtualizado) => {
      logger.debug('Status de item atualizado, atualizando dashboard', {
        module: 'Dashboard',
        data: { pedidoId: evento.pedidoId, itemPedidoId: evento.itemPedidoId },
      });
      loadDashboardData();
    };

    subscribe('novo_pedido', handleNovoPedido);
    subscribe('status_atualizado', handleStatusAtualizado);
    subscribe('comanda_aberta', handleComandaAberta);
    subscribe('comanda_fechada', handleComandaFechada);
    subscribe('pedido_item_status_atualizado', handleItemStatusAtualizado);

    return () => {
      unsubscribe('novo_pedido', handleNovoPedido);
      unsubscribe('status_atualizado', handleStatusAtualizado);
      unsubscribe('comanda_aberta', handleComandaAberta);
      unsubscribe('comanda_fechada', handleComandaFechada);
      unsubscribe('pedido_item_status_atualizado', handleItemStatusAtualizado);
    };
  }, [subscribe, unsubscribe, loadDashboardData]);

  const mesasPercentual = ((metricas.mesasOcupadas / metricas.totalMesas) * 100).toFixed(0);
  const mesasStatus = 
    metricas.mesasOcupadas >= metricas.totalMesas * 0.9 ? 'danger' : 
    metricas.mesasOcupadas >= metricas.totalMesas * 0.7 ? 'warning' : 
    'success';

  const tempoStatus = 
    metricas.tempoMedioPreparo > 20 ? 'danger' : 
    metricas.tempoMedioPreparo > 15 ? 'warning' : 
    'success';

  const satisfacaoStatus =
    metricas.taxaSatisfacao >= 80 ? 'success' :
    metricas.taxaSatisfacao >= 60 ? 'warning' :
    metricas.taxaSatisfacao > 0 ? 'danger' :
    'neutral';
  const isManagerialUser = ['ADMIN', 'GERENTE'].includes(normalizedRole);
  const canSeeRankingCard = isManagerialUser && hasFeature(Feature.ANALYTICS);
  const canSeeFullReports = ['ADMIN', 'GERENTE'].includes(normalizedRole) && hasFeature(Feature.ANALYTICS);

  return (
    <RoleGuard allowedRoles={['ADMIN', 'GERENTE', 'CAIXA']}>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
            <p className="text-muted-foreground mt-1">
              Visão geral das operações do estabelecimento
            </p>
          </div>
          <HowToUseButton />
        </div>

      {/* Checklist de configuração inicial */}
      {user && ['ADMIN', 'GERENTE'].includes(user.cargo) && (
        <TenantSetupChecklist />
      )}

      {/* Métricas Principais - Bento Grid */}
      <div data-help-id="admin-dashboard-overview">
      <BentoGrid>
        <BentoGridItem>
          <MetricCard
            title="Vendas do Dia"
            value={`R$ ${metricas.vendasDia.toFixed(2)}`}
            subtitle={hasFeature(Feature.CAIXA_AVANCADO) ? "Receitas recebidas no caixa" : "Atualizado em tempo real"}
            icon={DollarSign}
            status="success"
            trend={{
              value: metricas.vendasTrend,
              label: 'vs. ontem',
            }}
          />
        </BentoGridItem>

        <BentoGridItem>
          <MetricCard
            title="Ocupação de Mesas"
            value={`${metricas.mesasOcupadas}/${metricas.totalMesas}`}
            subtitle={`${mesasPercentual}% ocupado`}
            icon={UtensilsCrossed}
            status={mesasStatus}
            href="/dashboard/operacional/mesas"
          />
        </BentoGridItem>

        <BentoGridItem>
          <MetricCard
            title="Tempo Médio de Preparo"
            value={`${metricas.tempoMedioPreparo} min`}
            subtitle="Últimos 10 pedidos"
            icon={Clock}
            status={tempoStatus}
          />
        </BentoGridItem>

        <BentoGridItem>
          <MetricCard
            title="Pedidos Pendentes"
            value={metricas.pedidosPendentes}
            subtitle="Aguardando preparo"
            icon={AlertCircle}
            status={metricas.pedidosPendentes > 10 ? 'warning' : 'neutral'}
            href="/dashboard/operacional/pedidos-pendentes"
          />
        </BentoGridItem>

        <BentoGridItem>
          <MetricCard
            title="Comandas Abertas"
            value={metricas.comandasAbertas}
            subtitle="Em atendimento"
            icon={ShoppingBag}
            status="neutral"
            href="/dashboard/operacional/caixa?tab=clientes"
          />
        </BentoGridItem>

        <BentoGridItem>
          {hasFeature(Feature.AVALIACOES) ? (
            <MetricCard
              title="Taxa de Satisfação"
              value={metricas.totalAvaliacoes > 0 ? `${metricas.taxaSatisfacao}%` : '-'}
              subtitle={metricas.totalAvaliacoes > 0 ? `${metricas.totalAvaliacoes} avaliações (⭐ ${metricas.mediaSatisfacao.toFixed(1)}/5)` : 'Nenhuma avaliação hoje'}
              icon={CheckCircle2}
              status={satisfacaoStatus}
            />
          ) : (
            <LockedCard
              title="Taxa de Satisfação"
              icon={CheckCircle2}
              requiredPlan="BASIC"
            />
          )}
        </BentoGridItem>

        {/* Gráfico de Produtos Mais Vendidos - 2 colunas */}
        <BentoGridItem span={{ tablet: 2, desktop: 2 }}>
          {hasFeature(Feature.ANALYTICS) ? (
            <ChartCard
              title="Produtos Mais Vendidos"
              description={hasFeature(Feature.CAIXA_AVANCADO) && produtosFinanceiros.length > 0 ? "Baseado em vendas recebidas no caixa" : "Top 5 do dia"}
            >
              <MiniBarChart data={hasFeature(Feature.CAIXA_AVANCADO) && produtosFinanceiros.length > 0 ? produtosFinanceiros : produtosMaisVendidos} />
            </ChartCard>
          ) : (
            <LockedChartCard
              title="Produtos Mais Vendidos"
              description="Top 5 do dia"
              requiredPlan="PRO"
            />
          )}
        </BentoGridItem>

        {canSeeRankingCard && (
          <BentoGridItem>
            <MetricCard
              title="Ranking de Garçons"
              value="Equipe"
              subtitle="Acompanhe desempenho, pontuação e medalhas da equipe."
              icon={Trophy}
              status="neutral"
              href="/garcom/ranking"
            />
          </BentoGridItem>
        )}
      </BentoGrid>
      </div>

      {/* Seção Financeira V2 - Vendas Recebidas vs Pedidos Lançados */}
      {hasFeature(Feature.CAIXA_AVANCADO) && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold flex items-center gap-2">
              <DollarSign className="h-5 w-5 text-emerald-500" />
              Vendas e Faturamento
            </h2>
            {canSeeFullReports && (
              <a
                href="/dashboard/relatorios"
                className="text-sm text-primary hover:underline"
              >
                Ver relatórios completos →
              </a>
            )}
          </div>
          
          <BentoGrid>
            {/* Vendas Recebidas (Financeiro) */}
            <BentoGridItem>
              <MetricCard
                title="Vendas Recebidas Hoje"
                value={carregandoFinanceiro 
                  ? "Carregando..." 
                  : `R$ ${dadosFinanceiros?.financeiro.totalVendas.toFixed(2) ?? '0.00'}`
                }
                subtitle={`${dadosFinanceiros?.financeiro.quantidadeVendas ?? 0} vendas no caixa`}
                icon={CreditCard}
                status="success"
              />
            </BentoGridItem>

            {/* Ticket Médio */}
            <BentoGridItem>
              <MetricCard
                title="Ticket Médio"
                value={carregandoFinanceiro
                  ? "Carregando..."
                  : `R$ ${dadosFinanceiros?.financeiro.ticketMedio.toFixed(2) ?? '0.00'}`
                }
                subtitle={dadosFinanceiros?.financeiro.ultimaVendaEm 
                  ? `Última: ${new Date(dadosFinanceiros.financeiro.ultimaVendaEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
                  : 'Nenhuma venda hoje'
                }
                icon={TrendingUp}
                status="neutral"
              />
            </BentoGridItem>

            {/* Forma de Pagamento Predominante */}
            <BentoGridItem>
              {dadosFinanceiros?.porFormaPagamento && dadosFinanceiros.porFormaPagamento.length > 0 ? (
                <MetricCard
                  title="Forma de Pagamento Top"
                  value={dadosFinanceiros.porFormaPagamento[0].formaPagamento}
                  subtitle={`R$ ${dadosFinanceiros.porFormaPagamento[0].total.toFixed(2)} (${dadosFinanceiros.porFormaPagamento[0].quantidade}x)`}
                  icon={Receipt}
                  status="neutral"
                />
              ) : (
                <MetricCard
                  title="Forma de Pagamento Top"
                  value="-"
                  subtitle="Nenhuma venda registrada"
                  icon={Receipt}
                  status="neutral"
                />
              )}
            </BentoGridItem>

            {/* Comparativo com período anterior */}
            {dadosFinanceiros?.comparativo && (
              <BentoGridItem>
                <MetricCard
                  title="Comparativo com Ontem"
                  value={`${dadosFinanceiros.comparativo.variacaoPercentual >= 0 ? '+' : ''}${dadosFinanceiros.comparativo.variacaoPercentual.toFixed(1)}%`}
                  subtitle={`Ontem: R$ ${dadosFinanceiros.comparativo.periodoAnteriorTotal.toFixed(2)}`}
                  icon={TrendingUp}
                  status={dadosFinanceiros.comparativo.variacaoPercentual >= 0 ? 'success' : 'warning'}
                  trend={{
                    value: dadosFinanceiros.comparativo.variacaoPercentual,
                    label: 'vs. ontem',
                  }}
                />
              </BentoGridItem>
            )}

            {/* Produtos Mais Vendidos Financeiramente - 2 colunas */}
            <BentoGridItem span={{ tablet: 2, desktop: 2 }}>
              {produtosFinanceiros.length > 0 ? (
                <ChartCard
                  title="Produtos Vendidos (Financeiro)"
                  description="Baseado em vendas recebidas no caixa"
                >
                  <MiniBarChart data={produtosFinanceiros} />
                </ChartCard>
              ) : (
                <ChartCard
                  title="Produtos Vendidos (Financeiro)"
                  description="Nenhuma venda registrada hoje"
                >
                  <div className="flex items-center justify-center h-32 text-muted-foreground">
                    Nenhum produto vendido ainda
                  </div>
                </ChartCard>
              )}
            </BentoGridItem>
          </BentoGrid>
        </div>
      )}

      {/* Ações Rápidas */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4">
        <a
          href="/dashboard/operacional/caixa"
          className="p-6 border-2 rounded-lg hover:border-primary hover:shadow-md transition-all text-center group"
        >
          <Users className="h-8 w-8 mx-auto mb-2 text-muted-foreground group-hover:text-primary" />
          <h3 className="font-semibold">Terminal de Caixa</h3>
          <p className="text-sm text-muted-foreground mt-1">
            Gerenciar comandas e pagamentos
          </p>
        </a>

        <a
          href="/dashboard/gestaopedidos"
          className="p-6 border-2 rounded-lg hover:border-primary hover:shadow-md transition-all text-center group"
        >
          <UtensilsCrossed className="h-8 w-8 mx-auto mb-2 text-muted-foreground group-hover:text-primary" />
          <h3 className="font-semibold">Gestão de Pedidos</h3>
          <p className="text-sm text-muted-foreground mt-1">
            Supervisão ou preparo baseado no seu perfil
          </p>
        </a>

        <a
          href="/dashboard/admin/cardapio"
          className="p-6 border-2 rounded-lg hover:border-primary hover:shadow-md transition-all text-center group"
        >
          <ShoppingBag className="h-8 w-8 mx-auto mb-2 text-muted-foreground group-hover:text-primary" />
          <h3 className="font-semibold">Cardápio</h3>
          <p className="text-sm text-muted-foreground mt-1">
            Gerenciar produtos e categorias
          </p>
        </a>
      </div>
      </div>
    </RoleGuard>
  );
}

