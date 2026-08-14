'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';
import { getRanking, getEstatisticas, getMedalhas, getProgressoMedalhas } from '@/services/rankingService';
import { Feature, usePlanFeatures } from '@/hooks/usePlanFeatures';
import { RankingGarcom, EstatisticasGarcom, Medalha } from '@/types/ranking';
import PodiumCard from '@/components/ranking/PodiumCard';
import RankingTable from '@/components/ranking/RankingTable';
import { MedalhasBadge } from '@/components/ranking/MedalhasBadge';
import { ProgressoMedalhaCard } from '@/components/ranking/ProgressoMedalha';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Trophy, TrendingUp, Clock, Zap, Target, RefreshCw, Award } from 'lucide-react';
import { toast } from 'sonner';
import { GarcomRouteGuard } from '../GarcomRouteGuard';

type Periodo = 'hoje' | 'semana' | 'mes';

interface ProgressoMedalhas {
  medalhasConquistadas: number;
  totalMedalhas: number;
  proximasConquistas: any[];
}

export default function RankingPage() {
  return (
    <GarcomRouteGuard>
      <RankingPageContent />
    </GarcomRouteGuard>
  );
}

function RankingPageContent() {
  const { user } = useAuth();
  const { hasFeature, loading: loadingFeatures } = usePlanFeatures();
  const hasAnalytics = hasFeature(Feature.ANALYTICS);
  const hasMedalhas = hasFeature(Feature.MEDALHAS);
  const normalizedRole = String(user?.cargo || user?.role || '').toUpperCase();
  const isGarcom = normalizedRole === 'GARCOM';
  const canViewRankingGeral = ['ADMIN', 'GERENTE'].includes(normalizedRole);
  const [periodo, setPeriodo] = useState<Periodo>('hoje');
  const [ranking, setRanking] = useState<RankingGarcom[]>([]);
  const [selectedGarcomId, setSelectedGarcomId] = useState<string | null>(null);
  const [estatisticas, setEstatisticas] = useState<EstatisticasGarcom | null>(null);
  const [medalhas, setMedalhas] = useState<Medalha[]>([]);
  const [progresso, setProgresso] = useState<ProgressoMedalhas | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const carregarDados = useCallback(async () => {
    if (loadingFeatures) return;

    if (!hasAnalytics) {
      setRanking([]);
      setEstatisticas(null);
      setMedalhas([]);
      setProgresso(null);
      setLoading(false);
      setRefreshing(false);
      return;
    }

    try {
      setRefreshing(true);

      if (canViewRankingGeral) {
        const rankingData = await getRanking(periodo);
        setRanking(rankingData.ranking);
      } else {
        setRanking([]);
      }

      const targetGarcomId = isGarcom ? user?.id : selectedGarcomId ?? user?.id;

      if (targetGarcomId) {
        const estatisticasData = await getEstatisticas(targetGarcomId, periodo);
        setEstatisticas(estatisticasData);

        if (hasMedalhas) {
          try {
            const [medalhasData, progressoData] = await Promise.all([
              getMedalhas(targetGarcomId),
              getProgressoMedalhas(targetGarcomId),
            ]);

            setMedalhas(medalhasData);
            setProgresso(progressoData);
          } catch (error) {
            console.error('Erro ao carregar medalhas:', error);
            setMedalhas([]);
            setProgresso(null);
          }
        } else {
          setMedalhas([]);
          setProgresso(null);
        }
      }
    } catch (error) {
      console.error('Erro ao carregar ranking:', error);
      toast.error('Erro ao carregar ranking', {
        description: 'Não foi possível carregar os dados do ranking.',
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [canViewRankingGeral, hasAnalytics, hasMedalhas, isGarcom, loadingFeatures, periodo, selectedGarcomId, user?.id]);

  useEffect(() => {
    carregarDados();
  }, [carregarDados]);

  useEffect(() => {
    if (!canViewRankingGeral || ranking.length === 0) {
      return;
    }

    const selectedIsValid = selectedGarcomId && ranking.some((r) => r.funcionarioId === selectedGarcomId);
    if (!selectedIsValid) {
      const fallbackId = ranking[0]?.funcionarioId ?? null;
      if (fallbackId !== selectedGarcomId) {
        setSelectedGarcomId(fallbackId);
      }
    }
  }, [canViewRankingGeral, ranking, selectedGarcomId]);

  const garcomReferenciaId = isGarcom ? user?.id : selectedGarcomId ?? user?.id;
  const minhasPosicao = ranking.find(r => r.funcionarioId === garcomReferenciaId);
  const breakdownPontuacao = estatisticas?.breakdownPontuacao ?? minhasPosicao?.breakdownPontuacao;
  const pontosBackend = estatisticas?.pontos ?? minhasPosicao?.pontos;
  const periodoLabel = periodo === 'hoje' ? 'Hoje' : periodo === 'semana' ? 'Semana' : 'Mês';

  if (loading || loadingFeatures) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <RefreshCw className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!hasAnalytics) {
    return (
      <div className="container mx-auto p-4 md:p-6 space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Trophy className="h-5 w-5 text-yellow-500" />
              Ranking indisponível no plano atual
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              O ranking de garçons depende do recurso de analytics. Verifique a configuração do plano para liberar esta funcionalidade.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-4 md:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-center gap-3">
          <Trophy className="h-8 w-8 text-yellow-500" />
          <div>
            <h1 className="text-3xl font-bold">{isGarcom ? 'Meu Desempenho' : 'Ranking de Garçons'}</h1>
            <p className="text-muted-foreground">
              {isGarcom ? 'Acompanhe sua pontuação e performance' : 'Acompanhe sua performance e compare com a equipe'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex gap-1 bg-muted p-1 rounded-lg">
            <Button
              variant={periodo === 'hoje' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setPeriodo('hoje')}
            >
              Hoje
            </Button>
            <Button
              variant={periodo === 'semana' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setPeriodo('semana')}
            >
              Semana
            </Button>
            <Button
              variant={periodo === 'mes' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setPeriodo('mes')}
            >
              Mês
            </Button>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={carregarDados}
            disabled={refreshing}
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {/* Pódio */}
      {canViewRankingGeral && <PodiumCard ranking={ranking} periodo={periodoLabel} />}

      {canViewRankingGeral && ranking.length > 0 && (
        <div className="flex justify-end">
          <div className="w-full max-w-xs">
            <Select value={selectedGarcomId ?? ''} onValueChange={setSelectedGarcomId}>
              <SelectTrigger>
                <SelectValue placeholder="Selecionar garçom" />
              </SelectTrigger>
              <SelectContent>
                {ranking.map((garcom) => (
                  <SelectItem key={garcom.funcionarioId} value={garcom.funcionarioId}>
                    #{garcom.posicao} - {garcom.funcionarioNome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      {/* Suas Estatísticas */}
      {estatisticas && (isGarcom || minhasPosicao) && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <span className="flex items-center gap-2">
                <Target className="h-5 w-5" />
                {canViewRankingGeral && minhasPosicao ? `Estatísticas de ${minhasPosicao.funcionarioNome}` : 'Suas Estatísticas'}
              </span>
              {minhasPosicao && (
                <Badge variant="outline" className="text-lg">
                  #{minhasPosicao.posicao}
                </Badge>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="flex flex-col items-center p-4 bg-primary/5 rounded-lg">
                <Trophy className="h-8 w-8 text-primary mb-2" />
                <span className="text-2xl font-bold">{pontosBackend ?? 'Indisponível'}</span>
                <span className="text-sm text-muted-foreground">Pontos</span>
              </div>

              <div className="flex flex-col items-center p-4 bg-blue-50 rounded-lg">
                <TrendingUp className="h-8 w-8 text-blue-600 mb-2" />
                <span className="text-2xl font-bold">{estatisticas.totalEntregas}</span>
                <span className="text-sm text-muted-foreground">Entregas</span>
              </div>

              <div className="flex flex-col items-center p-4 bg-green-50 rounded-lg">
                <Zap className="h-8 w-8 text-green-600 mb-2" />
                <span className="text-2xl font-bold">
                  {estatisticas.tempoMedioReacaoMinutos.toFixed(1)}min
                </span>
                <span className="text-sm text-muted-foreground">Tempo Médio</span>
              </div>

              <div className="flex flex-col items-center p-4 bg-yellow-50 rounded-lg">
                <Clock className="h-8 w-8 text-yellow-600 mb-2" />
                <span className="text-2xl font-bold">{estatisticas.percentualSLA}%</span>
                <span className="text-sm text-muted-foreground">SLA</span>
              </div>
            </div>

            {/* Comparação com o próximo */}
            {minhasPosicao && minhasPosicao.posicao > 1 && ranking[minhasPosicao.posicao - 2] && (
              <div className="mt-4 p-4 bg-muted/50 rounded-lg">
                <p className="text-sm text-center text-muted-foreground">
                  Você está{' '}
                  <span className="font-bold text-foreground">
                    {ranking[minhasPosicao.posicao - 2].pontos - minhasPosicao.pontos} pontos
                  </span>{' '}
                  atrás de{' '}
                  <span className="font-bold text-foreground">
                    {ranking[minhasPosicao.posicao - 2].funcionarioNome}
                  </span>
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {estatisticas && (isGarcom || minhasPosicao) && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Award className="h-5 w-5" />
              Como calculamos a pontuação?
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1 text-sm text-muted-foreground">
              <p>Sua pontuação considera apenas entregas válidas feitas por você no período selecionado.</p>
              <p>Retiradas feitas pelo próprio cliente não contam como entrega do garçom.</p>
              <p>Pedidos cancelados não pontuam.</p>
              <p>Medalhas são reconhecimento visual e não alteram os pontos.</p>
            </div>

            {breakdownPontuacao ? (
              <div className="grid gap-3 md:grid-cols-2">
                <div className="flex items-center justify-between rounded-md border p-3">
                  <span className="text-sm text-muted-foreground">Entregas válidas</span>
                  <span className="font-semibold">
                    {breakdownPontuacao.entregasValidas} x 10 = {breakdownPontuacao.pontosEntregas}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-md border p-3">
                  <span className="text-sm text-muted-foreground">Dentro do SLA</span>
                  <span className="font-semibold">
                    {breakdownPontuacao.entregasDentroSLA} x 5 = {breakdownPontuacao.pontosSLA}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-md border p-3">
                  <span className="text-sm text-muted-foreground">Bônus de rapidez</span>
                  <span className="font-semibold">{breakdownPontuacao.pontosRapidez ?? 0}</span>
                </div>
                <div className="flex items-center justify-between rounded-md border p-3">
                  <span className="text-sm text-muted-foreground">Penalidades</span>
                  <span className="font-semibold">{breakdownPontuacao.penalidadeAtraso ?? 0}</span>
                </div>
                <div className="flex items-center justify-between rounded-md border bg-primary/5 p-3 md:col-span-2">
                  <span className="font-medium">Total</span>
                  <span className="text-lg font-bold">{breakdownPontuacao.total} pontos</span>
                </div>
              </div>
            ) : (
              <div className="rounded-md border p-3 text-sm text-muted-foreground">
                Pontuação indisponível
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Medalhas */}
      {hasMedalhas && medalhas.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Award className="h-5 w-5 text-yellow-500" />
              Suas Medalhas
              <Badge variant="secondary">{medalhas.length}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <MedalhasBadge medalhas={medalhas} limite={10} tamanho="lg" />
          </CardContent>
        </Card>
      )}

      {!hasMedalhas && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Award className="h-5 w-5 text-muted-foreground" />
              Medalhas indisponíveis no plano atual
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              O ranking continua disponível, mas medalhas dependem de uma feature separada do plano.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Progresso de Medalhas */}
      {hasMedalhas && progresso && progresso.proximasConquistas.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Trophy className="h-5 w-5" />
              Próximas Conquistas
              <Badge variant="outline">
                {progresso.medalhasConquistadas}/{progresso.totalMedalhas}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {progresso.proximasConquistas.map((p, index) => (
                <ProgressoMedalhaCard key={index} progresso={p} />
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tabela Completa */}
      {canViewRankingGeral && <RankingTable ranking={ranking} garcomLogadoId={user?.id} />}
    </div>
  );
}
