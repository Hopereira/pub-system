'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ArrowLeft, Search, QrCode, Download, Printer, ExternalLink, Filter, ArrowUpDown, Copy } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { QRCodeSVG } from 'qrcode.react';
import { getAllComandas, issuePublicComandaAccess } from '@/services/comandaService';
import { getSlug } from '@/services/tenantSettingsService';
import { Comanda } from '@/types/comanda';
import { useSocket } from '@/context/SocketContext';
import { logger } from '@/lib/logger';
import {
  filtrarComandasQr,
  getClienteNomeComanda,
  getComandaCodigo,
  getComandaCodigoCurto,
  getLocalComanda,
  ordenarComandasQr,
  QrComandaOrdenacao,
  QrComandaStatusFiltro,
} from '@/utils/qrcodeComanda';
import { GarcomRouteGuard } from '../GarcomRouteGuard';
import type { UserRole } from '@/types/auth';

const QRCODE_COMANDA_ROUTE_ROLES: UserRole[] = ['GARCOM', 'ADMIN'];

export default function QRCodeComandaPage() {
  return (
    <GarcomRouteGuard allowedRoles={QRCODE_COMANDA_ROUTE_ROLES}>
      <QRCodeComandaPageContent />
    </GarcomRouteGuard>
  );
}

function QRCodeComandaPageContent() {
  const router = useRouter();
  const { subscribe, unsubscribe } = useSocket();
  const [busca, setBusca] = useState('');
  const [filtroStatus, setFiltroStatus] = useState<QrComandaStatusFiltro>('TODAS');
  const [ordenacao, setOrdenacao] = useState<QrComandaOrdenacao>('alfabetica');
  const [comandas, setComandas] = useState<Comanda[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [secureUrls, setSecureUrls] = useState<Record<string, string>>({});
  const [secureExpiresAt, setSecureExpiresAt] = useState<Record<string, string>>({});
  const [issuingComandaId, setIssuingComandaId] = useState<string | null>(null);
  const [tenantSlug, setTenantSlug] = useState<string | null>(null);
  const [tenantSlugLoading, setTenantSlugLoading] = useState(true);
  const refreshTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // URL base para acompanhamento de pedido
  const getUrlAcompanhamento = (comandaId: string) => {
    return secureUrls[comandaId] ?? `${window.location.origin}/acesso-cliente/${comandaId}`;
  };

  const gerarQrSeguro = async (comandaId: string) => {
    if (issuingComandaId) return;
    setIssuingComandaId(comandaId);

    try {
      const response = await issuePublicComandaAccess(comandaId);
      const expiresAtTimestamp = Date.parse(response.expiresAt);
      if (
        response.comandaId !== comandaId
        || typeof response.publicAccessToken !== 'string'
        || response.publicAccessToken.trim().length === 0
        || !Number.isFinite(expiresAtTimestamp)
        || expiresAtTimestamp <= Date.now()
      ) {
        throw new Error('invalid issuer response');
      }

      const secureUrl = `${window.location.origin}/acesso-cliente/${comandaId}#cap=${encodeURIComponent(response.publicAccessToken)}`;
      setSecureUrls((current) => ({ ...current, [comandaId]: secureUrl }));
      setSecureExpiresAt((current) => ({ ...current, [comandaId]: response.expiresAt }));
      toast.success('QR seguro gerado com sucesso!');
    } catch (error) {
      const status = (error as { response?: { status?: number } }).response?.status;
      if (status === 403) {
        toast.error('Esta comanda não está disponível para gerar QR seguro.');
      } else if (status === 404) {
        toast.error('Comanda não encontrada.');
      } else {
        toast.error('Não foi possível gerar o QR seguro. Tente novamente.');
      }
    } finally {
      setIssuingComandaId(null);
    }
  };

  // URL de recuperação de comanda
  const getUrlRecuperacao = () => {
    if (!tenantSlug) return null;

    const url = new URL('/recuperar-comanda', window.location.origin);
    url.searchParams.set('tenant', tenantSlug);
    return url.toString();
  };

  const buscarComandas = useCallback(async () => {
    setCarregando(true);
    try {
      const data = await getAllComandas();
      setComandas(data);
    } catch (error) {
      toast.error('Erro ao buscar comandas');
      logger.error('Erro ao buscar comandas para QR Code', {
        module: 'QRCodeComandaPage',
        error: error as Error,
      });
    } finally {
      setCarregando(false);
    }
  }, []);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimeoutRef.current) {
      clearTimeout(refreshTimeoutRef.current);
    }
    refreshTimeoutRef.current = setTimeout(() => {
      buscarComandas();
    }, 800);
  }, [buscarComandas]);

  useEffect(() => {
    buscarComandas();
    return () => {
      if (refreshTimeoutRef.current) {
        clearTimeout(refreshTimeoutRef.current);
      }
    };
  }, [buscarComandas]);

  useEffect(() => {
    let cancelled = false;

    getSlug()
      .then(({ slug }) => {
        if (!cancelled) {
          setTenantSlug(slug?.trim() || null);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setTenantSlug(null);
        }
        logger.error('Erro ao carregar slug do tenant para recuperação', {
          module: 'QRCodeComandaPage',
          error: error as Error,
        });
      })
      .finally(() => {
        if (!cancelled) {
          setTenantSlugLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    subscribe('comanda_atualizada', scheduleRefresh);
    subscribe('novo_pedido', scheduleRefresh);
    subscribe('status_atualizado', scheduleRefresh);
    subscribe('pedido_item_status_atualizado', scheduleRefresh);

    return () => {
      unsubscribe('comanda_atualizada', scheduleRefresh);
      unsubscribe('novo_pedido', scheduleRefresh);
      unsubscribe('status_atualizado', scheduleRefresh);
      unsubscribe('pedido_item_status_atualizado', scheduleRefresh);
    };
  }, [subscribe, unsubscribe, scheduleRefresh]);

  // Aplicar filtros e ordenação
  const comandasFiltradas = useMemo(() => {
    return ordenarComandasQr(
      filtrarComandasQr(comandas, busca, filtroStatus),
      ordenacao,
    );
  }, [busca, comandas, filtroStatus, ordenacao]);

  const downloadQRCode = (comandaId: string, nomeCliente: string) => {
    const svg = document.getElementById(`qr-${comandaId}`) as SVGElement | null;
    if (!svg) return;

    const source = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `QRCode-${nomeCliente.replace(/\s/g, '_')}.svg`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
    toast.success('QR Code baixado com sucesso!');
  };

  const printQRCode = (comandaId: string) => {
    const qrElement = document.getElementById(`qr-container-${comandaId}`);
    if (!qrElement) return;

    const printWindow = window.open('', '', 'width=600,height=600');
    if (!printWindow) return;

    printWindow.document.write(`
      <html>
        <head>
          <title>QR Code - Acompanhamento de Pedido</title>
          <style>
            body {
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              font-family: Arial, sans-serif;
              padding: 20px;
            }
            h1 { font-size: 24px; margin-bottom: 10px; }
            p { margin: 5px 0; }
            .qr-container { margin: 20px 0; }
          </style>
        </head>
        <body>
          ${qrElement.innerHTML}
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.print();
  };

  const copiarLink = (comandaId: string) => {
    const url = getUrlAcompanhamento(comandaId);
    navigator.clipboard.writeText(url);
    toast.success('Link copiado para a área de transferência!');
  };

  const copiarCodigo = (codigo: string) => {
    navigator.clipboard.writeText(codigo);
    toast.success('Código da comanda copiado!');
  };

  return (
    <div className="container mx-auto p-4 space-y-6">
        {/* Header */}
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="sm" onClick={() => router.push('/garcom')}>
            <ArrowLeft className="h-4 w-4 mr-2" />
            Voltar
          </Button>
          <div>
            <h1 className="text-3xl font-bold">Gerar QR Code</h1>
            <p className="text-muted-foreground">
              Gere QR Codes para clientes acompanharem seus pedidos
            </p>
          </div>
        </div>

        {/* Busca e Filtros */}
        <Card>
          <CardContent className="pt-6">
            <div className="space-y-4">
              {/* Linha 1: Busca */}
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Buscar por cliente, CPF, telefone, mesa, ponto, status ou código..."
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    className="pl-10"
                  />
                </div>
                <Button onClick={buscarComandas} disabled={carregando}>
                  {carregando ? 'Carregando...' : 'Atualizar'}
                </Button>
              </div>

              {/* Linha 2: Filtros */}
              <div className="flex gap-3 items-center flex-wrap">
                <div className="flex items-center gap-2">
                  <Filter className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm font-medium">Status:</span>
                </div>
                <Select
                  value={filtroStatus}
                  onValueChange={(value) => setFiltroStatus(value as QrComandaStatusFiltro)}
                >
                  <SelectTrigger className="w-[150px]">
                    <SelectValue placeholder="Filtrar por status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="TODAS">Todas</SelectItem>
                    <SelectItem value="ABERTA">Abertas</SelectItem>
                    <SelectItem value="FECHADA">Fechadas</SelectItem>
                    <SelectItem value="PAGA">Pagas</SelectItem>
                    <SelectItem value="CANCELADA">Canceladas</SelectItem>
                  </SelectContent>
                </Select>

                <div className="flex items-center gap-2 ml-4">
                  <ArrowUpDown className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm font-medium">Ordenar:</span>
                </div>
                <Select
                  value={ordenacao}
                  onValueChange={(value) => setOrdenacao(value as QrComandaOrdenacao)}
                >
                  <SelectTrigger className="w-[180px]">
                    <SelectValue placeholder="Ordenar por" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="alfabetica">Alfabética (A-Z)</SelectItem>
                    <SelectItem value="mesa">Número da Mesa</SelectItem>
                    <SelectItem value="recente">Mais Recente</SelectItem>
                    <SelectItem value="antiga">Mais Antiga</SelectItem>
                    <SelectItem value="status">Status</SelectItem>
                  </SelectContent>
                </Select>

                <div className="ml-auto text-sm text-muted-foreground">
                  {comandasFiltradas.length} {comandasFiltradas.length === 1 ? 'comanda' : 'comandas'}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Informação sobre Recuperação de Acesso */}
        <Card className="bg-blue-50 border-blue-200">
          <CardContent className="pt-6">
            <div className="flex items-start gap-3">
              <QrCode className="h-5 w-5 text-blue-600 mt-0.5 flex-shrink-0" />
              <div className="flex-1">
                <h3 className="font-semibold text-blue-900 mb-2">
                  💡 Cliente perdeu o QR Code?
                </h3>
                <p className="text-sm text-blue-800 mb-3">
                  O cliente pode recuperar o acesso à comanda visitando:
                </p>
                {tenantSlugLoading ? (
                  <p className="bg-white px-3 py-2 rounded border border-blue-300 text-sm text-blue-900 mb-2">
                    Carregando link de recuperação...
                  </p>
                ) : getUrlRecuperacao() ? (
                  <code className="block bg-white px-3 py-2 rounded border border-blue-300 text-sm font-mono text-blue-900 mb-2 break-all">
                    {getUrlRecuperacao()}
                  </code>
                ) : (
                  <p className="bg-white px-3 py-2 rounded border border-blue-300 text-sm text-blue-900 mb-2">
                    Não foi possível identificar o estabelecimento para gerar o link de recuperação.
                  </p>
                )}
                <p className="text-xs text-blue-700">
                  Basta digitar o <strong>código da comanda</strong> mostrado no card. Hoje o código aceito é o ID completo da comanda, salvo quando houver código amigável.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Lista de Comandas */}
        {comandasFiltradas.length === 0 ? (
          <Card>
            <CardContent className="pt-6 text-center text-muted-foreground">
              <p>Nenhuma comanda encontrada</p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {comandasFiltradas.map((comanda) => {
              const clienteNome = getClienteNomeComanda(comanda);
              const codigo = getComandaCodigo(comanda);
              const codigoCurto = getComandaCodigoCurto(comanda);
              const local = getLocalComanda(comanda);

              return (
                <Card key={comanda.id} className="hover:shadow-lg transition-shadow">
                  <CardHeader>
                    <div className="flex items-start justify-between gap-3">
                      <CardTitle className="text-lg leading-tight">
                        {clienteNome}
                      </CardTitle>
                      <Badge>{comanda.status}</Badge>
                    </div>
                    <div className="text-sm text-muted-foreground space-y-1">
                      <p>
                        Comanda: <span className="font-medium text-foreground">{codigoCurto}</span>
                      </p>
                      <p>{local}</p>
                      <p className="break-all">
                        Código de recuperação:{' '}
                        <span className="font-mono text-xs text-foreground">{codigo}</span>
                      </p>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {/* QR Code */}
                    <div id={`qr-container-${comanda.id}`} className="flex flex-col items-center p-4 bg-white rounded-lg border">
                      <h3 className="text-sm font-semibold mb-2">Acompanhe seu Pedido</h3>
                      <QRCodeSVG
                        id={`qr-${comanda.id}`}
                        value={getUrlAcompanhamento(comanda.id)}
                        size={150}
                        level="H"
                        includeMargin
                      />
                      <p className="text-xs text-muted-foreground mt-2 text-center">
                        Escaneie com seu celular
                      </p>
                    </div>

                    {/* Ações */}
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => downloadQRCode(comanda.id, clienteNome)}
                      >
                        <Download className="h-4 w-4 mr-1" />
                        Baixar
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => printQRCode(comanda.id)}
                      >
                        <Printer className="h-4 w-4 mr-1" />
                        Imprimir
                      </Button>
                    </div>

                    <div className="grid grid-cols-1 gap-2">
                      <Button
                        variant="default"
                        size="sm"
                        onClick={() => gerarQrSeguro(comanda.id)}
                        disabled={issuingComandaId === comanda.id}
                        className="w-full"
                      >
                        <QrCode className="h-4 w-4 mr-2" />
                        {issuingComandaId === comanda.id
                          ? 'Gerando QR seguro...'
                          : secureUrls[comanda.id] ? 'Reemitir QR Seguro' : 'Gerar QR Seguro'}
                      </Button>
                      {secureExpiresAt[comanda.id] && (
                        <p className="text-xs text-center text-muted-foreground">
                          Válido até {new Date(secureExpiresAt[comanda.id]).toLocaleTimeString('pt-BR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => copiarLink(comanda.id)}
                        className="w-full"
                      >
                        <ExternalLink className="h-4 w-4 mr-2" />
                        Copiar Link Público
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => copiarCodigo(codigo)}
                        className="w-full"
                      >
                        <Copy className="h-4 w-4 mr-2" />
                        Copiar Código
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
    </div>
  );
}
