'use client';

import { useState, useEffect } from 'react';
import { MapPin, Users, UtensilsCrossed } from 'lucide-react';
import { Mesa, MesaStatus } from '@/types/mesa';
import { PontoEntrega } from '@/types/ponto-entrega';
import { getMesasLivresPublic } from '@/services/mesaService';
import { getPontosEntregaAtivosPublic } from '@/services/pontoEntregaService';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { logger } from '@/lib/logger';
import { usePlanFeatures, Feature } from '@/hooks/usePlanFeatures';
import { cn } from '@/lib/utils';

interface LocalComandaSeletorProps {
  onSelectMesa: (mesaId: string) => void;
  onSelectPontoEntrega: (pontoId: string) => void;
  onSelectComandaAvulsa: () => void;
  selectedMesaId?: string;
  selectedPontoId?: string;
  tipoSelecionado?: 'mesa' | 'avulsa';
}

export const LocalComandaSeletor = ({
  onSelectMesa,
  onSelectPontoEntrega,
  onSelectComandaAvulsa,
  selectedMesaId,
  selectedPontoId,
  tipoSelecionado = 'mesa',
}: LocalComandaSeletorProps) => {
  const [mesas, setMesas] = useState<Mesa[]>([]);
  const [pontos, setPontos] = useState<PontoEntrega[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<string>(tipoSelecionado);
  const { hasFeature, loading: loadingFeatures } = usePlanFeatures();
  
  // Verifica se o tenant tem a feature PONTOS_ENTREGA (comanda avulsa)
  const hasPontosEntrega = hasFeature(Feature.PONTOS_ENTREGA);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setIsLoading(true);
      // Usar endpoints públicos para clientes não autenticados
      const [mesasData, pontosData] = await Promise.all([
        getMesasLivresPublic(),
        getPontosEntregaAtivosPublic(),
      ]);

      // Mesas já vêm filtradas (apenas livres) do endpoint público
      setMesas(mesasData);
      setPontos(pontosData);

      logger.log(`✅ Dados carregados (público)`, {
        module: 'LocalComandaSeletor',
        data: { mesasLivres: mesasData.length, pontos: pontosData.length },
      });
    } catch (error) {
      logger.error('❌ Erro ao carregar dados', {
        module: 'LocalComandaSeletor',
        error: error as Error,
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleTabChange = (value: string) => {
    setActiveTab(value);
    if (value === 'avulsa') {
      onSelectComandaAvulsa();
    }
  };

  const handleMesaSelect = (mesaId: string) => {
    onSelectMesa(mesaId);
    setActiveTab('mesa');
  };

  const handlePontoSelect = (pontoId: string) => {
    onSelectPontoEntrega(pontoId);
  };

  if (isLoading) {
    return (
      <Card>
        <CardContent className="py-8">
          <div className="text-center text-muted-foreground">Carregando opções...</div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MapPin className="w-5 h-5" />
          Escolha o Local de Retirada
        </CardTitle>
        <CardDescription>
          {hasPontosEntrega 
            ? "Selecione uma mesa disponível ou escolha comanda avulsa" 
            : "Selecione uma mesa disponível para fazer seu pedido"}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs value={activeTab} onValueChange={handleTabChange}>
          <TabsList className={cn("grid w-full", hasPontosEntrega ? "grid-cols-2" : "grid-cols-1")}>
            <TabsTrigger value="mesa" className="flex items-center gap-2">
              <UtensilsCrossed className="w-4 h-4" />
              Mesa
            </TabsTrigger>
            {hasPontosEntrega && (
              <TabsTrigger value="avulsa" className="flex items-center gap-2">
                <Users className="w-4 h-4" />
                Comanda Avulsa
              </TabsTrigger>
            )}
          </TabsList>

          {/* Tab: Escolher Mesa */}
          <TabsContent value="mesa" className="space-y-3 mt-4">
            {mesas.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                Nenhuma mesa disponível no momento
              </div>
            ) : (
              <RadioGroup value={selectedMesaId} onValueChange={handleMesaSelect}>
                <div className="space-y-3 max-h-[400px] overflow-y-auto">
                  {mesas.map((mesa) => (
                    <div
                      key={mesa.id}
                      className={`relative flex items-start space-x-3 rounded-lg border p-4 transition-colors ${
                        selectedMesaId === mesa.id
                          ? 'border-primary bg-primary/5'
                          : 'hover:border-primary/50'
                      }`}
                    >
                      <RadioGroupItem value={mesa.id} id={`mesa-${mesa.id}`} className="mt-1" />
                      <div className="flex-1 space-y-1">
                        <Label htmlFor={`mesa-${mesa.id}`} className="cursor-pointer font-medium">
                          Mesa {mesa.numero}
                        </Label>
                        <div className="flex items-center gap-2 mt-2">
                          <Badge variant="outline" className="text-xs">
                            {mesa.ambiente?.nome || 'Ambiente não definido'}
                          </Badge>
                          <Badge variant="secondary" className="text-xs bg-green-100 text-green-800">
                            Livre
                          </Badge>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </RadioGroup>
            )}
          </TabsContent>

          {/* Tab: Comanda Avulsa (com Pontos de Entrega) */}
          <TabsContent value="avulsa" className="space-y-3 mt-4">
            {pontos.length === 0 ? (
              <div className="rounded-lg border border-dashed p-6 text-center">
                <p className="text-sm text-muted-foreground">
                  Nenhum ponto de entrega configurado. A comanda será avulsa.
                </p>
              </div>
            ) : (
              <>
                <p className="text-sm text-muted-foreground mb-3">
                  Escolha onde deseja retirar seus pedidos:
                </p>
                <RadioGroup value={selectedPontoId} onValueChange={handlePontoSelect}>
                  <div className="space-y-3 max-h-[400px] overflow-y-auto">
                    {pontos.map((ponto) => (
                      <div
                        key={ponto.id}
                        className={`relative flex items-start space-x-3 rounded-lg border p-4 transition-colors ${
                          selectedPontoId === ponto.id
                            ? 'border-primary bg-primary/5'
                            : 'hover:border-primary/50'
                        }`}
                      >
                        <RadioGroupItem
                          value={ponto.id}
                          id={`ponto-${ponto.id}`}
                          className="mt-1"
                        />
                        <div className="flex-1 space-y-1">
                          <Label
                            htmlFor={`ponto-${ponto.id}`}
                            className="cursor-pointer font-medium"
                          >
                            {ponto.nome}
                          </Label>
                          {ponto.descricao && (
                            <p className="text-sm text-muted-foreground">{ponto.descricao}</p>
                          )}
                          <div className="flex flex-wrap items-center gap-2 mt-2">
                            {ponto.ambienteAtendimento && (
                              <Badge variant="default" className="text-xs bg-blue-100 text-blue-800">
                                📍 {ponto.ambienteAtendimento.nome}
                              </Badge>
                            )}
                            <Badge variant="outline" className="text-xs">
                              🍳 Preparo: {ponto.ambientePreparo?.nome || 'N/A'}
                            </Badge>
                            {ponto.mesaProxima && (
                              <Badge variant="secondary" className="text-xs">
                                Próximo: Mesa {ponto.mesaProxima.numero}
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </RadioGroup>
              </>
            )}
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
};
