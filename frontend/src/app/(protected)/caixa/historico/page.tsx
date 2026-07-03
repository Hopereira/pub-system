'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, AlertCircle, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/context/AuthContext';
import { FeatureGate, Feature } from '@/hooks/usePlanFeatures';
import caixaService from '@/services/caixaService';
import { FechamentoCaixa } from '@/types/caixa';

function CaixaHistoricoContent() {
  const { user } = useAuth();
  const normalizedRole = String(user?.cargo || user?.role || '').toUpperCase();
  const canAccessHistorico = ['ADMIN', 'GERENTE'].includes(normalizedRole);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [historico, setHistorico] = useState<FechamentoCaixa[]>([]);

  const carregarHistorico = useCallback(async () => {
    if (!canAccessHistorico) {
      setLoading(false);
      setErro(null);
      setHistorico([]);
      return;
    }

    setLoading(true);
    setErro(null);

    try {
      const dados = await caixaService.getHistoricoFechamentos();
      setHistorico(dados);
    } catch (error) {
      console.error('Erro ao carregar histórico de caixas:', error);
      setHistorico([]);
      setErro('Não foi possível carregar o histórico de caixas.');
    } finally {
      setLoading(false);
    }
  }, [canAccessHistorico]);

  useEffect(() => {
    carregarHistorico();
  }, [carregarHistorico]);

  const formatCurrency = (value?: number | null) => {
    if (value === null || value === undefined) return '-';
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    }).format(value);
  };

  const formatDateTime = (data?: string | null, hora?: string | null) => {
    if (!data) return '-';

    const dateOnly = data.includes('T') ? data.split('T')[0] : data;
    const timeOnly = hora ? hora.slice(0, 5) : '';
    const formattedDate = new Date(`${dateOnly}T00:00:00`).toLocaleDateString('pt-BR');

    return timeOnly ? `${formattedDate} ${timeOnly}` : formattedDate;
  };

  const getOperador = (fechamento: FechamentoCaixa) =>
    fechamento.funcionario?.nome ||
    fechamento.funcionarioNome ||
    fechamento.aberturaCaixa?.funcionario?.nome ||
    fechamento.aberturaCaixa?.funcionarioNome ||
    '-';

  const getStatusBadge = (status: string) => {
    const variants = {
      ABERTO: 'default',
      FECHADO: 'secondary',
      CONFERENCIA: 'outline',
    } as const;

    return <Badge variant={variants[status as keyof typeof variants] || 'secondary'}>{status}</Badge>;
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <Link href="/caixa">
              <Button variant="outline" size="icon" aria-label="Voltar para caixa">
                <ArrowLeft className="h-4 w-4" />
              </Button>
            </Link>
            <h1 className="text-3xl font-bold">Histórico de Caixas</h1>
          </div>
          <p className="text-muted-foreground mt-2">
            Consulte caixas fechados e movimentações consolidadas.
          </p>
        </div>

        {canAccessHistorico && (
          <Button onClick={carregarHistorico} disabled={loading} variant="outline">
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
        )}
      </div>

      {!canAccessHistorico ? (
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-lg font-semibold">
              Histórico de caixas disponível apenas para administradores e gerentes.
            </p>
          </CardContent>
        </Card>
      ) : loading ? (
        <Card>
          <CardContent className="py-8 text-center">
            <p className="text-muted-foreground">Carregando histórico...</p>
          </CardContent>
        </Card>
      ) : erro ? (
        <Card className="border-destructive/40">
          <CardContent className="py-8 text-center">
            <AlertCircle className="h-10 w-10 mx-auto text-destructive mb-3" />
            <p className="font-medium">{erro}</p>
            <Button className="mt-4" variant="outline" onClick={carregarHistorico}>
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      ) : historico.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-lg font-semibold mb-2">Nenhum caixa fechado encontrado.</p>
            <p className="text-sm text-muted-foreground">
              Os fechamentos reais aparecerão aqui quando existirem caixas encerrados.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Caixas fechados</CardTitle>
            <CardDescription>{historico.length} fechamento(s) encontrado(s)</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-3 pr-4 font-medium">Operador</th>
                    <th className="py-3 pr-4 font-medium">Abertura</th>
                    <th className="py-3 pr-4 font-medium">Fechamento</th>
                    <th className="py-3 pr-4 font-medium text-right">Valor inicial</th>
                    <th className="py-3 pr-4 font-medium text-right">Vendas</th>
                    <th className="py-3 pr-4 font-medium text-right">Sangrias</th>
                    <th className="py-3 pr-4 font-medium text-right">Suprimentos</th>
                    <th className="py-3 pr-4 font-medium text-right">Total final</th>
                    <th className="py-3 pr-4 font-medium text-right">Diferença</th>
                    <th className="py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {historico.map((fechamento) => (
                    <tr key={fechamento.id} className="border-b last:border-0">
                      <td className="py-3 pr-4 font-medium">{getOperador(fechamento)}</td>
                      <td className="py-3 pr-4">
                        {formatDateTime(
                          fechamento.aberturaCaixa?.dataAbertura,
                          fechamento.aberturaCaixa?.horaAbertura,
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        {formatDateTime(fechamento.dataFechamento, fechamento.horaFechamento)}
                      </td>
                      <td className="py-3 pr-4 text-right">
                        {formatCurrency(fechamento.aberturaCaixa?.valorInicial)}
                      </td>
                      <td className="py-3 pr-4 text-right">
                        {formatCurrency(fechamento.valorEsperadoTotal)}
                      </td>
                      <td className="py-3 pr-4 text-right">
                        {formatCurrency(fechamento.totalSangrias)}
                      </td>
                      <td className="py-3 pr-4 text-right">
                        -
                      </td>
                      <td className="py-3 pr-4 text-right">
                        {formatCurrency(fechamento.valorInformadoTotal)}
                      </td>
                      <td className="py-3 pr-4 text-right">
                        {formatCurrency(fechamento.diferencaTotal)}
                      </td>
                      <td className="py-3">{getStatusBadge(fechamento.status)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function CaixaHistoricoPage() {
  return (
    <FeatureGate feature={Feature.CAIXA_AVANCADO}>
      <CaixaHistoricoContent />
    </FeatureGate>
  );
}
